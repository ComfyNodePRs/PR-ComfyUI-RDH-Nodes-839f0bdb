import unittest
from types import SimpleNamespace as S
from performance import collect_snapshot
class TestPerformance(unittest.TestCase):
    def test_missing(self):
        x=collect_snapshot(None); self.assertIsNone(x['system_total']); self.assertIsNone(x['gpu_allocated'])
    def test_mps(self):
        ps=S(virtual_memory=lambda:S(total=1000,available=200),swap_memory=lambda:S(used=200),Process=lambda:S(memory_info=lambda:S(rss=99)))
        torch=S(mps=S(current_allocated_memory=lambda:50,driver_allocated_memory=lambda:80,recommended_max_memory=lambda:700))
        x=collect_snapshot(ps,torch,S(type='mps'));self.assertEqual((x['system_total'],x['process_rss'],x['gpu_allocated'],x['gpu_managed'],x['gpu_limit']),(1000,99,50,80,700))
    def test_cuda(self):
        torch=S(cuda=S(is_initialized=lambda:True,get_device_name=lambda d:'GPU',memory_allocated=lambda d:3,memory_reserved=lambda d:4,get_device_properties=lambda d:S(total_memory=10)))
        x=collect_snapshot(None,torch,S(type='cuda'));self.assertEqual((x['gpu_allocated'],x['gpu_managed'],x['gpu_limit']),(3,4,10))
