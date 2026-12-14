import {rect,commands} from "./fixtures.mjs";
const q=1/16384,red=[220,30,50],blue=[25,100,230];
const pt=(x,y)=>({p:[x,y],in:[x,y],out:[x,y],corner:true});
const pair=(a,b)=>[{paths:[a],fill:red},{paths:[b],fill:blue}];
const curves={
  arch:[[0,0],[0,100],[100,100],[100,0]],
  asymmetric:[[0,0],[8,180],[72,15],[100,0]],
  shallow:[[0,0],[24,8],[81,12],[100,0]],
  steep:[[0,0],[.5,270],[99.5,40],[100,0]],
  inflection:[[0,0],[18,180],[70,-70],[100,0]],
};
const map=(p,m)=>({...p,points:p.points.map(s=>({...s,p:f(s.p,m),in:f(s.in,m),out:f(s.out,m)}))});
const f=([x,y],m)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
function arch(c){return {closed:true,points:[{...pt(...c[0]),out:c[1]},{...pt(...c[3]),in:c[2]}]};}
export function advancedCases(){
  const out=[],add=(family,id,op,operands,meta)=>out.push({family,id,op,command:"Live Pathfinder "+commands[op],operands,meta});
  function curve(family,name,cut,m,tag){
    const c=curves[name];
    add(family,[family,name,tag,cut].join("/"),"intersection",
      pair(map(arch(c),m),map(rect(cut,-100,101-cut,410),m)),{c,cut,m,name,tag});
  }
  // Training and held-out shapes are specified before collection.
  for(const name of Object.keys(curves))for(const s of [.1,1,5])for(const cut of [7,23,41,67,91])
    curve("shape-generalization",name,cut,[s,0,0,s,12.125,-3.375],String(s));
  for(const name of ["arch","asymmetric","inflection"])for(const angle of [17,43,81])for(const cut of [23,67]){
    const t=angle*Math.PI/180,c=Math.cos(t),s=Math.sin(t);
    curve("curve-rotation",name,cut,[c,s,-s,c,17.123,-29.456],String(angle));
  }
  for(const name of ["arch","asymmetric"])for(const [a,d,k] of [[2,.25,.5],[.25,3,-.4],[1,1,1]])for(const cut of [23,67])
    curve("curve-affine",name,cut,[a,0,k,d,12.125,-3.375],[a,d,k].join(","));
  // Binary-exponent ladder, both signs. Authored source and output captured
  // independently; q fractions discriminate rounding before topology.
  for(const origin of [0,64,256,1024,4096,16384,-256,-4096,-16384])
    for(const g of [-1.5,-.49,.49,1.5]){
      const x=origin+.23*q;
      add("magnitude",["magnitude",origin,g].join("/"),"intersection",
        pair(rect(x,0,73+.31*q,41+.67*q),rect(x+73+(.31+g)*q,0,73+.31*q,41+.67*q)),{origin,g});
    }
  // Dense contact scan near the original flatness threshold's dyadic
  // transitions; fixed shape/size and independent sample positions.
  for(const cut of [1,2,3,4,6,8,12,16,20,24,28,32,36,40,44,48,52,56,60,64,68,72,76,80,84,88,92,96,97,98])
    curve("dense-arch","arch",cut,[1,0,0,1,0,0],"dense");
  return out;
}
// Prospective discrimination: ceil(epsilon/q)*q * 4/3 = 620*q.
export function latticePrecisionCases(){
  const out=[];
  for(const name of ["arch","asymmetric","steep"]){
    const c=curves[name],M=Math.max(...[0,1].flatMap(i=>[0,1].map(j=>Math.abs(c[i][j]-2*c[i+1][j]+c[i+2][j]))));
    for(const tau of [.03782,.03783,.03784,.037843,.03785,.03787]){
      const scale=tau*4**6/M,m=[scale,0,0,scale,12.125,-3.375];
      for(const cut of [23,41]){
        const id=["lattice-precision",name,tau,cut].join("/");
        out.push({family:"lattice-precision",id,op:"intersection",command:"Live Pathfinder "+commands.intersection,
          operands:pair(map(arch(c),m),map(rect(cut,-100,101-cut,410),m)),meta:{c,cut,m,name,tag:String(tau),tau}});
      }
    }
  }
  return out;
}
export function roundingOrderCases(){
  const out=[];
  for(const origin of [128,256,512,-128,-256,-512])
    for(const phase of [.37,.49,.51,.63,1.37,1.49,1.51,1.63]){
      const x=origin+phase*q;
      const id=["rounding-order",origin,phase].join("/");
      out.push({family:"rounding-order",id,op:"intersection",command:"Live Pathfinder "+commands.intersection,
        operands:pair(rect(x-10,-10,30,30),rect(x,0,10,10)),meta:{origin,phase,x}});
    }
  return out;
}
// Independent threshold discrimination around 4/3 of the documented
// 10 micron precision, using three distinct cubic control configurations.
export function precisionCases(){
  const out=[];
  for(const name of ["arch","asymmetric","steep"]){
    const c=curves[name],M=Math.max(...[0,1].flatMap(i=>[0,1].map(j=>Math.abs(c[i][j]-2*c[i+1][j]+c[i+2][j]))));
    for(const tau of [.0372,.0375,.0377,.03778,.03781,.0379,.0381,.0385]){
      const scale=tau*4**6/M,m=[scale,0,0,scale,12.125,-3.375];
      for(const cut of [23,41]){
        const id=["precision-transition",name,tau,cut].join("/");
        out.push({family:"precision-transition",id,op:"intersection",command:"Live Pathfinder "+commands.intersection,
          operands:pair(map(arch(c),m),map(rect(cut,-100,101-cut,410),m)),meta:{c,cut,m,name,tag:String(tau),tau}});
      }
    }
  }
  return out;
}