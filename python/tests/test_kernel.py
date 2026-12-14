import unittest
from pathfinder_research import threshold,depth,intersections,reconstruct,split

class KernelTests(unittest.TestCase):
    def setUp(self):
        self.arch=((0,0),(0,100),(100,100),(100,0))
        self.line=((25,-5),(25,-5),(25,80),(25,80))
    def test_threshold(self):
        self.assertEqual(threshold(),.037841796875)
        self.assertEqual(depth(self.arch),6)
    def test_contact(self):
        h=intersections(self.arch,self.line)["contacts"][0]
        self.assertAlmostEqual(h["point"][1],65.944363317757,places=8)
        old=split(self.arch,h["a"])[1]
        new=reconstruct(self.arch,h["a"],1,h["point"],self.arch[3])
        for j in range(2):
            self.assertAlmostEqual(old[1][j]-old[0][j],new[1][j]-new[0][j],places=10)
    def test_ambiguous(self):
        self.assertTrue(intersections(self.line,self.line)["ambiguous"])
    def test_bad_precision(self):
        with self.assertRaises(ValueError): threshold(0)

if __name__=="__main__": unittest.main()