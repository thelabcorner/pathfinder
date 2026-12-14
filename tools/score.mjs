import fs from "node:fs";
import {createHash} from "node:crypto";
import {intersections,reconstruct,evaluate,Q} from "../typescript/dist/index.js";
const raw=fs.readFileSync(new URL("../research/data/observations.jsonl",import.meta.url),"utf8");
const manifest=JSON.parse(fs.readFileSync(new URL("../research/data/manifest.json",import.meta.url),"utf8"));
if(createHash("sha256").update(raw).digest("hex")!==manifest.sha256)throw Error("Corpus checksum mismatch");
const rows=raw.trim().split("\n").map(JSON.parse);
const flat=r=>r.flatMap(p=>p.type==="PathItem"?[p]:flat(p.children??[]));
const families=new Set(["shape-generalization","curve-rotation","curve-affine","dense-arch","precision-transition","lattice-precision"]);
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const observations=[],excluded=[];
for(const row of rows.filter(r=>families.has(r.spec.family))){
 const src=flat(row.source.roots),a=src.find(p=>p.name==="operand-0"),b=src.find(p=>p.name==="operand-1");
 const c=[a.points[0].p,a.points[0].out,a.points[1].in,a.points[1].p],l0=b.points[0].p,l1=b.points[3].p;
 const l=[l0,l0,l1,l1],r=intersections(c,l);
 if(r.ambiguous||r.contacts.length!==1){excluded.push({id:row.id,reason:"nonunique contact"});continue;}
 const h=r.contacts[0],out=flat(row.expanded.roots),points=out.flatMap(p=>p.points);
 // Match measurements against the independent analytic-curve contact,
 // rather than the prediction being scored.
 const dx=l1[0]-l0[0],dy=l1[1]-l0[1],len=Math.hypot(dx,dy);
 const sd=p=>(dx*(p[1]-l0[1])-dy*(p[0]-l0[0]))/len;
 let lo=0,hi=1;const sign=Math.sign(sd(c[0]));
 for(let i=0;i<56;i++){const t=(lo+hi)/2;if(Math.sign(sd(evaluate(c,t)))===sign)lo=t;else hi=t;}
 const exact=evaluate(c,(lo+hi)/2);
 const candidate=points.sort((a,b)=>dist(a.p,exact)-dist(b.p,exact))[0];
 const baseline=intersections([c[0],c[0],c[3],c[3]],l).contacts[0];
 if(!candidate||dist(candidate.p,exact)>.5||Math.abs(sd(candidate.p))>.01||baseline&&dist(exact,baseline.point)<.2){excluded.push({id:row.id,reason:"contact not isolated"});continue;}
 const err=dist(h.point,candidate.p);
 const s=reconstruct(c,h.a,1,h.point,c[3]);
 observations.push({id:row.id,family:row.spec.family,depth:r.depth_a,error:err,predicted:h.point,measured:candidate.p,
   t:h.a,reconstructed:s});
}
const summarize=data=>({n:data.length,rmse:data.length?Math.sqrt(data.reduce((s,r)=>s+r.error**2,0)/data.length):null,
  max:data.length?Math.max(...data.map(r=>r.error)):null,withinGrid:data.filter(r=>r.error<=Q*Math.SQRT2).length});
const report={corpus:manifest.executions,model:"uniform-second-linf/quantized-precision",all:summarize(observations),
 byFamily:Object.fromEntries([...families].map(f=>[f,summarize(observations.filter(r=>r.family===f))])),excluded,observations};
const reportPath=new URL("../research/data/model-score.json",import.meta.url);
if(process.argv.includes("--check")){
 const expected=JSON.parse(fs.readFileSync(reportPath,"utf8"));
 if(expected.corpus!==report.corpus||expected.all.n!==report.all.n||
    expected.all.withinGrid!==report.all.withinGrid||Math.abs(expected.all.rmse-report.all.rmse)>1e-10||
    expected.observations.length!==report.observations.length||
    expected.observations.some((r,i)=>r.id!==report.observations[i].id||r.depth!==report.observations[i].depth||
      dist(r.predicted,report.observations[i].predicted)>1e-9)||
    JSON.stringify(expected.excluded)!==JSON.stringify(report.excluded))throw Error("Model score drift");
}else fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify({...report,observations:undefined},null,2));