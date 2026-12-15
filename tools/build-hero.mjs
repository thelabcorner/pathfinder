// A physical diagonal Boolean fracture of the original SIEVE Liberty study.
// Source samples are checked in; no mesh download or external SVG at runtime.
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {inflateSync} from "node:zlib";
const root=name=>resolve(process.env[name.toUpperCase()+"_DIR"]??"../"+name);
const load=name=>import(pathToFileURL(resolve(root(name),"dist/index.js")).href);
const {compileSvgAnimation}=await load("Phasor");
const {compile,blueNoise}=await load("SIEVE");
const source=JSON.parse(readFileSync("assets/liberty-field.json","utf8"));
const field=inflateSync(Buffer.from(source.data,"base64"));
const N=source.width,M=176;
if(field.length!==source.width*source.height)throw Error("Invalid Liberty field");
const W=1200,H=400,T=16,CUT=206;
const paper="#f1f0e9",ink="#252621",grey="#818479",accent="#a1543e";
const fmt=x=>String(Number(x.toFixed(4))),xy=p=>p.map(fmt).join(" ");
const sha=x=>createHash("sha256").update(x).digest("hex");
const covered=(x,y)=>x>=0&&x<N&&y>=0&&y<M&&field[y*N+x]>0;
// Convert scanline runs into closed polygon contours; Pathfinder resolves
// their shared edges and computes both half-plane intersections.
const runs=[];
for(let y=0;y<M;y++)for(let x=0;x<N;){
  if(!covered(x,y)){x++;continue;}
  const left=x;while(covered(x,y))x++;
  runs.push({kind:"polygon",points:[[left,y],[x,y],[x,y+1],[left,y+1]]});
}
const binary=resolve(process.env.PATHFINDER_BIN??("target/release/pathfinder"+(process.platform==="win32"?".exe":"")));
const subject={contours:runs,fill:[37,38,33]};
const cutA=[[-250,-250],[CUT+250,-250],[-250,CUT+250]];
const cutB=[[CUT+250,-250],[500,-250],[500,500],[-250,500],[-250,CUT+250]];
function intersection(points){
  const req={operation:"intersection",grid_size:1,operands:[subject,{contours:[{kind:"polygon",points}],fill:[37,38,33]}]};
  const r=JSON.parse(execFileSync(binary,["--boolean"],{input:JSON.stringify(req),encoding:"utf8",maxBuffer:8*1024*1024}));
  return {d:r.regions.flatMap(r=>r.contours).map(p=>"M"+p.map(xy).join("L")+"Z").join(""),area2:r.regions.reduce((a,r)=>a+BigInt(r.area2_grid),0n)};
}
const a=intersection(cutA),b=intersection(cutB);
const occupied=field.subarray(0,N*M).reduce((n,v)=>n+Number(v>0),0);
if(a.area2+b.area2!==2n*BigInt(occupied)||!a.d||!b.d)throw Error("Fracture fails area conservation");
// Shading follows the actual mesh lighting, with stepped iso-tonal bands
// and a fine blue-noise screen. Sparse diagonal terraces cut across
// the shading like arrangement cells, rather than unrelated UI decoration.
const sample=(x,y)=>field[Math.floor(y)*N+Math.floor(x)]||0;
const tone=(x,y)=>{
  const v=sample(x,y);if(!v)return 0;
  const light=(v-1)/254;
  const band=Math.floor((x-y+400)/18)%4;
  return Math.max(.05,Math.min(.97,.90-.73*light+(band===0?.09:band===2?-.07:0)));
};
const tex=compile({width:N,height:M,source:tone,cell:{pitch:1,fill:.86,shape:"square"},
  dither:{method:"custom",map:blueNoise(32,217)},palette:["transparent",ink],maxBytes:300000});
