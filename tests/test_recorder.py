import time
import unittest
from recorder import Recorder


def sample():
    return dict(system_total=1000,system_available=200,swap_used=50,process_rss=25,gpu_allocated=30,gpu_managed=40)


class TestRecorder(unittest.TestCase):
    def setUp(self):
        self.r=Recorder(sample, interval=.02, capacity=3)
        self.addCleanup(self.r.close)
    def event(self,name,pid='a',sid='client',**kwargs):
        self.r.event(name,dict(prompt_id=pid,**kwargs),sid)
    def start(self):
        self.r.arm('client',True);self.r.idle_snapshot();self.event('execution_start')
    def await_count(self,n):
        deadline=time.monotonic()+2
        while time.monotonic()<deadline:
            data=self.r.read('client','a')
            if data and data['count']>=n:return data
            time.sleep(.005)
        self.fail('collector did not produce samples')
    def test_unarmed(self):
        self.event('execution_start');self.assertIsNone(self.r.read('client'))
    def test_independent_collection_and_completion(self):
        self.start();self.event('executing',node='1');time.sleep(.03);self.event('executing',node='2');self.event('progress',node='2',value=1,max=8)
        self.await_count(4);self.event('execution_success');d=self.r.read('client','a')
        self.assertEqual(d['status'],'Completed');self.assertEqual(d['peaks']['system_used'],800);self.assertEqual(d['baseline']['swap_used'],50)
        self.assertEqual(len(d['samples']),3);self.assertTrue(d['historyTruncated']);self.assertEqual(len(d['events']),3)
        self.assertGreaterEqual(d['overhead']['cpu_seconds'],0);self.assertGreater(d['overhead']['mean_ms'],0)
        self.assertIsNone(self.r.read('another','a'));self.assertEqual(self.r.read('client','a',d['count'],3)['samples'],[])
        time.sleep(.04);n=self.r.read('client','a')['count'];time.sleep(.05);self.assertEqual(self.r.read('client','a')['count'],n)
    def test_new_run_cursor_and_no_cross_client(self):
        self.start();self.await_count(1);self.event('execution_interrupted');self.event('execution_start',pid='b');time.sleep(.04)
        self.assertEqual(self.r.read('client')['id'],'b');self.assertTrue(self.r.read('client',after=100,known_id='a')['samples']);self.assertEqual(self.r.read('client','a')['status'],'Interrupted')
    def test_disarm(self):
        self.start();self.r.arm('client',False);self.await_count(2);self.event('execution_success');self.event('execution_start',pid='b');self.assertIsNone(self.r.read('client','b'))
    def test_failed_samples(self):
        def fail():raise RuntimeError('mock error')
        self.r.snapshot=fail;self.r.arm('client',True);self.event('execution_start');time.sleep(.09);self.event('execution_error');d=self.r.read('client')
        self.assertEqual(d['status'],'Failed');self.assertEqual(d['count'],0);self.assertGreater(d['overhead']['failures'],0);self.assertGreater(d['overhead']['missed'],0)
    def test_slow_samples_no_catchup_burst(self):
        def slow():time.sleep(.065);return sample()
        self.r.snapshot=slow;self.r.arm('client',True);self.event('execution_start');self.await_count(2);self.event('execution_success');d=self.r.read('client')
        self.assertGreater(d['overhead']['missed'],0);self.assertGreaterEqual(d['overhead']['mean_ms'],60)
        self.assertGreater(d['samples'][1]['t']-d['samples'][0]['t'],.05)
