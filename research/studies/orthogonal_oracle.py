"""Independent exact finite-cell oracle for integral rectilinear fixtures.

This is a research reference, not the production cubic engine. Integer
coordinate normalization applies only within 1e-8 pt of an integer.
All subsequent cell areas, winding, edge lengths and connectivity are exact.
"""
from collections import Counter
from itertools import pairwise
import json
from pathlib import Path
import hashlib
import sys

ROOT = Path(__file__).resolve().parents[1]

class OutsideProfile(ValueError):
    pass

def integer(v):
    if not isinstance(v, (int, float)) or abs(v-round(v)) > 1e-8:
        raise OutsideProfile("nonintegral coordinate")
    return round(v)

def contour(p, require_closed=True):
    if require_closed and not p["closed"]:
        raise OutsideProfile("open path")
    pts=[]
    for s in p["points"]:
        a=tuple(map(integer,s["p"]))
        if tuple(map(integer,s["in"]))!=a or tuple(map(integer,s["out"]))!=a:
            raise OutsideProfile("curved edge")
        pts.append(a)
    edges=list(pairwise(pts+([pts[0]] if pts and p["closed"] else [])))
    if any(a[0]!=b[0] and a[1]!=b[1] for a,b in edges):
        raise OutsideProfile("nonorthogonal edge")
    return edges

def winding(edges,x,y):
    # x,y are doubled cell-center coordinates. No point can be on an edge.
    return sum((1 if b[1]>a[1] else -1) for a,b in edges
               if a[0]==b[0] and 2*a[0]>x
               and 2*min(a[1],b[1])<=y<2*max(a[1],b[1]))

def contains(obj,x,y):
    w=winding(obj["edges"],x,y)
    return w%2!=0 if obj["evenodd"] else w!=0

def paint(p,field):
    c=p.get(field)
    return tuple(c["rgb"]) if c and c.get("kind")=="RGBColor" else None

def operands(row):
    return [{"edges":[e for p in o["paths"] for e in contour(p)],
             "evenodd":o.get("evenodd",False),
             "fill":tuple(o["fill"]) if o.get("fill") is not None else None}
            for o in row["spec"]["operands"]]

def objects(nodes):
    """Do not treat the individual holes of a compound as painted objects."""
    for n in nodes:
        if n["type"]=="GroupItem":
            yield from objects(n["children"])
        elif n["type"]=="CompoundPathItem":
            children=n["children"]
            if not children: continue
            if any(p["type"]!="PathItem" for p in children):
                raise OutsideProfile("unknown compound child")
            p=children[0]
            yield {"edges":[e for child in children for e in contour(child)],
                   "evenodd":p["evenodd"],"fill":paint(p,"fill") if p["filled"] else None,
                   "name":n["name"],"stroke":None,"closed":True}
        elif n["type"]=="PathItem":
            yield {"edges":contour(n,False),"evenodd":n["evenodd"],
                   "fill":paint(n,"fill") if n["filled"] and n["closed"] else None,
                   "name":n["name"],"stroke":paint(n,"stroke") if n["stroked"] else None,
                   "closed":n["closed"]}
        else:
            raise OutsideProfile("unknown output type")

def policy(op,mask,ops,revised=False):
    """Return (partition identity, paint), or None for unselected cells."""
    n=len(ops)
    inside=[i for i in range(n) if mask>>i&1]
    painted=[i for i in inside if ops[i]["fill"] is not None]
    top=painted[-1] if painted else None
    if op in ("union","intersection","xor","difference","minusBack"):
        keep={"union":bool(mask),"intersection":mask==(1<<n)-1,
              "xor":len(inside)%2==1,"difference":mask==1,
              "minusBack":mask==1<<(n-1)}[op]
        color=ops[0 if op=="difference" else n-1]["fill"]
        return (0,color) if keep and color is not None else None
    if op=="divide": return (mask,ops[top]["fill"]) if top is not None else None
    if op=="trim": return (top,ops[top]["fill"]) if top is not None else None
    if op=="merge": return (ops[top]["fill"],ops[top]["fill"]) if top is not None else None
    if op=="crop":
        below=[i for i in painted if i<n-1]
        return (below[-1] if revised else mask,ops[below[-1]]["fill"]) if mask>>(n-1)&1 and below else None
    raise ValueError(op)

