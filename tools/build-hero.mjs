// Offline 3D geometry -> depth-tested samples -> SIEVE native SVG timeline.
// No runtime 3D engine, raster image, flat clip animation or external assets.
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {loadMesh,createRenderer,CUT_N,CUT_D,CROP} from "./liberty-fracture.mjs";
const sieve=resolve(process.env.SIEVE_DIR??"../SIEVE");
const {compile,blueNoise}=await import(pathToFileURL(resolve(sieve,"dist/index.js")).href);
const mesh=loadMesh(resolve(process.env.LIBERTY_GLB??resolve(sieve,".cache/liberty.glb")));
const W=232,H=194,T=16000,FPS=16;
const ink="#252621",paper="#f1f0e9";
const renderer=createRenderer(mesh,W,H);
const reports=new Map();
const sample=(x,y,t)=>{
  const a=renderer.render(t);if(!reports.has(t))reports.set(t,renderer.report());
  return a[Math.floor(y)*W+Math.floor(x)]??0;
};
const result=compile({width:W,height:H,source:sample,cell:{pitch:1,fill:.9,shape:"square"},
  dither:{method:"custom",map:blueNoise(32,217)},palette:["transparent",ink],
  motion:{duration:T,fps:FPS},requireLoopClosure:true,maxSamples:14000000,maxBytes:8000000,
  objective:"playback",strategy:"hybrid"});
const inner=s=>s.replace(/^<svg\b[^>]*>/,"").replace(/<\/svg>\s*$/,"");
const source="Statue of Liberty 3D Scan, metron3d, CC BY 4.0, https://doi.org/10.5281/zenodo.10355435";
const header='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" role="img" aria-labelledby="title description"><title id="title">Pathfinder</title><desc id="description">A rotating three-dimensional Statue of Liberty is divided by an oblique plane. The exposed sections rotate apart; the lower fragment dissolves into spatially dispersed grains and reforms. '+source+'.</desc><rect width="1200" height="400" fill="'+paper+'"/><g font-family="Arial, Helvetica, sans-serif" fill="'+ink+'"><text x="44" y="216" font-size="86" font-weight="700" letter-spacing="-5.5">pathfinder</text><text x="49" y="249" font-size="17" letter-spacing=".05" fill="#595b53">Curve geometry. Boolean topology.</text></g>';
const artwork='translate(654 6) scale(2)';
const still=inner(result.frame(0));
// The animation and still share the same projection and dither sampling.
// Separate picture source remains necessary in some SVG image contexts.
const svg=header+'<g id="motion" transform="'+artwork+'">'+inner(result.svg)+'</g><g id="still" display="none" transform="'+artwork+'">'+still+'</g><style>@media (prefers-reduced-motion: reduce){#motion{display:none}#still{display:inline}}</style></svg>';
const staticSvg=header+'<g transform="'+artwork+'">'+still+'</g></svg>';
const sha=x=>createHash("sha256").update(x).digest("hex");
if(!svg.includes("<animate")||/<(?:script|image|foreignObject)\b/i.test(svg)||Buffer.byteLength(svg)>8000000)throw Error("Invalid native SVG encoding");
const frames=[...reports.values()];
if(!frames.some(r=>r.capPixels>100)||!frames.some(r=>r.particles>2000)||!frames.some(r=>r.dissolve>.99))throw Error("Missing 3D motion phase");
const seamA=Buffer.from(renderer.render(0).buffer.slice(0)),seamB=Buffer.from(renderer.render(1).buffer.slice(0));
if(!seamA.equals(seamB))throw Error("3D sample loop does not close");
const provenance={source,mesh:mesh.stats,geometry:{method:"World-space triangle clipping against complementary half-spaces, projected planar section fill, rigid transforms and depth-tested surface grains",plane:{normal:CUT_N,offset:CUT_D},cropY:CROP,rotationDegrees:-360,lowerIndependentYawDegrees:.52*180/Math.PI,projection:"orthographic",maxVisibleCapPixels:Math.max(...frames.map(r=>r.capPixels)),oddScanlineRows:frames.reduce((n,r)=>n+r.oddRows,0),maxParticles:Math.max(...frames.map(r=>r.particles)),exactSampleSeam:true},
  timeline:{durationMs:T,fps:FPS,splitSeconds:[1.45,3.1],dissolveSeconds:[4.1,7.7],reformSeconds:[8.7,11.45],rejoinSeconds:[12.1,14.2]},
  sieve:execFileSync("git",["-C",sieve,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),sieveReport:result.report,
  viewBox:[0,0,1200,400],svgSha256:sha(svg),stillSha256:sha(staticSvg),
  sampledDiagnostics:frames.filter((_,i)=>i%16===0)};
const json=JSON.stringify(provenance,null,2)+"\n";
if(process.argv.includes("--check")){
  if(readFileSync("assets/pathfinder.svg","utf8")!==svg||readFileSync("assets/pathfinder-still.svg","utf8")!==staticSvg||readFileSync("assets/hero-provenance.json","utf8").replace(/\r\n/g,"\n")!==json)throw Error("Hero build differs");
}else{
  writeFileSync("assets/pathfinder.svg",svg);writeFileSync("assets/pathfinder-still.svg",staticSvg);writeFileSync("assets/hero-provenance.json",json);
}
console.log(JSON.stringify({bytes:Buffer.byteLength(svg),...provenance.geometry,frames:result.report.intervals,tracks:result.report.tracks}));
