// Reproducible studies on the immutable public corpora.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {intersections,evaluate,split,Q} from "../typescript/dist/index.js";
const url=name=>new URL("../research/data/"+name,import.meta.url);
const load=(stem,manifest)=>{
  const raw=fs.readFileSync(url(stem+".jsonl"),"utf8"),m=JSON.parse(fs.readFileSync(url(manifest+".json"),"utf8"));
  if(createHash("sha256").update(raw).digest("hex")!==m.sha256)throw Error("Corpus checksum mismatch");
  return raw.trim().split("\n").map(JSON.parse);
};
const all=[...load("observations","manifest"),...load("arrangement-observations","arrangement-observations-manifest")];
const rows=[...new Map(all.map(r=>[r.id,r])).values()];
const byId=new Map(rows.map(r=>[r.id,r]));
const flat=r=>r.flatMap(p=>p.type==="PathItem"?[p]:flat(p.children??[]));
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],add=(a,b)=>[a[0]+b[0],a[1]+b[1]],mul=(a,k)=>[a[0]*k,a[1]*k];
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0],norm=a=>Math.hypot(...a),dist=(a,b)=>norm(sub(a,b));
const stats=errors=>({n:errors.length,rmse:errors.length?Math.sqrt(errors.reduce((n,e)=>n+e*e,0)/errors.length):null,
  max:errors.length?Math.max(...errors):null,withinGrid:errors.filter(e=>e<=Q*Math.SQRT2).length});
const curves=p=>p.points.slice(0,p.closed?p.points.length:p.points.length-1).map((s,i)=>{
  const n=p.points[(i+1)%p.points.length];return [s.p,s.out,n.in,n.p];
});
const deriv=(c,t)=>add(add(mul(sub(c[1],c[0]),3*(1-t)**2),mul(sub(c[2],c[1]),6*t*(1-t))),mul(sub(c[3],c[2]),3*t*t));
// Newton is a local comparison oracle, not independent global root isolation.
function refine(a,b,t,u){
  for(let i=0;i<32;i++){
    const x=evaluate(a,t),y=evaluate(b,u),f=sub(x,y),v=deriv(a,t),w=deriv(b,u),d=cross(v,w);
    const sine=Math.abs(d)/(norm(v)*norm(w));
    if(!Number.isFinite(sine)||sine<1e-6)return null;
    if(norm(f)<1e-10)return {point:mul(add(x,y),.5),t,u,residual:norm(f),sine};
    const nt=t-cross(f,w)/d,nu=u-cross(f,v)/d;
    if(nt<0||nt>1||nu<0||nu>1||!Number.isFinite(nt+nu))return null;
    t=nt;u=nu;
  }
  return null;
}
const pairRows=[];
for(const r of rows.filter(r=>r.spec.family==="curve-pair-study"||r.spec.family==="tangent"||r.id.startsWith("circle-pair-"))){
  const src=flat(r.source.roots),a=src.find(p=>p.name==="operand-0"),b=src.find(p=>p.name==="operand-1"),out=flat(r.expanded.roots);
  const sourceAnchors=[...a.points,...b.points].map(p=>p.p);
  const outputAnchors=out.flatMap(p=>p.points.map(s=>s.p));
  const hits=[];let ambiguousPairs=0;
  for(const ca of curves(a))for(const cb of curves(b)){
    const h=intersections(ca,cb);
    if(h.ambiguous)ambiguousPairs++;
    for(const contact of h.contacts){
      if(hits.some(s=>dist(s.point,contact.point)<1e-7))continue;
      const exact=refine(ca,cb,contact.a,contact.b);
      // Exclude shared source anchors from numerical scoring; retain their
      // status and candidate counts so tangencies are not hidden.
      const nearSource=sourceAnchors.some(p=>dist(p,contact.point)<.01);
      const nearest=exact?outputAnchors.slice().sort((a,b)=>dist(a,exact.point)-dist(b,exact.point))[0]:null;
      const isolated=exact&&!nearSource&&nearest&&dist(nearest,exact.point)<.5;
      hits.push({point:contact.point,a:contact.a,b:contact.b,originalResidual:contact.residual,
        exact,nearSource,matched:!!isolated,
        ...(isolated?{observed:nearest,chordError:dist(nearest,contact.point),refinedError:dist(nearest,exact.point)}:{})});
    }
  }
  pairRows.push({id:r.id,family:r.spec.family,op:r.spec.op,ambiguousPairs,contacts:hits,
    pathCount:out.length,retainedInputs:out.length>0&&out.every(p=>p.name?.startsWith("operand-"))});
}
const scored=pairRows.flatMap(r=>r.contacts.filter(h=>h.matched));
const pairSummary={cases:pairRows.length,candidates:pairRows.reduce((n,r)=>n+r.contacts.length,0),matched:scored.length,
  chord:stats(scored.map(h=>h.chordError)),refined:stats(scored.map(h=>h.refinedError)),
  ambiguousCases:pairRows.filter(r=>r.ambiguousPairs).length,
  byOperation:Object.fromEntries(Object.entries(Object.groupBy(pairRows,r=>r.op)).map(([op,v])=>[op,{
    cases:v.length,chord:stats(v.flatMap(r=>r.contacts.filter(h=>h.matched).map(h=>h.chordError))),
    refined:stats(v.flatMap(r=>r.contacts.filter(h=>h.matched).map(h=>h.refinedError)))}]))};
