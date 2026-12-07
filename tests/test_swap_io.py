import ctypes
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from performance import swap_counters, _darwin_swap, _DarwinVMStats
from recorder import SwapIO, Recorder

MIB = 1048576


def sample(t, incoming, outgoing, source='test'):
    return dict(swap_counter_time=t, swap_in_bytes=incoming, swap_out_bytes=outgoing,
                swap_io_source=source)


class TestSwapIO(unittest.TestCase):
    def test_rates_and_totals(self):
        s = SwapIO()
        self.assertIsNone(s.add(sample(10, 100*MIB, 200*MIB), 10, None, 4)['swap_in_bps'])
        r = s.add(sample(12, 104*MIB, 200*MIB), 10, None, 4)
        self.assertEqual((r['swap_in_bps'], r['swap_out_bps']), (2*MIB, 0))
        self.assertEqual((r['swap_from'], r['swap_t']), (0, 2))
        r = s.add(sample(13, 104*MIB, 207*MIB), 10, None, 4)
        self.assertEqual(r['swap_out_bps'], 7*MIB)
        self.assertEqual(s.summary()['totals'], {'swap_in_bps': 4*MIB, 'swap_out_bps': 7*MIB})
        self.assertEqual(s.summary()['coverage']['swap_in_bps'], 3)

    def test_missing_reset_long_gap_and_run_boundaries(self):
        s = SwapIO()
        self.assertIsNone(s.add(sample(9, 0, 0), 10, None, 4)['swap_in_bps'])
        s.add(sample(11, 100, 100), 10, None, 4)
        self.assertIsNone(s.add(sample(12, None, None), 10, None, 4)['swap_in_bps'])
        self.assertIsNone(s.add(sample(13, 200, 200), 10, None, 4)['swap_in_bps'])
        r = s.add(sample(14, 1, 220), 10, None, 4)
        self.assertIsNone(r['swap_in_bps']); self.assertEqual(r['swap_out_bps'], 20)
        self.assertIsNone(s.add(sample(20, 200, 300), 10, None, 4)['swap_out_bps'])
        self.assertEqual(s.add(sample(21, 201, 301), 10, None, 4)['swap_in_bps'], 1)
        self.assertIsNone(s.add(sample(22, 202, 302), 10, 21.5, 4)['swap_in_bps'])
        self.assertEqual(s.summary()['totals'], {'swap_in_bps': 1, 'swap_out_bps': 21})
        self.assertIsNone(SwapIO().summary()['totals']['swap_in_bps'])

    def test_linux_real_format_and_missing_counter(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/'vmstat'
            path.write_text('pgpgin 999\npswpin 4\npswpout 7\n')
            p = SimpleNamespace(PROCFS_PATH=d)
            with patch('performance.os.sysconf', return_value=4096):
                result = swap_counters('Linux', p)
                self.assertEqual((result['swap_in_bytes'], result['swap_out_bytes']), (16384, 28672))
                path.write_text('pswpin 4\n')
                self.assertIsNone(swap_counters('Linux', p)['swap_out_bytes'])
        self.assertIsNone(swap_counters('Windows', None)['swap_in_bytes'])

    def test_darwin_reads_swap_fields_not_pageins(self):
        def read(host, flavor, data, count):
            self.assertEqual((host, flavor), (42, 4))
            s = ctypes.cast(data, ctypes.POINTER(_DarwinVMStats)).contents
            s.pageins, s.pageouts, s.swapins, s.swapouts = 900, 800, 4, 7
            return 0
        with patch('performance._darwin_api', return_value=(read, 42, 16384)):
            self.assertEqual(_darwin_swap(), (65536, 114688))
        def short(host, flavor, data, count):
            ctypes.cast(count, ctypes.POINTER(ctypes.c_uint32)).contents.value = 24
            return 0
        with patch('performance._darwin_api', return_value=(short, 42, 16384)):
            self.assertIsNone(swap_counters('Darwin', None)['swap_in_bytes'])

    def test_recorder_totals_survive_history_truncation(self):
        count = 0
        def snapshot():
            nonlocal count
            count += 1
            return sample(time.monotonic(), count*MIB, 2*count*MIB)
        r = Recorder(snapshot, interval=.03, capacity=2)
        self.addCleanup(r.close)
        r.arm('client', True)
        r.idle_snapshot()
        r.event('execution_start', {'prompt_id':'p'}, 'client')
        deadline = time.monotonic()+2
        while time.monotonic()<deadline:
            d = r.read('client','p')
            if d['count']>=5:
                break
            time.sleep(.005)
        else:
            self.fail('collector did not produce samples')
        r.event('execution_success', {'prompt_id':'p'}, 'client')
        d = r.read('client','p')
        self.assertTrue(d['historyTruncated'])
        self.assertEqual(len(d['samples']), 2)
        self.assertGreaterEqual(d['swap_io']['intervals']['swap_in_bps'], 4)
        self.assertEqual(d['swap_io']['totals']['swap_in_bps'], d['swap_io']['intervals']['swap_in_bps']*MIB)
        self.assertEqual(d['swap_io']['totals']['swap_out_bps'], 2*d['swap_io']['totals']['swap_in_bps'])
        self.assertEqual(r.read('client','p',after=d['count'])['swap_io'], d['swap_io'])


if __name__ == '__main__':
    unittest.main()
