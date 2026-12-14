import test from "node:test";
import assert from "node:assert/strict";
import {threshold,depth,intersections,reconstruct,split} from "../dist/index.js";
const arch=[[0,0],[0,100],[100,100],[100,0]],line=x=>[[x,-5],[x,-5],[x,80],[x,80]];
test("quantized default precision",()=>assert.equal(threshold(),.037841796875));
test("uniform dyadic depth",()=>assert.equal(depth(arch),6));
test("contact and tangent translation",()=>{
 const h=intersections(arch,line(25)).contacts[0];assert.ok(Math.abs(h.point[1]-65.944363317757)<1e-8);
 const old=split(arch,h.a)[1],s=reconstruct(arch,h.a,1,h.point,arch[3]);
 for(let j=0;j<2;j++)assert.ok(Math.abs((old[1][j]-old[0][j])-(s[1][j]-s[0][j]))<1e-10);
});
test("coincident segments marked ambiguous",()=>assert.equal(intersections(line(25),line(25)).ambiguous,true));
test("invalid precision rejected",()=>assert.throws(()=>threshold(0)));