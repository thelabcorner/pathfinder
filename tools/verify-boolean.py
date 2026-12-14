"""Independent cell-oracle validation and native/Python fixture transport."""
from pathlib import Path
import sys
import json
import hashlib
import math
import argparse

ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT/"python/src"),str(ROOT/"research/studies")]
from pathfinder_research import execute_boolean, execute_curves
from orthogonal_oracle import compare, OutsideProfile

def load(stem,manifest):
    base=ROOT/"research/data"
    raw=(base/(stem+".jsonl")).read_bytes()
    m=json.loads((base/(manifest+".json")).read_text())
    if hashlib.sha256(raw).hexdigest()!=m["sha256"]:
        raise ValueError("Corpus checksum mismatch")
    return [json.loads(line) for line in raw.splitlines()]

def request(row,curved=False):
    ops=[]
    for o in row["spec"]["operands"]:
        contours=[]
        for p in o["paths"]:
            if not p["closed"]:
                raise OutsideProfile("open input")
            if curved:
                pts=p["points"]
                segments=[[s["p"],s["out"],pts[(i+1)%len(pts)]["in"],pts[(i+1)%len(pts)]["p"]]
                          for i,s in enumerate(pts)]
                contours.append(dict(kind="cubic",segments=segments))
            else:
                contours.append(dict(kind="polygon",points=[s["p"] for s in p["points"]]))
        ops.append(dict(contours=contours,winding="evenOdd" if o.get("evenodd") else "nonZero",fill=o.get("fill")))
    req=dict(operation=row["spec"]["op"],operands=ops,grid_size=1e-6 if curved else 1)
    if curved:req["curve_tolerance"]=.02
    return req

def synthetic_path(points,fill,closed,stroke=None):
    return dict(type="PathItem",name="",closed=closed,filled=fill is not None,
                fill=dict(kind="RGBColor",rgb=fill) if fill is not None else None,
                stroked=stroke is not None,stroke=dict(kind="RGBColor",rgb=stroke) if stroke is not None else None,
                evenodd=False,points=[dict(p=p,**{"in":p,"out":p}) for p in points],children=[])

def synthetic_output(result):
    assert result["grid_size"]==1
    output=[]
    for region in result["regions"]:
        children=[synthetic_path(r,region["fill"],True) for r in region["contours"]]
        # Verify signed orientation and exact returned area independently.
        area2=lambda r:sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(r,r[1:]+r[:1]))
        areas=[area2(r) for r in region["contours"]]
        assert areas[0]>0 and all(a<0 for a in areas[1:])
        assert sum(areas)==int(region["area2_grid"])
        output.append(children[0] if len(children)==1 else dict(type="CompoundPathItem",name="",children=children))
    for e in result["edges"]:
        assert e["start"]!=e["end"] and e["width"]==0
        output.append(synthetic_path([e["start"],e["end"]],None,False,e["stroke"]))
    return dict(roots=output)

def signed_area(cubics):
    origin=cubics[0][0]
    sub=lambda a,b:[a[i]-b[i] for i in range(2)]
    mul=lambda a,k:[x*k for x in a]
    cross=lambda a,b:a[0]*b[1]-a[1]*b[0]
    terms=[]
    for cubic in cubics:
        p=[sub(x,origin) for x in cubic]
        a,b,c=sub(p[1],p[0]),sub(p[2],p[1]),sub(p[3],p[2])
        k=[p[0],mul(a,3),mul(sub(b,a),3),[c[i]-2*b[i]+a[i] for i in range(2)]]
        terms.extend(j*cross(k[i],k[j])/(i+j)/2 for i in range(4) for j in range(1,4))
    return math.fsum(terms)

def check_curve_area(result):
    total=0.
    for r in result["regions"]:
        areas=[]
        for ring in r["contours"]:
            assert all(c[3]==ring[(i+1)%len(ring)][0] for i,c in enumerate(ring))
            areas.append(signed_area(ring))
        assert areas[0]>0 and all(a<0 for a in areas[1:])
        assert abs(sum(areas)-r["area"])<=1e-6+1e-10*abs(r["area"])
        total+=r["area"]
    return total

