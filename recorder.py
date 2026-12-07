"""Bounded in-memory telemetry, sampled independently of the browser.
Only runs belonging to a recently armed browser client are recorded.
No model changes, device synchronization, file or network output.
"""
from collections import deque, OrderedDict
import threading
import time
import math

MEMORY_KEYS = ('system_used', 'process_rss', 'gpu_allocated', 'gpu_managed', 'swap_used')
SWAP_KEYS = ('swap_in_bps', 'swap_out_bps')
KEYS = MEMORY_KEYS + SWAP_KEYS


class SwapIO:
    """Accumulate only valid, adjacent in-run counter intervals."""
    def __init__(self):
        self.previous = None
        self.totals = {key: 0 for key in SWAP_KEYS}
        self.coverage = {key: 0.0 for key in SWAP_KEYS}
        self.intervals = {key: 0 for key in SWAP_KEYS}
        self.source = None

    def add(self, raw, start, end, max_gap):
        rates = dict.fromkeys(SWAP_KEYS)
        rates.update(swap_t=None, swap_from=None)
        t = raw.get('swap_counter_time')
        counters = (raw.get('swap_in_bytes'), raw.get('swap_out_bytes'))
        source = raw.get('swap_io_source')
        if source is not None:
            self.source = source
        if (not source or not isinstance(t, (int, float)) or not math.isfinite(t)
                or t < start or (end is not None and t > end)
                or any(type(n) is not int or n < 0 for n in counters)):
            self.previous = None
            return rates
        prev = self.previous
        self.previous = (t, counters, source)
        rates['swap_t'] = t - start
        if prev is None or prev[2] != source:
            return rates
        dt = t - prev[0]
        if not 0 < dt <= max_gap:
            return rates
        rates['swap_from'] = prev[0] - start
        for key, old, new in zip(SWAP_KEYS, prev[1], counters):
            if new < old:  # reset/wrap: no inferred rate or total for this direction
                continue
            delta = new - old
            rates[key] = delta / dt
            self.totals[key] += delta
            self.coverage[key] += dt
            self.intervals[key] += 1
        return rates

    def summary(self):
        return {'source': self.source,
                'totals': {k: self.totals[k] if self.intervals[k] else None for k in SWAP_KEYS},
                'coverage': dict(self.coverage), 'intervals': dict(self.intervals)}

TERMINAL = {'execution_success': 'Completed', 'execution_error': 'Failed',
            'execution_interrupted': 'Interrupted'}

