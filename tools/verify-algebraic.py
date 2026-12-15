"""Independent exact SymPy resultants and distinct-root counts.

The optional dependency is confined to validation. The Rust runtime
does not invoke Python or SymPy.
"""
import argparse
import random
from pathlib import Path
import sys
import sympy as sp

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"python/src"))
from pathfinder_research import execute_geometry

t,u=sp.symbols("t u")
def cubic(c,v,j):
    a,b,c,d=[p[j] for p in c]
    return sp.expand(a*(1-v)**3+3*b*v*(1-v)**2+3*c*v*v*(1-v)+d*v**3)

def polynomial(a,b):
    return sp.Poly(sp.resultant(cubic(a,t,0)-cubic(b,u,0),
                                 cubic(a,t,1)-cubic(b,u,1),u),t,domain=sp.QQ)

def verify(p,coeffs,roots):
    observed=sp.Poly(sum(sp.Rational(x)*t**i for i,x in enumerate(coeffs)),t,domain=sp.QQ)
    assert not p.is_zero and not observed.is_zero
    assert observed.monic()==p.monic(),(p,observed)
    squarefree=p.sqf_part()
    assert sum(r["distinct_roots"] for r in roots)==squarefree.count_roots(0,1)
    for r in roots:
        lo,hi=sp.Rational(r["lo"],2**r["depth"]),sp.Rational(r["hi"],2**r["depth"])
        if lo==hi:
            assert lo==0 and squarefree.eval(0)==0 and r["distinct_roots"]==1
        else:
            # SymPy counts both endpoints; our cells count (lo, hi].
            n=squarefree.count_roots(lo,hi)-int(squarefree.eval(lo)==0)
            assert n==r["distinct_roots"],(p,r,n)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--binary",default=str(ROOT/"target/release"/("pathfinder.exe" if sys.platform=="win32" else "pathfinder")))
    args=p.parse_args()
    random.seed(2147)
    fixtures=[
        ([[0,0],[0,100],[100,100],[100,0]],[[50,-10],[50,-10],[50,100],[50,100]]),
        ([[0,0],[0,100],[100,100],[100,0]],[[-10,75],[-10,75],[110,75],[110,75]]),
        ([[0,0],[0,100],[100,100],[100,0]],[[-10,0],[-10,0],[110,0],[110,0]]),
    ]
    for _ in range(32):
        fixtures.append(tuple([[random.randint(-30,30),random.randint(-30,30)] for _ in range(4)] for _ in range(2)))
    checked=0;degenerate=0
    for a,b in fixtures:
        r=execute_geometry("algebraicProject",dict(a=a,b=b,depth=16),executable=args.binary)
        pa,pb=polynomial(a,b),polynomial(b,a)
        if pa.is_zero or pb.is_zero:
            assert r["classification"]=="unresolved-common-component-or-degeneracy"
            degenerate+=1;continue
        verify(pa,r["resultant_a"],r["a_roots"])
        verify(pb,r["resultant_b"],r["b_roots"])
        checked+=2
    print(f"{checked} exact resultant/root-count comparisons; {degenerate} degenerate pairs")

if __name__=="__main__":main()