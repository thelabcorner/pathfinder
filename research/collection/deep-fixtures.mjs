import {rect,commands} from "./fixtures.mjs";
const q=1/16384,red=[220,30,50],blue=[25,100,230];
const point=(x,y)=>({p:[x,y],in:[x,y],out:[x,y],corner:true});
const path=points=>({closed:true,points});
const operand=(p,fill=red)=>({paths:[p],fill});
const pair=(a,b)=>[operand(a),operand(b,blue)];
const arch=()=>path([{...point(0,0),out:[0,100]},{...point(100,0),in:[100,100]}]);
const map=(p,f)=>({...p,points:p.points.map(s=>({...s,p:f(s.p),in:f(s.in),out:f(s.out)}))});
export function deepCases(){
  const out=[],add=(family,id,op,operands,meta={})=>out.push({family,id,op,command:"Live Pathfinder "+commands[op],operands,meta});
  // Phase/edge rounding vs relative gap rounding. Non-tie samples deliberately
  // bracket half a lattice step; negative origins test sign asymmetry.
  for(const origin of [0,-200,10000])for(const phase of [-.49,-.25,0,.25,.49])
    for(const gapQ of [-.75,-.49,.49,.75])for(const op of ["union","intersection"]){
      const x=origin+phase*q,gap=gapQ*q;
      add("phase",["phase",origin,phase,gapQ,op].join("/"),op,
        pair(rect(x,0,100,100),rect(x+100+gap,0,100,100)),{origin,phase,gapQ});
    }
  for(const origin of [0,-200])for(const phase of [-.5,0,.5])
    for(const gapQ of [-1.5,-.5,.5,1.5])for(const op of ["union","intersection"]){
      const x=origin+phase*q;
      add("ties",["tie",origin,phase,gapQ,op].join("/"),op,
        pair(rect(x,0,100,100),rect(x+100+gapQ*q,0,100,100)),{origin,phase,gapQ});
    }
  // Holdout: vary both axes, fractional width and height, and absolute origin.
  for(let i=0;i<24;i++){
    const origin=[-300,0,10000][i%3],phase=[.13,.37,.63,.87][i%4],gapQ=[-.81,-.36,.36,.81][Math.floor(i/3)%4];
    const x=origin+phase*q,y=-40+(i%5+.21)*q,w=73+.31*q,h=41+.67*q;
    const op=i%2?"union":"intersection";
    add("phase-holdout","phase-holdout/"+i,op,pair(rect(x,y,w,h),rect(x+w+gapQ*q,y,w,h)),{origin,phase,gapQ});
  }
  // Rotate the same thin overlap/gap to test axis-aligned lattice vs a
  // distance-based weld. Quantized endpoints can become nonparallel.
  for(const angle of [15,30,45,60,90])for(const gapQ of [-1.5,-.75,-.25,.25,.75,1.5])for(const op of ["union","intersection"]){
    const t=angle*Math.PI/180,c=Math.cos(t),s=Math.sin(t),f=([x,y])=>[c*x-s*y+17.123,s*x+c*y-29.456];
    add("rotated",["rotate",angle,gapQ,op].join("/"),op,
      pair(map(rect(0,0,100,100),f),map(rect(100+gapQ*q,0,100,100),f)),{angle,gapQ});
  }
  // Analytic one-cubic/line cross-section: independent x(t),y(t).
  for(const scale of [.03,.1,.3,1,3,10])for(const cut of [1,5,13,25,37,49,61,79,93,99]){
    const f=([x,y])=>[x*scale+12.125,y*scale-3.375];
    add("curve-sweep",["curve-sweep",scale,cut].join("/"),"intersection",
      pair(map(arch(),f),map(rect(cut,-5,101-cut,85),f)),{scale,cut,tx:12.125,ty:-3.375});
  }
  // Single source curve, same contact, different opposing edge length
  // and orientation, to distinguish flattening from pairwise subdivision.
  for(const height of [80,100,200,1000,10000])for(const base of [-5,-100,-1000]){
    if(base+height<76)continue;
    add("curve-clip-length",["clip-length",height,base].join("/"),"intersection",
      pair(arch(),rect(25,base,76,height)),{height,base,scale:1,cut:25,tx:0,ty:0});
  }
  // Exact subdivisions of same source cubic, varying parameterization but
  // preserving locus. Is the error tied to initial control polygon?
  const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  for(const t of [.1,.2,.3,.4,.5,.6,.7,.8,.9]){
    const a=[0,0],b=[0,100],c=[100,100],d=[100,0],ab=lerp(a,b,t),bc=lerp(b,c,t),cd=lerp(c,d,t),
      abc=lerp(ab,bc,t),bcd=lerp(bc,cd,t),mid=lerp(abc,bcd,t);
    const split=path([{...point(...a),out:ab},{p:mid,in:abc,out:bcd,corner:false},{...point(...d),in:cd}]);
    add("curve-split",["split",t].join("/"),"intersection",pair(split,rect(25,-5,76,85)),{t,scale:1,cut:25,tx:0,ty:0});
  }
  return out;
}