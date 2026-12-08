"""Read-only, process-local performance telemetry for the RDH frontend.
No device synchronization, allocator reset, subprocesses or external requests.
"""
import platform
import time
import os
import ctypes
from functools import lru_cache


# Darwin's VM counters are logical pages, not physical disk bytes. Older psutil
# versions report pageins/pageouts here, which include file-backed pages.
class _DarwinVMStats(ctypes.Structure):
    _fields_ = ([(name, ctypes.c_uint32) for name in
                 ('free_count', 'active_count', 'inactive_count', 'wire_count')]
                + [(name, ctypes.c_uint64) for name in
                   ('zero_fill_count', 'reactivations', 'pageins', 'pageouts',
                    'faults', 'cow_faults', 'lookups', 'hits', 'purges')]
                + [(name, ctypes.c_uint32) for name in
                   ('purgeable_count', 'speculative_count')]
                + [(name, ctypes.c_uint64) for name in
                   ('decompressions', 'compressions', 'swapins', 'swapouts')]
                + [(name, ctypes.c_uint32) for name in
                   ('compressor_page_count', 'throttled_count',
                    'external_page_count', 'internal_page_count')]
                + [(name, ctypes.c_uint64) for name in
                   ('total_uncompressed_pages_in_compressor', 'swapped_count')])


@lru_cache(maxsize=1)
def _darwin_api():
    lib = ctypes.CDLL(None)
    host_self = lib.mach_host_self
    host_self.argtypes = []
    host_self.restype = ctypes.c_uint32
    read = lib.host_statistics64
    read.argtypes = [ctypes.c_uint32, ctypes.c_int32,
                     ctypes.POINTER(ctypes.c_int32), ctypes.POINTER(ctypes.c_uint32)]
    read.restype = ctypes.c_int32
    page_size = os.sysconf('SC_PAGE_SIZE')
    if page_size <= 0:
        raise OSError('Invalid VM page size')
    # Hold a single host send right for the lifetime of the server.
    host = host_self()
    if not host:
        raise OSError('mach_host_self failed')
    return read, host, page_size