// Use the independent curve/line score's contact association. Compare only
// cases in which the immediate output neighbor really is the retained P3.
const model=JSON.parse(fs.readFileSync(url("model-score.json"),"utf8"));
const handles=[];
for(const r of model.observations){
  const row=byId.get(r.id),src=flat(row.source.roots),a=src.find(p=>p.name==="operand-0");
  const c=curves(a)[0],right=split(c,r.t)[1],delta=sub(r.measured,right[0]);
  for(const p of flat(row.expanded.roots)){
    const n=p.points.length;
    if(!p.closed||n<3)continue;
    const i=p.points.findIndex(s=>dist(s.p,r.measured)<1e-9);
    if(i<0)continue;
    const prev=p.points[(i+n-1)%n],next=p.points[(i+1)%n],contact=p.points[i];
    const forward=dist(next.p,c[3])<Q*4,backward=dist(prev.p,c[3])<Q*4;
    if(forward===backward)continue;
    const h=forward?contact.out:contact.in,end=forward?next.in:prev.out;
    handles.push({id:r.id,raw:dist(right[1],h),corrected:dist(add(right[1],delta),h),end:dist(right[2],end)});
    break;
  }
}
const handleSummary={eligible:handles.length,raw:stats(handles.map(h=>h.raw)),
  corrected:stats(handles.map(h=>h.corrected)),retainedEnd:stats(handles.map(h=>h.end))};
const rounding=[];
for(const r of rows.filter(r=>r.spec.family==="rounding-order")){
  const b=flat(r.source.roots).find(p=>p.name==="operand-1"),out=flat(r.expanded.roots);
  rounding.push({id:r.id,source:Math.min(...b.points.map(p=>p.p[0])),
    actual:Math.min(...out.flatMap(p=>p.points.map(s=>s.p[0])))});
}
const rounders={nearest:Math.round,floor:Math.floor,ceil:Math.ceil,trunc:Math.trunc,
  even:x=>{const n=Math.floor(x);return x-n===.5?n+(n%2!==0):Math.round(x);},
  away:x=>Math.sign(x)*Math.round(Math.abs(x))};
const roundingModels=[];
for(const [rule,round] of Object.entries(rounders)){
  const q=x=>round(x/Q)*Q;
  for(const [order,f] of [["grid",q],["grid-f32",x=>Math.fround(q(x))],["f32-grid",x=>q(Math.fround(x))]]){
    const errors=rounding.map(r=>Math.abs(f(r.source)-r.actual));
    roundingModels.push({rule,order,n:errors.length,matches:errors.filter(e=>e<1e-8).length,max:Math.max(...errors)});
  }
}
roundingModels.sort((a,b)=>b.matches-a.matches||a.max-b.max);
// Green's theorem: integrate x*y'-y*x' on each cubic in power basis.
// Translate to a local origin to reduce cancellation; a closed contour's
// area is translation invariant. Do not sum absolute hole areas.
function cubicArea(c){
  const a=sub(c[1],c[0]),b=sub(c[2],c[1]),d=sub(c[3],c[2]);
  const k=[c[0],mul(a,3),mul(sub(b,a),3),add(sub(d,mul(b,2)),a)];
  let s=0;for(let i=0;i<4;i++)for(let j=1;j<4;j++)s+=j*cross(k[i],k[j])/(i+j);
  return s/2;
}
const areas=[];
for(const r of rows)for(const p of flat(r.expanded.roots)){
  if(!p.closed||!p.points.length||typeof p.area!=="number")continue;
  const origin=p.points[0].p,area=curves(p).reduce((n,c)=>n+cubicArea(c.map(x=>sub(x,origin))),0);
  areas.push({id:r.id,computed:area,reported:p.area,absoluteError:Math.abs(Math.abs(area)-Math.abs(p.area)),
    signedConventionError:Math.abs(area+p.area)});
}
const areaStats=errors=>{const {withinGrid,...s}=stats(errors);return s;};
const areaSummary={n:areas.length,unit:"pt^2",absolute:areaStats(areas.map(a=>a.absoluteError)),
  oppositeSign:areaStats(areas.map(a=>a.signedConventionError)),
  worst:areas.slice().sort((a,b)=>b.absoluteError-a.absoluteError).slice(0,10)};
const result={executions:all.length,uniqueFixtures:rows.length,pairSummary,pairRows,handleSummary,handles,
  roundingModels,rounding,areaSummary,areas};
if(process.argv.includes("--check")){
  const expected=JSON.parse(fs.readFileSync(url("numerical-studies.json"),"utf8"));
  // Runtime differences in hypot and polynomial evaluation may affect
  // the last bits. Counts, identities, classifications and structure
  // must match exactly; compare numerical measurements within tolerance.
  function check(a,b,path="result"){
    if(typeof a==="number"&&typeof b==="number"){
      if(Number.isInteger(a)&&Number.isInteger(b)){
        if(a!==b)throw Error("Integer mismatch at "+path);
      }else if(Math.abs(a-b)>1e-9+1e-12*Math.max(Math.abs(a),Math.abs(b))){
        throw Error("Numerical mismatch at "+path);
      }
    }else if(a!==null&&b!==null&&typeof a==="object"&&typeof b==="object"){
      if(JSON.stringify(Object.keys(a).sort())!==JSON.stringify(Object.keys(b).sort()))throw Error("Shape mismatch at "+path);
      for(const k of Object.keys(a))check(a[k],b[k],path+"."+k);
    }else if(a!==b)throw Error("Mismatch at "+path);
  }
  check(result,expected);
}else fs.writeFileSync(url("numerical-studies.json"),JSON.stringify(result,null,2)+"\n");
console.log(JSON.stringify({executions:result.executions,uniqueFixtures:result.uniqueFixtures,pairSummary,handleSummary,
  roundingModels:roundingModels.slice(0,5),areaSummary},null,2));