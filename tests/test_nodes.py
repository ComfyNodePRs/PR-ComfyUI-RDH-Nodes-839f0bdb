import unittest
from nodes import RDHPrompt, RDHResolutionCalculator, calculate_resolution, PRESETS, ALIGNMENTS, RDHPerformanceMonitor, VERSION, CATEGORY

class TestRDH(unittest.TestCase):
    def test_original(self): self.assertEqual(calculate_resolution(1011712,"13:19",1,1,"16"),(832,1216))
    def test_square(self): self.assertEqual(calculate_resolution(1048576,"1:1",1,1,"16"),(1024,1024))
    def test_custom(self): self.assertEqual(calculate_resolution(1011712,"Custom",13,19,"16"),(832,1216))
    def test_orientation(self): self.assertEqual(calculate_resolution(1011712,"19:13",1,1,"16"),(1216,832))
    def test_pixel_budget_boundaries(self):
        self.assertEqual(calculate_resolution(4096,"1:1",1,1,"8"),(64,64))
        self.assertEqual(calculate_resolution(16777216,"1:1",1,1,"64"),(4096,4096))
    def test_rounding_tie_goes_up(self):
        self.assertEqual(calculate_resolution(4096,"Custom",81,64,"16"),(80,64))
    def test_presets(self):
        for p in PRESETS:
            for m in ALIGNMENTS:
                w,h=calculate_resolution(1048576,p,4,5,m)
                self.assertEqual(w%int(m),0); self.assertEqual(h%int(m),0)
                self.assertLess(abs(w*h/1048576-1),0.12)
    def test_bad_values(self):
        for params in [(0,"1:1",1,1,"8"),(1048576,"Custom",0,1,"8"),(1048576,"invalid",1,1,"8"),(1048576,"1:1",1,1,"7"),(1048576,"1:1",1,1,"24"),(4095,"1:1",1,1,"8"),(16777217,"1:1",1,1,"8"),(16777216,"Custom",1000,1,"8")]:
            with self.assertRaises(ValueError): calculate_resolution(*params)
    def test_pass_through(self):
        for text in ["", "  Do not include text.\n\nPortrait — 日本語  "]:
            self.assertEqual(RDHPrompt().output_prompt(text),(text,))
    def test_node_contract(self):
        self.assertEqual(RDHResolutionCalculator().calculate(1011712,"13:19",13,19,"16"),(832,1216))
        self.assertEqual(RDHPrompt.RETURN_TYPES,("STRING",))

    def test_flat_category(self):
        for node in (RDHPrompt,RDHPerformanceMonitor,RDHResolutionCalculator):
            self.assertEqual(node.CATEGORY,"🔴 Red Devil House")
        self.assertNotIn("/",CATEGORY)
    def test_release_registration(self):
        import importlib.util
        import pathlib
        import sys
        from unittest.mock import patch
        root = pathlib.Path(__file__).resolve().parents[1]
        spec = importlib.util.spec_from_file_location("_rdh_release_test", root / "__init__.py", submodule_search_locations=[str(root)])
        module = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"_rdh_release_test": module, "_rdh_release_test.performance": None}):
            spec.loader.exec_module(module)
            self.assertEqual(set(module.NODE_CLASS_MAPPINGS), {"RDHPrompt", "RDHResolutionCalculator", "RDHPerformanceMonitor"})
            self.assertEqual(set(module.NODE_DISPLAY_NAME_MAPPINGS), set(module.NODE_CLASS_MAPPINGS))
    def test_version(self):
        self.assertEqual(VERSION,"0.6.1")

if __name__ == "__main__": unittest.main()
