// Small independent executable checks for equations not used directly
// by the production kernel: forward differences, Euler and binary32 ULP.
import assert from "node:assert/strict";
import {evaluate} from "../typescript/dist/index.js";
const c=[[3,7],[13,53],[67,-12],[101,17]],h=1/64;
const a=c[0],b=a.map((v,i)=>3*(c[1][i]-v)),q=a.map((v,i)=>3*(v-2*c[1][i]+c[2][i])),d=a.map((v,i)=>-v+3*c[1][i]-3*c[2][i]+c[3][i]);
let p=[...a],f=b.map((v,i)=>v*h+q[i]*h*h+d[i]*h**3),g=q.map((v,i)=>2*v*h*h+6*d[i]*h**3),j=d.map(v=>6*v*h**3);
for(let k=0;k<=64;k++){
  const expected=evaluate(c,k*h);assert.ok(Math.hypot(p[0]-expected[0],p[1]-expected[1])<1e-10);
  for(let i=0;i<2;i++){p[i]+=f[i];f[i]+=g[i];g[i]+=j[i];}
}
// Two disjoint unit-square embedded cycles: exterior and two interiors.
// F is supplied independently from the fixture, not derived from Euler.
const edges=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4]];
const graph=Array.from({length:8},()=>[]);
for(const [a,b] of edges){graph[a].push(b);graph[b].push(a);}
const visited=new Set();let components=0;
for(let i=0;i<graph.length;i++){if(visited.has(i))continue;components++;const stack=[i];while(stack.length){const v=stack.pop();if(visited.has(v))continue;visited.add(v);stack.push(...graph[v]);}}
assert.equal(graph.length-edges.length+3,1+components);
const f32=new Float32Array(1),bits=new Uint32Array(f32.buffer);
for(let e=-100;e<=100;e++){f32[0]=2**e;const x=f32[0];bits[0]++;assert.equal(f32[0]-x,2**(e-23));}
console.log("Forward-difference, planar Euler fixture, and binary32 ULP checks passed");
