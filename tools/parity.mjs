import assert from "node:assert/strict";
import fs from "node:fs";
import {spawnSync} from "node:child_process";
import {createRequire} from "node:module";
import {analyze} from "../typescript/dist/index.js";
const require=createRequire(import.meta.url),wasm=require("../wasm/pkg/pathfinder_research.js");
const rows=fs.readFileSync("research/data/observations.jsonl","utf8").trim().split("\n").map(JSON.parse);
const flat=r=>r.flatMap(p=>p.type==="PathItem"?[p]:flat(p.children??[]));
const fixtures=rows.filter(r=>["shape-generalization","curve-rotation","curve-affine","dense-arch","precision-transition","lattice-precision"].includes(r.spec.family)).map(r=>{
 const paths=flat(r.source.roots),a=paths.find(p=>p.name==="operand-0"),b=paths.find(p=>p.name==="operand-1"),p=b.points[0].p,q=b.points[3].p;
 return {a:[a.points[0].p,a.points[0].out,a.points[1].in,a.points[1].p],b:[p,p,q,q]};
});
fixtures.push({a:[[0,0],[0,0],[10,0],[10,0]],b:[[5,0],[5,0],[15,0],[15,0]]},
 {a:[[0,0],[0,100],[100,100],[100,0]],b:[[0,50],[0,50],[100,50],[100,50]]},
 {a:[[0,0],[0,0],[10,0],[10,0]],b:[[20,0],[20,0],[30,0],[30,0]]});
const py=spawnSync(process.env.PYTHON??"python",["-c","import sys,json;sys.path.insert(0,'python/src');from pathfinder_research import analyze; print(json.dumps([analyze(x) for x in json.load(sys.stdin)]))"],{input:JSON.stringify(fixtures),encoding:"utf8",maxBuffer:16e6});
assert.equal(py.status,0,py.stderr);
const pyr=JSON.parse(py.stdout),bin=process.platform==="win32"?"target/release/pathfinder.exe":"target/release/pathfinder";
function compare(a,b,p="root"){
 if(typeof a==="number"){assert.ok(Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a)),p+": "+a+" vs "+b);return;}
 if(a&&typeof a==="object"){assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),p);for(const k of Object.keys(a))compare(a[k],b[k],p+"."+k);return;}
 assert.equal(a,b,p);
}
for(const [i,f] of fixtures.entries()){
 const ts=analyze(f),w=JSON.parse(wasm.analyze_wasm(JSON.stringify(f)));
 compare(ts,w);compare(ts,pyr[i]);
 const r=spawnSync(bin,[],{input:JSON.stringify(f),encoding:"utf8"});
 assert.equal(r.status,0,r.stderr);compare(ts,JSON.parse(r.stdout));
}
console.log(fixtures.length+" fixtures: native Rust / WASM / TypeScript / Python agree");