def regions(labels,xs,ys):
    """Edge-connected components with constant label; vertex contact alone
    does not merge two open interiors."""
    unseen=set(labels)
    result=[];components={}
    while unseen:
        cell=unseen.pop()
        label=labels[cell]; stack=[cell];area=0;members=[]
        while stack:
            i,j=stack.pop()
            members.append((i,j))
            area+=(xs[i+1]-xs[i])*(ys[j+1]-ys[j])
            for q in ((i-1,j),(i+1,j),(i,j-1),(i,j+1)):
                if q in unseen and labels[q]==label:
                    unseen.remove(q);stack.append(q)
        result.append((label[1],area))
        canonical=min(members)
        for member in members:components[member]=canonical
    return sorted(result),components

def edge_keys(edges,xs,ys):
    for a,b in edges:
        if a==b: continue
        if a[0]==b[0]:
            for y,z in pairwise(ys):
                if min(a[1],b[1])<=y<z<=max(a[1],b[1]):
                    yield (a[0],y,a[0],z)
        else:
            for x,z in pairwise(xs):
                if min(a[0],b[0])<=x<z<=max(a[0],b[0]):
                    yield (x,a[1],z,a[1])

def compare(row,revised=False):
    ops=operands(row)
    observed=list(objects(row["expanded"]["roots"]))
    source=list(objects(row["source"]["roots"]))
    edges=[e for o in ops+observed+source for e in o["edges"]]
    xs=sorted({p[0] for e in edges for p in e})
    ys=sorted({p[1] for e in edges for p in e})
    if len(xs)*len(ys)>10000: raise OutsideProfile("cell budget")
    op=row["spec"]["op"]; masks={};expected={};actual={};source_paint={}
    area_errors=Counter()
    for i,(x0,x1) in enumerate(pairwise(xs)):
        for j,(y0,y1) in enumerate(pairwise(ys)):
            cell=i,j;x=x0+x1;y=y0+y1
            mask=sum(1<<k for k,o in enumerate(ops) if contains(o,x,y))
            masks[cell]=mask
            for k,o in enumerate(source):
                if o["fill"] is not None and contains(o,x,y):
                    source_paint[cell]=o["fill"];break
            if op!="outline":
                label=policy(op,mask,ops,revised)
                if label is not None: expected[cell]=label
            for k,o in enumerate(observed):
                if o["fill"] is not None and contains(o,x,y):
                    actual[cell]=(k,o["fill"]);break
    if op=="outline":
        # Hypothesis: keep boundaries between different membership vectors
        # with at least one painted incident face; use the highest painted
        # owner among both incident faces. Compare atomic edges, not chains.
        exp=Counter();act=Counter()
        def side(a,b,key):
            ma,mb=masks.get(a,0),masks.get(b,0)
            if ma==mb:return
            colors=[o["fill"] for k,o in enumerate(ops) if (ma|mb)>>k&1 and o["fill"] is not None]
            if revised:
                # Alternative discovered after scoring: a completely
                # unpainted front owner on both incident faces hides this
                # boundary. An unpainted cutter can still create an edge.
                ia=ma.bit_length()-1;ib=mb.bit_length()-1
                if all(i<0 or ops[i]["fill"] is None for i in (ia,ib)):return
            if colors:exp[key,colors[-1]]+=1
        for i,x in enumerate(xs):
            for j,(y,z) in enumerate(pairwise(ys)):
                side((i-1,j),(i,j),(x,y,x,z))
        for j,y in enumerate(ys):
            for i,(x,z) in enumerate(pairwise(xs)):
                side((i,j-1),(i,j),(x,y,z,y))
        for o in observed:
            if o["stroke"] is not None:
                for e in edge_keys(o["edges"],xs,ys):act[e,o["stroke"]]+=1
        def length(c):
            return sum((abs(e[0]-e[2])+abs(e[1]-e[3]))*n for (e,_),n in c.items())
        exp_geom=Counter();act_geom=Counter()
        for (e,_),n in exp.items():exp_geom[e]+=n
        for (e,_),n in act.items():act_geom[e]+=n
        return {"id":row["id"],"op":op,"family":row["spec"]["family"],
                "edge_geometry_match":exp_geom==act_geom,"edge_paint_match":exp==act,
                "expected_length":length(exp),"observed_length":length(act),
                "missing_length":length(exp-act),"extra_length":length(act-exp)}
    # Retained appearance is separate from name preservation or exact
    # structural identity. In particular the evenodd compound may be
    # reoriented and renamed while retaining its painted region.
    fallback=not expected and bool(actual) and source_paint=={c:v[1] for c,v in actual.items()}
    name_retention=bool(observed) and all(o["name"].startswith("operand-") for o in observed)
    for cell in expected.keys()|actual.keys():
        i,j=cell;area=(xs[i+1]-xs[i])*(ys[j+1]-ys[j])
        if (cell in expected)!=(cell in actual):area_errors["coverage"]+=area
        if (expected.get(cell,(None,None))[1]!=actual.get(cell,(None,None))[1]):area_errors["paint"]+=area
    er,ep=regions(expected,xs,ys);ar,ap=regions(actual,xs,ys)
    return {"id":row["id"],"op":op,"family":row["spec"]["family"],"fallback":fallback,
            "coverage_match":area_errors["coverage"]==0,"paint_match":area_errors["paint"]==0,
            "partition_match":ep==ap and area_errors["paint"]==0,"expected_regions":er,"observed_regions":ar,
            "all_operand_names_retained":name_retention,
            "coverage_error_area":area_errors["coverage"],"paint_error_area":area_errors["paint"]}

