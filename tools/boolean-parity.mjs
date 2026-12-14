import {spawnSync} from "node:child_process";
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {createBooleanEngine,createCurveEngine} from "../typescript/dist/index.js";

const require=createRequire(import.meta.url);
const wasm=require("../wasm/pkg/pathfinder_research.js");
const execute=createBooleanEngine(wasm);
const py=spawnSync(process.env.PYTHON??"python",["tools/verify-boolean.py","--emit"],{
  encoding:"utf8",maxBuffer:32*1024*1024,timeout:180000
});
assert.equal(py.status,0,py.stderr+"\n"+py.stdout?.slice(0,6000));
const report=JSON.parse(py.stdout);
assert.equal(report.exact_cell_cases,179);
assert.equal(report.linearized_curve_cases,24);
assert.deepEqual(report.failures,[]);
for(const test of report.cases){
  assert.deepEqual(execute(test.request),test.result,test.id);
}
assert.throws(()=>execute({operation:"union",operands:[]}));
assert.throws(()=>execute({operation:"union",operands:[],grid_size:NaN}));
console.log(report.cases.length+" Boolean fixtures: native Rust/Python and TypeScript/WASM agree exactly");
console.log(report.exact_cell_cases+" independent exact-cell policy comparisons passed");
const cp=spawnSync(process.env.PYTHON??"python",["tools/verify-boolean.py","--emit","--curves"],{
  encoding:"utf8",maxBuffer:32*1024*1024,timeout:180000
});
assert.equal(cp.status,0,cp.stderr+"\n"+cp.stdout?.slice(0,6000));
const cr=JSON.parse(cp.stdout),curve=createCurveEngine(wasm);
assert.equal(cr.exact_cell_cases,179);
assert.equal(cr.curve_native_cases,24);
assert.deepEqual(cr.failures,[]);
function near(a,b,path){
  if(typeof a==="number"&&typeof b==="number"){
    assert.ok(Math.abs(a-b)<=1e-8+1e-10*Math.max(Math.abs(a),Math.abs(b)),path);
  }else if(a!==null&&b!==null&&typeof a==="object"&&typeof b==="object"){
    assert.deepEqual(Object.keys(a),Object.keys(b),path);
    for(const k of Object.keys(a))near(a[k],b[k],path+"."+k);
  }else assert.equal(a,b,path);
}
for(const t of cr.cases)near(curve(t.request),t.result,t.id);
assert.throws(()=>curve({operation:"union",operands:[],epsilon:1e-6}));
console.log(cr.cases.length+" curve-native fixtures: native/Python and TypeScript/WASM agree within floating tolerance");
console.log(cr.exact_cell_cases+" independent curve-native cell-oracle comparisons passed");