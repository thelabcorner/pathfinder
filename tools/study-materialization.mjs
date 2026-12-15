// Post-hoc sign-dependent hypothesis; no claim of Adobe source recovery.
import fs from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const url=name=>new URL("../research/data/"+name,import.meta.url);
const raw=fs.readFileSync(url("observations.jsonl"),"utf8");
const manifest=JSON.parse(fs.readFileSync(url("manifest.json"),"utf8"));
assert.equal(createHash("sha256").update(raw).digest("hex"),manifest.sha256);
const rows=raw.trim().split("\n").map(JSON.parse);
const flat=r=>r.flatMap(p=>p.type==="PathItem"?[p]:flat(p.children??[]));
const q=16384;
const models={
  nearest:x=>Math.round(x*q)/q,
  ceil:x=>Math.ceil(x*q)/q,
  sign:x=>(x<0?Math.ceil(x*q):Math.round(x*q))/q,
  sign_f32:x=>Math.fround((x<0?Math.ceil(x*q):Math.round(x*q))/q)
};
const families=["phase","ties","phase-holdout","magnitude","grid-discriminator"];
const results={};
for(const [name,f] of Object.entries(models)){
  const coordinates=[];
  for(const r of rows.filter(r=>r.spec.family==="rounding-order")){
    const b=flat(r.source.roots).find(p=>p.name==="operand-1"),o=flat(r.expanded.roots)[0];
    const predicted=[f(b.geometric[0]),f(b.geometric[2])],actual=[o.geometric[0],o.geometric[2]];
    coordinates.push({id:r.id,predicted,actual,match:actual.every((x,i)=>Math.abs(x-predicted[i])<1e-8)});
  }
  const topology=[];
  for(const r of rows.filter(r=>families.includes(r.spec.family))){
    const [a,b]=r.spec.operands;
    const right=Math.max(...a.paths[0].points.map(p=>p.p[0])),left=Math.min(...b.paths[0].points.map(p=>p.p[0]));
    const out=flat(r.expanded.roots);
    const predicted=r.spec.op==="union"?(f(right)>=f(left)?1:2):(f(right)>f(left)?1:2);
    topology.push({id:r.id,family:r.spec.family,predicted,observed:out.length,
      zeroArea:out.length===1&&out[0].area===0,match:predicted===out.length});
  }
  results[name]={coordinateCases:coordinates.length,coordinateMatches:coordinates.filter(r=>r.match).length,
    topology:Object.fromEntries(families.map(f=>{const a=topology.filter(r=>r.family===f);
      return [f,{n:a.length,matches:a.filter(r=>r.match).length,zeroArea:a.filter(r=>r.zeroArea).length}];})),
    coordinates,cases:topology};
}
const report={corpusSha256:manifest.sha256,modelStatus:"post-hoc; earlier holdout is now retrospective",
  explanation:"Negative ceil and nonnegative nearest; path-count prediction assumes empty intersection retains inputs. Zero-area results are separately counted.",results};
if(process.argv.includes("--check")){
  const expected=JSON.parse(fs.readFileSync(url("materialization-study.json"),"utf8"));
  assert.deepEqual(report,expected);
}else fs.writeFileSync(url("materialization-study.json"),JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(Object.fromEntries(Object.entries(results).map(([k,v])=>[k,{coordinateMatches:v.coordinateMatches,topology:v.topology}])),null,2));