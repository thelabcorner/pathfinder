// Compile with the owner's PHASOR and SIEVE source checkouts.
// Set PHASOR_DIR and SIEVE_DIR to alternate checkout paths if needed.
import {writeFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {depth,evaluate,intersections} from "../typescript/dist/index.js";
const root=name=>resolve(process.env[name.toUpperCase()+"_DIR"]??"../"+name);
const load=(name)=>import(pathToFileURL(resolve(root(name),"dist/index.js")).href);
const {compileSvgAnimation}=await load("Phasor");
const {compile,blueNoise}=await load("SIEVE");
const W=1200,H=344,c=[[0,0],[0,100],[100,100],[100,0]],n=2**depth(c);
const fmt=v=>Number(v.toFixed(4));
const screen=p=>[700+3.8*p[0],300-3.2*p[1]];
const samples=Array.from({length:n+1},(_,i)=>screen(evaluate(c,i/n)));
const poly=samples.map((p,i)=>(i?"L":"M")+p.map(fmt).join(" ")).join("");
const d="M700 300C700 -20 1080 -20 1080 300";
const state=(u)=>{
 const x=12+76*(.5-.5*Math.cos(2*Math.PI*u)),l=[[x,-10],[x,-10],[x,100],[x,100]];
 const h=intersections(c,l).contacts[0];
 return screen(h.point).map(fmt);
};
const frames=Array.from({length:97},(_,i)=>({offset:i/96,p:state(i/96)}));
const first=frames[0].p;
// SIEVE renders a quiet fixed dither field behind the diagram.
const texture=compile({width:W,height:H,source:(x,y)=>.20*Math.exp(-((x-890)**2/110000+(y-155)**2/36000))*(x>610?1:0),
 cell:{pitch:6,fill:.28},dither:{method:"custom",map:blueNoise(16,217)},palette:["transparent","#62666f"]});
const body=texture.svg.slice(texture.svg.indexOf(">")+1,texture.svg.lastIndexOf("</svg>"));
const base='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 344" role="img" aria-label="Pathfinder: cubic subdivision and chord intersection">'+
 '<rect width="1200" height="344" rx="16" fill="#101113"/>'+body+
 '<g fill="#e6e7e9" font-family="Arial, Helvetica, sans-serif">'+
 '<text x="58" y="72" font-size="13" letter-spacing="4" fill="#969ba3">GEOMETRY RESEARCH / 01</text>'+
 '<text x="52" y="187" font-size="99" font-weight="700" letter-spacing="-5">pathfinder</text>'+
 '<text x="59" y="232" font-size="20" fill="#a4a9b0">Cubic geometry, reconstructed.</text>'+
 '<text x="59" y="290" font-size="12" letter-spacing="2.4" fill="#818791">RUST / WASM / TYPESCRIPT / PYTHON</text></g>'+
 '<path d="M650 42V302" stroke="#33363c"/>'+
 '<path d="M700 300H1080" stroke="#4b5057" stroke-width="1"/>'+
 '<path d="'+d+'" fill="none" stroke="#777e89" stroke-width="1.2"/>'+
 '<path d="'+poly+'" fill="none" stroke="#8fd8c5" stroke-width="2"/>'+
 samples.filter((_,i)=>i%4===0).map(p=>'<circle cx="'+fmt(p[0])+'" cy="'+fmt(p[1])+'" r="1.6" fill="#b4e4d8"/>').join("")+
 '<line id="cut" x1="'+first[0]+'" x2="'+first[0]+'" y1="42" y2="300" stroke="#d4ab72" stroke-width="1.2" stroke-dasharray="4 6"/>'+
 '<circle id="contact" cx="'+first[0]+'" cy="'+first[1]+'" r="5" fill="#eac08a" stroke="#101113" stroke-width="2"/>'+
 '<text x="1080" y="325" text-anchor="end" font-family="monospace" font-size="11" fill="#848a94">2^'+depth(c)+' CHORDS</text></svg>';
const timing={duration:6400,iterations:Infinity};
const result=compileSvgAnimation({svg:base,tracks:[
 {target:{svgId:"cut"},keyframes:frames.map(({offset,p})=>({offset,x1:p[0],x2:p[0]})),timing},
 {target:{svgId:"contact"},keyframes:frames.map(({offset,p})=>({offset,cx:p[0],cy:p[1]})),timing}
],options:{profile:"svg-image",mode:"exact-only"}});
if(!result.svg.includes("<animate")||/<script\b/i.test(result.svg))throw Error("Invalid animation");
mkdirSync("assets",{recursive:true});
writeFileSync("assets/pathfinder.svg",result.svg);
const rev=name=>execFileSync("git",["-C",root(name),"rev-parse","HEAD"],{encoding:"utf8"}).trim();
writeFileSync("assets/hero-provenance.json",JSON.stringify({phasor:rev("Phasor"),sieve:rev("SIEVE"),frames:frames.length,
 geometry:"Sampled numerical chord contacts; linear interpolation between animation samples",phasorReport:result.report,sieveReport:texture.report},null,2)+"\n");
console.log("hero",Buffer.byteLength(result.svg),"bytes");