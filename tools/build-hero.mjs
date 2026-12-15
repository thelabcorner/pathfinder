// Rebuild the README image with the actual curve engine, PHASOR and SIEVE.
// No browser runtime, fonts, external resources or raster assets are embedded.
import {writeFileSync,readFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
const root=name=>resolve(process.env[name.toUpperCase()+"_DIR"]??"../"+name);
const load=name=>import(pathToFileURL(resolve(root(name),"dist/index.js")).href);
const {compileSvgAnimation}=await load("Phasor");
const {compile,blueNoise}=await load("SIEVE");
const W=1200,H=400,ink="#252621",paper="#f1f0e9",muted="#777970";
const fmt=x=>String(Number(x.toFixed(4)));
const xy=p=>p.map(fmt).join(" ");
const path=segments=>"M"+xy(segments[0][0])+segments.map(c=>"C"+c.slice(1).map(xy).join(" ")).join("")+"Z";
const k=.5522847498307936;
function ellipse(cx,cy,rx,ry,angle){
  const a=angle*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
  const map=([x,y])=>[cx+rx*x*cos-ry*y*sin,cy+rx*x*sin+ry*y*cos].map(v=>Number(v.toFixed(9)));
  return [
    [[1,0],[1,k],[k,1],[0,1]],
    [[0,1],[-k,1],[-1,k],[-1,0]],
    [[-1,0],[-1,-k],[-k,-1],[0,-1]],
    [[0,-1],[k,-1],[1,-k],[1,0]]
  ].map(c=>c.map(map));
}
const a=ellipse(780,193,164,112,-32),b=ellipse(942,193,164,112,32);
const operands=[a,b].map(segments=>({contours:[{kind:"cubic",segments}],fill:[37,38,33]}));
const binary=resolve(process.env.PATHFINDER_BIN??("target/release/pathfinder"+(process.platform==="win32"?".exe":"")));
const states=[
  {op:"intersection",label:"INTERSECT",number:"01",start:14},
  {op:"union",label:"UNITE",number:"02",start:2},
  {op:"difference",label:"MINUS FRONT",number:"03",start:6},
  {op:"xor",label:"EXCLUDE",number:"04",start:10}
].map(s=>{
  const result=JSON.parse(execFileSync(binary,["--curves"],{input:JSON.stringify({operation:s.op,operands,epsilon:1e-6}),encoding:"utf8"}));
  if(!result.regions.length||result.edges.length)throw Error("Unexpected empty Boolean diagram: "+s.op);
  return {...s,d:result.regions.flatMap(r=>r.contours).map(path).join(""),area:result.regions.reduce((n,r)=>n+r.area,0)};
});
const [intersect,unite,minus,xor]=states;
if(Math.abs(unite.area-intersect.area-xor.area)>1e-3)throw Error("Invalid Boolean area identity");
if(Math.abs(2*minus.area+intersect.area-unite.area)>1e-3)throw Error("Invalid symmetric operand area identity");
// One reusable, deterministic blue-noise halftone. The field is a gentle
// directional tone, clipped by actual Boolean contours; no fake geometry.
const texture=compile({
  width:570,height:310,
  source:(x,y)=>Math.max(.12,Math.min(.90,.88-.62*x/570+.10*Math.cos((y-140)/110))),
  cell:{pitch:4.5,fill:1,shape:"square"},
  dither:{method:"custom",map:blueNoise(16,217)},
  palette:["transparent",ink],
  maxBytes:100000
});
const tex=texture.svg.slice(texture.svg.indexOf(">")+1,texture.svg.lastIndexOf("</svg>"));
const mono='font-family="Consolas, Liberation Mono, Courier New, monospace"';
const sans='font-family="Arial, Helvetica, sans-serif"';
const X=605,span=515,T=16;
const tracks=[];
const timing={duration:T*1000,iterations:Infinity};
const track=(id,property,stops)=>tracks.push({target:{svgId:id},keyframes:stops.map(([t,v])=>({offset:t/T,[property]:v})),timing});
const defs='<g id="halftone" transform="translate(585 38)">'+tex+'</g>'+
  states.map(s=>'<path id="result-'+s.number+'" d="'+s.d+'"/><clipPath id="shape-'+s.number+'"><use href="#result-'+s.number+'" clip-rule="nonzero"/></clipPath><clipPath id="reveal-'+s.number+'"><rect id="sweep-'+s.number+'" x="'+X+'" y="26" width="'+(s.number==="01"?span:0)+'" height="328"/></clipPath>').join("");
function stage(s){
  const first=s.number==="01",t=s.start,end=t+4;
  const fade=first?[[0,1],[1.68,1],[2,0],[t,0],[t+.15,1],[T,1]]:
    [[0,0],[t,0],[t+.15,1],[end-.32,1],[end,0],[T,0]];
  const sweep=first?[[0,span],[2,span],[t,0],[t+1.25,span],[T,span]]:
    [[0,0],[t,0],[t+1.25,span],[end,span],[T,0]];
  track("state-"+s.number,"opacity",fade);
  track("sweep-"+s.number,"width",sweep);
  return '<g id="state-'+s.number+'" opacity="'+(first?1:0)+'">'+
    '<g clip-path="url(#reveal-'+s.number+')"><use href="#result-'+s.number+'" fill="#dddcd3"/>'+
    '<g clip-path="url(#shape-'+s.number+')"><use href="#halftone"/></g>'+
    '<use href="#result-'+s.number+'" fill="none" stroke="'+ink+'" stroke-width="1.7" stroke-linejoin="round"/></g>'+
    '<text x="1120" y="357" text-anchor="end" '+mono+' font-size="12" letter-spacing="1.2" fill="'+ink+'">'+s.number+' / '+s.label+'</text></g>';
}
const stages=states.map(stage).join("");
// A single scan cursor follows the reveal, then disappears on the hold.
const scanO=[[0,0],[2,0],[2.12,.8],[3.15,.8],[3.25,0],[6,0],[6.12,.8],[7.15,.8],[7.25,0],[10,0],[10.12,.8],[11.15,.8],[11.25,0],[14,0],[14.12,.8],[15.15,.8],[15.25,0],[16,0]];
// Reset only while invisible: keep scan position and reveal width synchronized.
const scanStops=[[0,X+span],[1.99,X+span],[2,X],[3.25,X+span],[5.99,X+span],[6,X],[7.25,X+span],[9.99,X+span],[10,X],[11.25,X+span],[13.99,X+span],[14,X],[15.25,X+span],[16,X+span]];
track("scanner","x1",scanStops);track("scanner","x2",scanStops);track("scanner","opacity",scanO);
const base='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-labelledby="title description">'+
  '<title id="title">Pathfinder</title><desc id="description">Two overlapping cubic ellipses. A sampling sweep reveals intersection, union, difference and exclusive or computed by the curve-native Boolean engine.</desc>'+
  '<defs>'+defs+'</defs><rect width="1200" height="400" fill="'+paper+'"/>'+
  '<path d="M40 40H1160M40 368H1160M552 40V368" stroke="#b5b5aa" stroke-width=".8"/>'+
  '<g '+mono+' fill="'+muted+'" font-size="11" letter-spacing="1.5"><text x="48" y="64">THE LAB CORNER / GEOMETRY</text><text x="48" y="350">RUST / WASM / TS / PY</text><text x="1120" y="64" text-anchor="end">BOOLEAN STUDY / 001</text></g>'+
  '<g '+sans+' fill="'+ink+'"><text x="44" y="216" font-size="86" font-weight="700" letter-spacing="-5.5">pathfinder</text><text x="49" y="249" font-size="17" letter-spacing=".05" fill="#595b53">Curve geometry. Boolean topology.</text></g>'+
  '<g fill="none" stroke="#aaa99e" stroke-width=".65"><path d="M605 193H1120M861 80V310" stroke-dasharray="2 7"/><path d="M605 78h9m-9 0v9m515-9h-9m9 0v9M605 309h9m-9 0v-9m515 9h-9m9 0v-9"/></g>'+
  '<g id="motion">'+stages+'<line id="scanner" x1="'+(X+span)+'" x2="'+(X+span)+'" y1="62" y2="325" opacity="0" stroke="#a1543e" stroke-width="1.1" stroke-dasharray="3 4"/></g>'+
  '<g id="still" display="none"><use href="#result-01" fill="#dddcd3"/><g clip-path="url(#shape-01)"><use href="#halftone"/></g><use href="#result-01" fill="none" stroke="'+ink+'" stroke-width="1.7" stroke-linejoin="round"/><text x="1120" y="357" text-anchor="end" '+mono+' font-size="12" letter-spacing="1.2" fill="'+ink+'">01 / INTERSECT</text></g>'+
  '<g fill="none" stroke="#686b61" stroke-width="1.1" stroke-dasharray="3 5"><path d="'+path(a)+'"/><path d="'+path(b)+'"/></g>'+
  '<g '+mono+' fill="'+muted+'" font-size="10"><text x="620" y="327">A</text><text x="1102" y="327" text-anchor="end">B</text></g></svg>';
const result=compileSvgAnimation({svg:base,tracks,options:{profile:"svg-image",mode:"exact-only",maxBytes:50000}});
// PHASOR intentionally refuses CSS. Add only a fixed presentation rule
// after compilation; it does not alter any timeline or geometry.
const svg=result.svg.replace("</svg>",'<style>@media (prefers-reduced-motion: reduce){#motion{display:none}#still{display:inline}}</style></svg>');
if(!svg.includes("<animate")||/<(?:script|image|foreignObject)\b/i.test(svg)||Buffer.byteLength(svg)>50000)throw Error("Invalid animation");
const rev=name=>execFileSync("git",["-C",root(name),"rev-parse","HEAD"],{encoding:"utf8"}).trim();
const provenance=JSON.stringify({
  phasor:rev("Phasor"),sieve:rev("SIEVE"),durationMs:T*1000,
  geometry:"Four actual curve-native Boolean outputs; animated reveal only, not morph interpolation.",
  operations:states.map(({op,area})=>({op,area})),operands,
  viewBox:[0,0,W,H],dither:{method:"blue-noise",size:16,seed:217,pitch:4.5,fill:1},
  timeline:{initialHold:1.68,revealSeconds:1.25,stageSeconds:4,loopSeconds:T},
  svgSha256:createHash("sha256").update(svg).digest("hex"),
  reducedMotion:"Static intersection",phasorReport:result.report,sieveReport:texture.report
},null,2)+"\n";
if(process.argv.includes("--check")){
  if(readFileSync("assets/pathfinder.svg","utf8")!==svg||readFileSync("assets/hero-provenance.json","utf8").replace(/\r\n/g,"\n")!==provenance)
    throw Error("Hero build differs from checked-in assets");
}else{
  mkdirSync("assets",{recursive:true});
  writeFileSync("assets/pathfinder.svg",svg);
  writeFileSync("assets/hero-provenance.json",provenance);
}
console.log("hero",Buffer.byteLength(svg),"bytes",result.report.effects.length,"native scalar tracks");