def run(paths,revised=False):
    rows=[];excluded=[];seen=set()
    for path in paths:
        raw=path.read_bytes()
        manifest=json.loads(path.with_name(path.stem+"-manifest.json").read_text()) if path.stem!="observations" else json.loads(path.with_name("manifest.json").read_text())
        if hashlib.sha256(raw).hexdigest()!=manifest["sha256"]:raise ValueError("corpus checksum mismatch")
        for line in raw.splitlines():
            row=json.loads(line)
            if row["id"] in seen:continue
            seen.add(row["id"])
            try:rows.append(compare(row,revised))
            except OutsideProfile as e:excluded.append({"id":row["id"],"reason":str(e)})
    summary={}
    for op in sorted({r["op"] for r in rows}):
        group=[r for r in rows if r["op"]==op]
        summary[op]={"n":len(group)}
        for k in ("coverage_match","paint_match","partition_match","fallback","edge_geometry_match","edge_paint_match"):
            if k in group[0]:summary[op][k]=sum(r[k] for r in group)
    return {"unique_input":len(seen),"eligible":len(rows),"excluded":excluded,"summary":summary,"cases":rows}

if __name__=="__main__":
    paths=[ROOT/"data/observations.jsonl"]
    extra=ROOT/"data/arrangement-observations.jsonl"
    if extra.exists():paths.append(extra)
    result=run(paths)
    revised=run(paths,True)
    result["posthoc_revision"]={"summary":revised["summary"],"changed_cases":[r for r,s in zip(revised["cases"],result["cases"]) if r!=s]}
    output=ROOT/"data/orthogonal-score.json"
    serialized=json.dumps(result,indent=2)+"\n"
    if "--check" in sys.argv:
        if json.loads(output.read_text(encoding="utf8"))!=json.loads(serialized):
            raise AssertionError("Exact orthogonal study results changed")
    else:
        output.write_bytes(serialized.encode("utf8"))
    print(json.dumps({k:v for k,v in result.items() if k not in ("cases","excluded")},indent=2))