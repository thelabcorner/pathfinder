"""Experimental cubic tessellation and reconstruction profile."""
import math
from .boolean import execute_boolean, execute_curves, execute_geometry

Q = 1 / 16384
def _add(a,b): return (a[0]+b[0],a[1]+b[1])
def _sub(a,b): return (a[0]-b[0],a[1]-b[1])
def _mul(a,s): return (a[0]*s,a[1]*s)
def _mix(a,b,t): return _add(a,_mul(_sub(b,a),t))
def _cross(a,b): return a[0]*b[1]-a[1]*b[0]
def _norm(a): return math.hypot(*a)
def _line(c): return tuple(c[0])==tuple(c[1]) and tuple(c[2])==tuple(c[3])
def _valid(c): return len(c)==4 and all(len(p)==2 and all(math.isfinite(v) and abs(v)<=1e6 for v in p) for p in c)
def threshold(precision=10):
    if not math.isfinite(precision) or not 0<precision<=10000: raise ValueError("precision out of range")
    return 4/3*math.ceil(precision*72/25400/Q)*Q
def depth(c, precision=10):
    if not _valid(c): raise ValueError("invalid cubic")
    tau=threshold(precision)
    if _line(c): return 0
    m=max(abs(c[i][j]-2*c[i+1][j]+c[i+2][j]) for i in range(2) for j in range(2))
    n=0
    while m>tau:
        m*=.25
        n+=1
        if n>16: raise ValueError("subdivision budget exceeded")
    return n
def split(c,t):
    a,b,d=_mix(c[0],c[1],t),_mix(c[1],c[2],t),_mix(c[2],c[3],t)
    e,f=_mix(a,b,t),_mix(b,d,t)
    g=_mix(e,f,t)
    return (c[0],a,e,g),(g,f,d,c[3])
def evaluate(c,t): return split(c,t)[0][3]
def _line_t(s):
    if s<=0: return 0.
    if s>=1: return 1.
    a,b=0.,1.
    for _ in range(52):
        t=(a+b)/2
        if t*t*(3-2*t)<s: a=t
        else: b=t
    return (a+b)/2
def _clamp(s): return max(0.,min(1.,s))
def intersections(a,b,precision=10):
    da,db=depth(a,precision),depth(b,precision)
    na,nb=2**da,2**db
    if na*nb>4_000_000: raise ValueError("pair budget exceeded")
    pa,pb=[evaluate(a,i/na) for i in range(na+1)],[evaluate(b,i/nb) for i in range(nb+1)]
    hits=[]
    ambiguous=False
    for i in range(na):
        p,u=pa[i],_sub(pa[i+1],pa[i])
        lu=_norm(u)
        for j in range(nb):
            r,v=pb[j],_sub(pb[j+1],pb[j])
            if any(min(p[k],pa[i+1][k])>max(r[k],pb[j+1][k]) or min(r[k],pb[j+1][k])>max(p[k],pa[i+1][k]) for k in range(2)): continue
            lv=_norm(v)
            if lu==0 or lv==0:
                ambiguous=True
                continue
            w,det=_sub(r,p),_cross(u,v)
            if abs(det)<=1e-13*lu*lv:
                if abs(_cross(u,w))<=1e-12*lu*max(_norm(w),1): ambiguous=True
                continue
            s,t=_cross(w,v)/det,_cross(w,u)/det
            if not (-1e-12<=s<=1+1e-12 and -1e-12<=t<=1+1e-12): continue
            aa=_line_t(_clamp(s)) if _line(a) else (i+_clamp(s))/na
            bb=_line_t(_clamp(t)) if _line(b) else (j+_clamp(t))/nb
            if any(abs(h["a"]-aa)<1e-10 and abs(h["b"]-bb)<1e-10 for h in hits): continue
            if len(hits)>=4096: raise ValueError("contact budget exceeded")
            hits.append(dict(a=aa,b=bb,point=_mix(p,pa[i+1],_clamp(s)),residual=_norm(_sub(evaluate(a,aa),evaluate(b,bb)))))
    hits.sort(key=lambda h:(h["a"],h["b"]))
    return dict(depth_a=da,depth_b=db,contacts=hits,ambiguous=ambiguous)
def reconstruct(c,a,b,start,end):
    if not _valid(c) or not (0<=a<b<=1) or not all(math.isfinite(v) and abs(v)<=1e6 for v in (*start,*end)): raise ValueError("invalid reconstruction")
    if _line(c): return (start,start,end,end)
    s=split(split(c,b)[0],a/b)[1]
    r=(start,_add(s[1],_sub(start,s[0])),_add(s[2],_sub(end,s[3])),end)
    if not _valid(r): raise ValueError("reconstruction out of bounds")
    return r
def analyze(request):
    precision=request.get("precision",10)
    return dict(threshold=threshold(precision),**intersections(request["a"],request["b"],precision))
from .boolean import execute_svg
