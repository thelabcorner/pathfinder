import json
from pathlib import Path
import sys
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"python/src"))
from pathfinder_research import execute_geometry
binary=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/"target/release"/("pathfinder.exe" if sys.platform=="win32" else "pathfinder")
line=lambda a,b:[a,a,b,b]
square=[[0,0],[100,0],[100,100],[0,100]]
subject=dict(contours=[dict(kind="polygon",points=square)],fill=[25,100,230])
arch=[[0,0],[0,100],[100,100],[100,0]]
fixtures=[]
for points in ([[-20,50],[50,80],[120,50]],[[20,50],[80,50]],[[-10,50],[110,50]]):
    fixtures.append(("slice",dict(subject=subject,cutters=[dict(kind="polygon",points=points)],grid_size=1/16384)))
fixtures.append(("slice",dict(subject=subject,cutters=[dict(kind="cubic",segments=[[[-20,50],[0,90],[100,90],[120,50]]])],grid_size=1e-6,curve_tolerance=.02)))
for cap in ("butt","square","round"):
    for pattern in ([],[10,10],[10,5,3]):
        fixtures.append(("expandStroke",dict(paths=[dict(segments=[line([0,0],[100,0])],closed=False)],width=10,tolerance=.001,cap=cap,dash_pattern=pattern)))
fixtures.append(("expandStroke",dict(paths=[dict(segments=[line(a,b) for a,b in zip(square,square[1:]+square[:1])],closed=True)],width=10,tolerance=.001,normalize=True)))
for b in ([[50,-10],[50,-10],[50,100],[50,100]],[[-10,75],[-10,75],[110,75],[110,75]],arch,[[200,0],[200,100],[300,100],[300,0]],[[0,30],[20,-30],[80,130],[100,50]]):
    for action in ("isolate","algebraicProject"):
        fixtures.append((action,dict(a=arch,b=b,depth=16)))
print(json.dumps([dict(action=a,request=r,result=execute_geometry(a,r,executable=binary)) for a,r in fixtures]))