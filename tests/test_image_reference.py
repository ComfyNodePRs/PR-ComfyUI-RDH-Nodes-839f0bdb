"""Resolution IMAGE input regression tests; no torch or image allocation needed."""
import unittest
from nodes import RDHResolutionCalculator, calculate_resolution


class ShapeOnlyImage:
    def __init__(self, shape):
        self.shape = shape

    def __getitem__(self, key):
        raise AssertionError('The calculator must not inspect pixel data')

    def cpu(self):
        raise AssertionError('The calculator must not transfer the input image')


class TestImageReference(unittest.TestCase):
    def setUp(self):
        self.node = RDHResolutionCalculator()
        self.args = (985088, 'Custom', 13, 19, '16')

    def test_optional_socket_preserves_original_contract(self):
        contract = self.node.INPUT_TYPES()
        self.assertEqual(list(contract['required']), ['pixel_budget', 'aspect_ratio', 'ratio_width', 'ratio_height', 'multiple'])
        self.assertEqual(contract['optional']['image'][0], 'IMAGE')
        self.assertEqual(self.node.RETURN_TYPES, ('INT', 'INT'))
        self.assertEqual(self.node.RETURN_NAMES, ('width', 'height'))

    def test_depth_example_and_ui_metadata(self):
        result = self.node.calculate(*self.args, image=ShapeOnlyImage((1,1448,1014,3)))
        self.assertEqual(result['result'], (832,1184))
        self.assertEqual(result['ui']['rdh_reference_size'], [{
            'width':1014,'height':1448,'output_width':832,'output_height':1184,
            'pixel_budget':985088,'multiple':16,
        }])

    def test_wire_overrides_preset_and_manual_components(self):
        for ratio, rw, rh in [('1:1',1,1), ('Custom',1,5), ('19:13',19,13)]:
            result=self.node.calculate(985088,ratio,rw,rh,'16',ShapeOnlyImage((2,1448,1014,3)))
            self.assertEqual(result['result'],(832,1184))

    def test_4k_reference_changes_budget_not_input(self):
        image=ShapeOnlyImage((1,2160,3840,3))
        for budget in (985088,1048576,2073600):
            for multiple in ('8','16','32','64'):
                actual=self.node.calculate(budget,'1:1',1,1,multiple,image)['result']
                self.assertEqual(actual,calculate_resolution(budget,'Custom',16,9,multiple))
        self.assertEqual(image.shape,(1,2160,3840,3))

    def test_manual_values_unchanged_after_wired_execution(self):
        expected=self.node.calculate(*self.args)
        self.assertEqual(expected,(816,1200))
        self.node.calculate(*self.args,image=ShapeOnlyImage((1,1448,1014,3)))
        self.assertEqual(self.node.calculate(*self.args),expected)
        self.assertNotEqual(self.node.calculate(985088,'Custom',14,19,'16'),expected)

    def test_invalid_images(self):
        for shape in [(),(1448,1014,3),(0,1448,1014,3),(1,0,1014,3),(1,1448,0,3),(1,1448,1014,0)]:
            with self.subTest(shape=shape),self.assertRaises(ValueError):
                self.node.calculate(*self.args,image=ShapeOnlyImage(shape))

    def test_budget_and_alignment_still_validated(self):
        image=ShapeOnlyImage((1,1448,1014,3))
        for budget,multiple in [(4095,'16'),(985088,'24'),(16777217,'16')]:
            with self.assertRaises(ValueError):
                self.node.calculate(budget,'1:1',1,1,multiple,image)

if __name__ == '__main__': unittest.main()
