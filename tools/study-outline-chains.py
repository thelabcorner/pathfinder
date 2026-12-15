"""Compare chain partitions independently of direction and collinear anchors."""
import argparse
from pathlib import Path
import json
import runpy
import sys

ROOT=Path(__file__).resolve().parents[1]
v=runpy.run_path(str(ROOT/"tools/verify-boolean.py"))
load,request,compare,OutsideProfile,execute_boolean=(v[k] for k in ("load","request","compare","OutsideProfile","execute_boolean"))
def flat(roots):
    for r in roots:
        if r["type"]=="PathItem":yield r
        else:yield from flat(r.get("children",[]))
def canonical(points,closed,paint):
    p=[tuple(round(x) for x in a) for a in points]
    if closed and p[0]==p[-1]:p.pop()
    # Remove only points between collinear neighbors, not reversals.
    changed=True
    while changed and len(p)>2:
        changed=False
        for i in range(len(p)) if closed else range(1,len(p)-1):
            a,b,c=p[i-1],p[i],p[(i+1)%len(p)]
            u=(b[0]-a[0],b[1]-a[1]);w=(c[0]-b[0],c[1]-b[1])
            if u[0]*w[1]==u[1]*w[0] and u[0]*w[0]+u[1]*w[1]>=0:
                p.pop(i);changed=True;break
    if closed:
        r=p[::-1]
        key=min(tuple(s[i:]+s[:i]) for s in (p,r) for i in range(len(s)))
    else:key=min(tuple(p),tuple(p[::-1]))
    return closed,tuple(paint),key
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--check",action="store_true")
    p.add_argument("--binary",default=str(ROOT/"target/release"/("pathfinder.exe" if sys.platform=="win32" else "pathfinder")))
    args=p.parse_args()
    rows=load("observations","manifest")+load("arrangement-observations","arrangement-observations-manifest")
    results=[]
    for row in {r["id"]:r for r in rows}.values():
        if row["spec"]["op"]!="outline":continue
        try:compare(row)
        except OutsideProfile:continue
        predicted=execute_boolean(request(row),executable=args.binary)
        expected=[canonical([s["p"] for s in p["points"]],p["closed"],p["stroke"]["rgb"])
                  for p in flat(row["expanded"]["roots"]) if p.get("stroked") and p.get("stroke",{}).get("kind")=="RGBColor"]
        observed=[canonical(c["points"],c["closed"],c["stroke"]) for c in predicted["outline_chains"]]
        results.append(dict(id=row["id"],observed_chains=len(expected),predicted_chains=len(observed),match=sorted(expected)==sorted(observed)))
    report=dict(n=len(results),matches=sum(r["match"] for r in results),cases=results,
                contract="undirected chain geometry + RGB + closure, ignoring collinear subdivisions and output order")
    out=ROOT/"research/data/outline-chain-study.json"
    if args.check:assert json.loads(out.read_text(encoding="utf8"))==report
    else:out.write_bytes((json.dumps(report,indent=2)+"\n").encode("utf8"))
    print(json.dumps(report))
if __name__=="__main__":main()