const states=tex.states[0];
const dots=(x,y,p=.86)=>"M"+fmt(x+(1-p)/2)+" "+fmt(y+(1-p)/2)+"h"+p+"v"+p+"h-"+p+"z";
const cohorts=Array.from({length:16},()=>[]);
const noise=blueNoise(32,721).ranks;
const rank=(x,y)=>noise[(y%32)*32+x%32];
const rankValues=Array.from(noise).filter(Number.isFinite);
if(rankValues.length!==1024)throw Error("Unexpected blue-noise table");
const lo=Math.min(...rankValues),hi=Math.max(...rankValues);
const random=(x,y)=>(rank(x,y)-lo)/(hi-lo||1);
let topDots="",bottomDots="";
for(let y=0;y<M;y++)for(let x=0;x<N;x++)if(states[y*N+x]&&covered(x,y)){
  const d=dots(x,y);
  if(x+y+1<CUT)topDots+=d;else bottomDots+=d;
  // Dither particles originate at their original printed cells.
  // Distance from the seam + blue-noise rank orders breakup into
  // contiguous fronts with stippled transitions, not random confetti.
  if(x+y+1>=CUT){
    const p=Math.min(15,Math.max(0,Math.floor(16*(.62*Math.min(1,(x+y+1-CUT)/100)+.38*random(x,y)))));
    cohorts[p].push(d);
  }
}
const tracks=[];
const timing={duration:T*1000,iterations:Infinity};
const track=(id,property,stops)=>tracks.push({target:{svgId:id},keyframes:stops.map(([t,v])=>({offset:t/T,[property]:v})),timing});
const movement=[[0,0],[2.15,0],[3.65,1],[11.8,1],[13.8,0],[T,0]];
const moving=(id,dx,dy)=>{
  track(id,"x",movement.map(([t,v])=>[t,v*dx]));
  track(id,"y",movement.map(([t,v])=>[t,v*dy]));
};
moving("upper",-13,-6);moving("lower",13,6);moving("lower-dots",13,6);
track("lower-surface","opacity",[[0,1],[4.1,1],[5.2,.7],[6.9,0],[10.1,0],[11.65,1],[T,1]]);
track("lower-detail","opacity",[[0,1],[4.1,1],[4.65,0],[11.2,0],[11.65,1],[T,1]]);
track("cut","opacity",[[0,0],[1.55,0],[1.85,.9],[2.3,.9],[3.3,0],[12.5,0],[13.15,.65],[13.9,0],[T,0]]);
track("cut","x2",[[0,36],[1.55,36],[2.35,179],[13.3,179],[13.9,36],[T,36]]);
track("cut","y2",[[0,CUT-36],[1.55,CUT-36],[2.35,CUT-179],[13.3,CUT-179],[13.9,CUT-36],[T,CUT-36]]);
// Root-timeline use elements avoid nested SVG time containers and reuse
// the exact same vector geometry for moving and static compositions.
const art=[];
function viewport(id,contents,attrs="",x=0,y=0){
  art.push('<g id="'+id+'-art">'+contents+'</g>');
  return '<use id="'+id+'" href="#'+id+'-art" x="'+x+'" y="'+y+'" '+attrs+'/>';
}
function surface(which,d){
  return '<use href="#'+which+'-shape" fill="#d4d5c8"/><g clip-path="url(#'+which+'-clip)"><path fill="#a4a89a" d="M-10 49L210 129V151L-10 71ZM-10 98L210 178V191L-10 111Z"/><path fill="#e7e6da" d="M-10 12L210 92V101L-10 21ZM-10 151L210 231V244L-10 164Z"/><path fill="none" stroke="#62675c" stroke-width=".24" d="M-10 49L210 129M-10 98L210 178M-10 151L210 231"/></g><use href="#'+which+'-shape" fill="none" stroke="'+grey+'" stroke-width=".27" stroke-linejoin="round"/>';
}
const dotsPath=(d,which)=>'<path d="'+d+'" fill="'+ink+'" clip-path="url(#'+which+'-clip)"/>';
const upper=viewport("upper",surface("a")+dotsPath(topDots,"a"));
const lower='<g id="lower-surface" opacity="1">'+viewport("lower",surface("b"))+'</g><g id="lower-detail" opacity="1">'+viewport("lower-dots",dotsPath(bottomDots,"b"))+'</g>';
// Dissolve only the lower half. Cohort geometry is not duplicated across
// frames. Each band starts in-place, slides into the exact separated
// position and then moves along the cut normal with a small tangent drift.
const particles=cohorts.map((paths,i)=>{
  if(!paths.length)return "";
  const id="grain-"+i,start=4.65+i*.14,end=start+2.0,ret=9.1+(15-i)*.065;
  const drift=24+i*3.1,dy=8+i*.85;
  track(id,"x",[[0,13],[start,13],[end,13+drift],[ret,13+drift],[ret+1.05,13],[T,13]]);
  track(id,"y",[[0,6],[start,6],[end,6+dy],[ret,6+dy],[ret+1.05,6],[T,6]]);
  track(id,"opacity",[[0,0],[4.1,0],[4.65,1],[start,1],[end,0],[ret,0],[ret+1.05,1],[11.2,1],[11.65,0],[T,0]].filter((p,j,v)=>j===0||p[0]>v[j-1][0]));
  return viewport(id,'<path fill="'+ink+'" d="'+paths.join("")+'"/>','opacity="0"',13,6);
}).join("");
const defs='<path id="a-shape" d="'+a.d+'"/><path id="b-shape" d="'+b.d+'"/><clipPath id="a-clip"><use href="#a-shape"/></clipPath><clipPath id="b-clip"><use href="#b-shape"/></clipPath>'+art.join("");
const artTransform='translate(623 17) scale(2.03)';
const base='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-labelledby="title description">'+
  '<title id="title">Pathfinder</title><desc id="description">The Statue of Liberty is split along a diagonal Boolean cut; the lower region separates and disintegrates into a blue-noise print field before reassembling. '+source.source+'.</desc>'+
  '<defs>'+defs+'</defs><rect width="'+W+'" height="'+H+'" fill="'+paper+'"/>'+
  '<g font-family="Arial, Helvetica, sans-serif" fill="'+ink+'"><text x="44" y="216" font-size="86" font-weight="700" letter-spacing="-5.5">pathfinder</text><text x="49" y="249" font-size="17" letter-spacing=".05" fill="#595b53">Curve geometry. Boolean topology.</text></g>'+
  '<g id="motion" transform="'+artTransform+'">'+upper+lower+particles+
  '<line id="cut" x1="36" y1="'+(CUT-36)+'" x2="36" y2="'+(CUT-36)+'" stroke="'+accent+'" stroke-width=".65" opacity="0"/></g>'+
  '<g id="still" display="none" transform="'+artTransform+'"><use href="#upper-art"/><use href="#lower-art"/><use href="#lower-dots-art"/></g></svg>';