def _darwin_swap():
    read, host, page_size = _darwin_api()
    stats = _DarwinVMStats()
    count = ctypes.c_uint32(ctypes.sizeof(stats) // ctypes.sizeof(ctypes.c_int32))
    # HOST_VM_INFO64 = 4; count is expressed in 32-bit words.
    result = read(host, 4, ctypes.cast(ctypes.byref(stats),
                  ctypes.POINTER(ctypes.c_int32)), ctypes.byref(count))
    required = _DarwinVMStats.swapouts.offset + ctypes.sizeof(ctypes.c_uint64)
    if result != 0 or count.value * 4 < required:
        raise OSError('host_statistics64: swap counters unavailable')
    return stats.swapins * page_size, stats.swapouts * page_size


def _linux_swap(psutil_module):
    # Read actual counters rather than treating psutil's fallback zeros as data.
    path = os.path.join(getattr(psutil_module, 'PROCFS_PATH', '/proc'), 'vmstat')
    values = {}
    with open(path, encoding='ascii') as f:
        for line in f:
            parts = line.split()
            if len(parts) == 2 and parts[0] in ('pswpin', 'pswpout'):
                values[parts[0]] = int(parts[1])
    page_size = os.sysconf('SC_PAGE_SIZE')
    if page_size <= 0:
        raise OSError('Invalid VM page size')
    return tuple(values[k] * page_size for k in ('pswpin', 'pswpout'))


def swap_counters(system, psutil_module):
    source = {'Darwin': 'macOS Mach swap pages', 'Linux': 'Linux vmstat swap pages'}.get(system)
    result = dict(swap_in_bytes=None, swap_out_bytes=None, swap_counter_time=None,
                  swap_io_source=source)
    if source is None:
        return result
    try:
        before = time.monotonic()
        pair = _darwin_swap() if system == 'Darwin' else _linux_swap(psutil_module)
        after = time.monotonic()
        if any(type(n) is not int or n < 0 for n in pair):
            return result
        result.update(swap_in_bytes=pair[0], swap_out_bytes=pair[1],
                      swap_counter_time=(before + after) / 2)
    except Exception:
        # Optional telemetry must never prevent the other metrics from being read.
        pass
    return result


def collect_snapshot(psutil_module, torch_module=None, device=None):
    out = {"timestamp": time.time(), "platform": platform.system(),
           "architecture": platform.machine(), "device": str(device or "unknown"),
           "system_total": None, "system_available": None, "swap_used": None,
           "process_rss": None, "gpu_allocated": None, "gpu_managed": None,
           "gpu_limit": None, "gpu_kind": None, "gpu_name": None}
    if psutil_module is not None:
        try:
            vm = psutil_module.virtual_memory()
            out.update(system_total=int(vm.total), system_available=int(vm.available))
        except Exception:
            pass
        try:
            out['swap_used'] = int(psutil_module.swap_memory().used)
        except Exception:
            pass
        try:
            out['process_rss'] = int(psutil_module.Process().memory_info().rss)
        except Exception:
            pass
    out.update(swap_counters(out['platform'], psutil_module))
    if torch_module is not None and device is not None:
        kind = getattr(device, 'type', str(device).split(':')[0])
        if kind == 'mps':
            out['gpu_kind'] = 'Metal driver'
            out['gpu_name'] = 'Apple Silicon / MPS'
            for key, method in [('gpu_allocated','current_allocated_memory'),
                                ('gpu_managed','driver_allocated_memory'),
                                ('gpu_limit','recommended_max_memory')]:
                try:
                    out[key] = int(getattr(torch_module.mps, method)())
                except Exception:
                    pass
        elif kind == 'cuda':
            out['gpu_kind'] = 'GPU allocator reserved'
            try:
                if torch_module.cuda.is_initialized():
                    out['gpu_name'] = torch_module.cuda.get_device_name(device)
                    out['gpu_allocated'] = int(torch_module.cuda.memory_allocated(device))
                    out['gpu_managed'] = int(torch_module.cuda.memory_reserved(device))
                    out['gpu_limit'] = int(torch_module.cuda.get_device_properties(device).total_memory)
            except Exception:
                pass
    return out


def install_route():
    from server import PromptServer
    from aiohttp import web
    import asyncio
    import psutil
    import torch
    import comfy.model_management as mm
    from .recorder import Recorder

    server = PromptServer.instance
    if getattr(server, '_rdh_recorder', None) is not None:
        return
    def snapshot():
        try: device = mm.get_torch_device()
        except Exception: device = None
        return collect_snapshot(psutil, torch, device)
    recorder = Recorder(snapshot)
    server._rdh_recorder = recorder
    original = server.send_sync
    def observed(event, data, sid=None):
        # Observe standard execution events without changing their delivery.
        if isinstance(event, str) and event in ('execution_start','execution_success','execution_error','execution_interrupted','executing','execution_cached','progress'):
            try: recorder.event(event, data, sid)
            except Exception: pass
        return original(event, data, sid)
    server.send_sync = observed

    @server.routes.get('/rdh/performance/snapshot')
    async def rdh_performance_snapshot(request):
        sid = request.query.get('client_id', '')[:128]
        # Limit the history to the current registered websocket client ID.
        if sid not in getattr(server, 'sockets', {}): sid = ''
        recorder.arm(sid, request.query.get('monitor') == '1')
        try:
            after = max(0, int(request.query.get('after', '0')))
            after_event = max(0, int(request.query.get('after_event', '0')))
        except ValueError:
            raise web.HTTPBadRequest(text='Invalid telemetry cursor')
        pid = request.query.get('prompt_id')
        data = recorder.read(sid, pid, after, after_event, request.query.get('known_id','')) if sid else None
        current = data.get('last') if data and data['status']=='Running' else None
        if current is None:
            current = await asyncio.to_thread(recorder.idle_snapshot)
        return web.json_response({'snapshot':current or {},'run':data,'armed':bool(sid)}, headers={'Cache-Control': 'no-store'})