def curve_output(result):
    check_curve_area(result)
    output=[]
    for region in result["regions"]:
        children=[]
        for ring in region["contours"]:
            assert all(c[0]==c[1] and c[2]==c[3] for c in ring),"nonlinear output in orthogonal profile"
            children.append(synthetic_path([c[0] for c in ring],region["fill"],True))
        output.append(children[0] if len(children)==1 else dict(type="CompoundPathItem",name="",children=children))
    for e in result["edges"]:
        assert e["width"]==0
        for c in e["segments"]:
            assert c[0]==c[1] and c[2]==c[3]
            output.append(synthetic_path([c[0],c[3]],None,False,e["stroke"]))
    return dict(roots=output)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--emit",action="store_true")
    parser.add_argument("--curves",action="store_true")
    parser.add_argument("--binary",default=str(ROOT/"target/release"/("pathfinder.exe" if sys.platform=="win32" else "pathfinder")))
    args=parser.parse_args()
    rows=load("observations","manifest")+load("arrangement-observations","arrangement-observations-manifest")
    unique={r["id"]:r for r in rows}
    cases=[];failed=[];n=0;curves=0
    for row in unique.values():
        try:compare(row)
        except OutsideProfile:continue
        req=request(row)
        if args.curves:
            req.pop("grid_size")
            req["epsilon"]=1e-6
            result=execute_curves(req,executable=args.binary)
            predicted={**row,"expanded":curve_output(result)}
        else:
            result=execute_boolean(req,executable=args.binary)
            predicted={**row,"expanded":synthetic_output(result)}
        # Crop uses the revised highest underlying owner policy.
        # Outline tests the original incident-face candidate, not the
        # subsequently falsified unpainted-owner variation.
        score=compare(predicted,revised=req["operation"]=="crop")
        ok=score["edge_geometry_match"] and score["edge_paint_match"] if req["operation"]=="outline" else score["partition_match"]
        if not ok:failed.append(score)
        n+=1
        if args.emit:cases.append(dict(id=row["id"],request=req,result=result))
    # Cross-runtime parity of curved *linearized* geometry on all new
    # circle-pair cases (including near-tangency and empty results).
    pair_areas={}
    for row in unique.values():
        if row["spec"]["family"]!="curve-pair-study":continue
        req=request(row,curved=True)
        if args.curves:
            req.pop("grid_size")
            req.pop("curve_tolerance")
            req["epsilon"]=1e-6
            result=execute_curves(req,executable=args.binary)
            assert result["geometry"]=="curve-preserving-experimental"
            label=row["spec"]["meta"]["label"]
            areas=pair_areas.setdefault(label,{})
            areas["a"]=abs(signed_area(req["operands"][0]["contours"][0]["segments"]))
            areas["b"]=abs(signed_area(req["operands"][1]["contours"][0]["segments"]))
            areas[req["operation"]]=check_curve_area(result)
        else:
            result=execute_boolean(req,executable=args.binary)
            assert result["geometry"]=="linearized"
            assert result["curve_tolerance"]==.02
        curves+=1
        if args.emit:cases.append(dict(id=row["id"],request=req,result=result))
    if args.curves:
        for label,a in pair_areas.items():
            for residual in (a["union"]+a["intersection"]-a["a"]-a["b"],
                             a["xor"]-a["union"]+a["intersection"],
                             a["difference"]+a["intersection"]-a["a"]):
                assert abs(residual)<.005,(label,residual)
    summary=dict(exact_cell_cases=n,linearized_curve_cases=0 if args.curves else curves,
                 curve_native_cases=curves if args.curves else 0,failures=failed)
    if args.emit:summary["cases"]=cases
    print(json.dumps(summary,separators=(",",":")))
    if failed:sys.exit(1)

if __name__=="__main__":main()