const result=compileSvgAnimation({svg:base,tracks,options:{profile:"svg-image",mode:"exact-only",maxBytes:350000}});
const svg=result.svg.replace(/<\/svg>\s*$/,'<style>@media (prefers-reduced-motion: reduce){#motion{display:none}#still{display:inline}}</style></svg>');
// Some browsers do not propagate the embedding document's motion
// preference into image documents. README uses a picture source for
// reduced motion, backed by a genuinely animation-free sibling SVG.
const stillSvg=base.replace(/<g id="motion"[^>]*>[\s\S]*?(?=<g id="still")/,'')
  .replace('id="still" display="none"','id="still" display="inline"')
  .replace(/<g id="grain-\d+-art">[\s\S]*?<\/g>/g,'');
if(!svg.includes("<animate")||/<(?:script|image|foreignObject)\b/i.test(svg)||Buffer.byteLength(svg)>350000)throw Error("Invalid animation");
const rev=name=>execFileSync("git",["-C",root(name),"rev-parse","HEAD"],{encoding:"utf8"}).trim();
const provenance=JSON.stringify({phasor:rev("Phasor"),sieve:rev("SIEVE"),durationMs:T*1000,
  source:source.source,meshSha256:source.meshSha256,fieldSha256:sha(field),viewBox:[0,0,W,H],
  geometry:{method:"Exact integer grid Boolean intersection of scanline silhouette with complementary half-planes",cut:"x+y=206",occupiedCells:occupied,halfArea2:[a.area2.toString(),b.area2.toString()]},
  dither:{method:"blue-noise",size:32,seed:217,cohortSeed:721,pitch:1,cohorts:cohorts.filter(p=>p.length).length},
  timeline:{split:[2.15,3.65],dissolve:[4.1,8.75],reform:[9.1,11.65],rejoin:[11.8,13.8]},
  svgSha256:sha(svg),stillSha256:sha(stillSvg),reducedMotion:"Intact Liberty, static picture source",phasorReport:result.report,sieveReport:tex.report},null,2)+"\n";
if(process.argv.includes("--check")){
  if(readFileSync("assets/pathfinder.svg","utf8")!==svg||readFileSync("assets/pathfinder-still.svg","utf8")!==stillSvg||readFileSync("assets/hero-provenance.json","utf8").replace(/\r\n/g,"\n")!==provenance)throw Error("Hero build differs");
}else{writeFileSync("assets/pathfinder.svg",svg);writeFileSync("assets/pathfinder-still.svg",stillSvg);writeFileSync("assets/hero-provenance.json",provenance);}
console.log("hero",Buffer.byteLength(svg),"bytes",result.report.effects.length,"native scalar tracks",a.area2.toString(),b.area2.toString());