class Recorder:
    def __init__(self, snapshot, interval=1.0, capacity=14400, clock=time.monotonic):
        self.snapshot, self.interval, self.capacity, self.clock = snapshot, interval, capacity, clock
        self.cv = threading.Condition()
        self.sample_lock = threading.Lock()
        self.armed = {}
        self.runs = OrderedDict()
        self.active = None
        self.idle = None
        self.stopped = False
        self.worker = threading.Thread(target=self._loop, name='RDH telemetry', daemon=True)
        self.worker.start()

    def arm(self, sid, enabled):
        if not sid: return
        with self.cv:
            now = self.clock()
            self.armed = {k:v for k,v in self.armed.items() if v > now}
            if enabled:
                self.armed[sid] = now + 60
                if len(self.armed) > 32: self.armed.pop(next(iter(self.armed)))
            else: self.armed.pop(sid, None)

    def idle_snapshot(self):
        # Avoid concurrent driver queries while a run is being sampled.
        with self.cv:
            if self.active is not None: return self.active['last'] or self.idle_snapshot_cached()
            if self.idle and self.clock()-self.idle[0]<0.8: return self.idle[1]
        with self.sample_lock: data = self.snapshot()
        with self.cv: self.idle = (self.clock(), data)
        return data

    def idle_snapshot_cached(self):
        return self.idle[1] if self.idle else {}

    def event(self, event, data, sid):
        if not isinstance(data, dict): return
        pid = data.get('prompt_id')
        if pid is None: return
        pid = str(pid)
        with self.cv:
            now = self.clock()
            if event == 'execution_start':
                if self.active: self._finish(self.active, 'Incomplete', now)
                if not sid or self.armed.get(sid, 0) <= now: return
                baseline = self.idle[1] if self.idle and now-self.idle[0] <= 4 else None
                r = dict(id=pid, sid=sid, started=now, ended=None, status='Running',
                         baseline=baseline, last=None, peaks={}, samples=deque(maxlen=self.capacity),
                         count=0, events=deque(maxlen=8192), event_count=0,
                         swap_io=SwapIO(),
                         cpu=0.0, wall=0.0, max_wall=0.0, attempts=0, failures=0, next_due=now)
                self.runs[(sid,pid)] = r
                while len(self.runs)>4: self.runs.popitem(last=False)
                self.active=r; self.cv.notify_all(); return
            r=self.active
            if not r or r['id']!=pid or (sid is not None and r['sid']!=sid): return
            if event in TERMINAL:
                self._finish(r, TERMINAL[event], now); self.cv.notify_all(); return
            # Only retain execution metadata, never prompts, image payloads or errors.
            if event not in ('executing','execution_cached','progress'): return
            payload={k:data[k] for k in ('node','display_node','value','max','nodes') if k in data}
            r['event_count']+=1
            r['events'].append(dict(seq=r['event_count'], t=max(0,now-r['started']), type=event, data=payload))

    def _finish(self,r,status,now):
        r['ended']=max(r['started'],now); r['status']=status
        if self.active is r: self.active=None

    def _loop(self):
        while True:
            with self.cv:
                if self.stopped:return
                r=self.active
                if r is None: self.cv.wait(); continue
                now=self.clock()
                if now<r['next_due']:self.cv.wait(r['next_due']-now);continue
                # Fixed cadence; skip missed slots instead of creating a burst of queries.
                r['next_due']=r['started']+(math.floor((now-r['started'])/self.interval)+1)*self.interval
            begin=self.clock(); cpu0=time.thread_time()
            try:
                with self.sample_lock: data=self.snapshot()
            except Exception: data=None
            wall=max(0,self.clock()-begin); cpu=max(0,time.thread_time()-cpu0)
            with self.cv:
                r['attempts']+=1; r['wall']+=wall; r['cpu']+=cpu; r['max_wall']=max(r['max_wall'],wall)
                if data is None:
                    r['failures']+=1; r['swap_io'].previous=None; continue
                if r['ended'] is not None and begin>=r['ended']:continue
                raw=dict(data)
                total,avail=raw.get('system_total'),raw.get('system_available')
                raw['system_used']=max(0,total-avail) if isinstance(total,int) and isinstance(avail,int) else None
                raw.update(r['swap_io'].add(raw, r['started'], r['ended'], 4*self.interval))
                r['last']=raw;r['count']+=1
                for k in KEYS:
                    v=raw.get(k)
                    if isinstance(v,(int,float)):r['peaks'][k]=max(r['peaks'].get(k,0),v)
                r['samples'].append(dict(seq=r['count'],t=max(0,begin-r['started']),**{k:raw.get(k) for k in KEYS + ('swap_t','swap_from')}))

    def read(self,sid,pid=None,after=0,after_event=0,known_id=None):
        with self.cv:
            r=self.runs.get((sid,pid)) if pid else next((r for (owner,_),r in reversed(self.runs.items()) if owner==sid),None)
            if r is None:return None
            if known_id is not None and known_id != r['id']: after=after_event=0
            elapsed=max(0,(r['ended'] if r['ended'] is not None else self.clock())-r['started'])
            expected=math.floor(elapsed/self.interval)+1
            return dict(id=r['id'],status=r['status'],elapsed=elapsed,baseline=r['baseline'],last=r['last'],peaks=dict(r['peaks']),count=r['count'],
                samples=[s for s in r['samples'] if s['seq']>after],events=[e for e in r['events'] if e['seq']>after_event],event_count=r['event_count'],
                historyTruncated=r['count']>self.capacity,eventsTruncated=r['event_count']>8192,
                swap_io=r['swap_io'].summary(),
                overhead=dict(cpu_seconds=r['cpu'],mean_ms=1000*r['wall']/r['attempts'] if r['attempts'] else None,max_ms=1000*r['max_wall'],attempts=r['attempts'],failures=r['failures'],expected=expected,missed=max(0,expected-r['count'])))

    def close(self):
        with self.cv:self.stopped=True;self.cv.notify_all()
        self.worker.join(timeout=2)
