import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createRequire} from "node:module";
import {createGeometryEngine} from "../typescript/dist/index.js";
const wasm=createRequire(import.meta.url)("../wasm/pkg/pathfinder_research.js");
const geometry=createGeometryEngine(wasm);
const p=spawnSync(process.env.PYTHON??"python",["tools/geometry-parity.py"],{encoding:"utf8",maxBuffer:16*1024*1024,timeout:120000});
assert.equal(p.status,0,p.stderr);
const tests=JSON.parse(p.stdout);
function near(a,b,key){
  if(typeof a==="number"&&typeof b==="number"){
    assert.ok(Math.abs(a-b)<=1e-8+1e-10*Math.max(Math.abs(a),Math.abs(b)),key);
  }else if(a!==null&&b!==null&&typeof a==="object"&&typeof b==="object"){
    assert.deepEqual(Object.keys(a),Object.keys(b),key);
    for(const k of Object.keys(a))near(a[k],b[k],key+"."+k);
  }else assert.equal(a,b,key);
}
for(const [i,t] of tests.entries()){
  const actual=geometry[t.action](t.request);
  if(t.action==="expandStroke")near(actual,t.result,String(i));
  else assert.deepEqual(actual,t.result,String(i));
}
assert.throws(()=>geometry.isolate({a:[],b:[],depth:25}));
assert.throws(()=>geometry.algebraicProject({a:[],b:[],depth:NaN}));
console.log(tests.length+" geometry action fixtures passed native/Python versus WASM/TypeScript");