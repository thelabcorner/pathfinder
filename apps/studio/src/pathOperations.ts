import {SVGPathData,type SVGCommand} from "svg-pathdata";
import {shapeMatrix,type Shape,type Point} from "./model";
type Command=Record<string,number>;
const lerp=(a:Point,b:Point,t:number):Point=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const length=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const distance2=(a:Point,b:Point)=>(a[0]-b[0])**2+(a[1]-b[1])**2;
const point=(c:Command,k=""):Point=>[c["x"+k],c["y"+k]];
const line=(p:Point):Command=>({type:SVGPathData.LINE_TO,relative:0,x:p[0],y:p[1]});
const cubic=(b:Point,c:Point,d:Point):Command=>({type:SVGPathData.CURVE_TO,relative:0,x1:b[0],y1:b[1],x2:c[0],y2:c[1],x:d[0],y:d[1]});
export const normalizedPath=(d:string):SVGCommand[]=>{try{const c=new SVGPathData(d).toAbs().normalizeHVZ(false,true,true).normalizeST().qtToC().aToC().commands;return c.length<=256?c:[];}catch{return[];}};
const encode=(c:Command[])=>SVGPathData.encode(c as unknown as SVGCommand[]);
function split(a:Point,b:Point,c:Point,d:Point,t:number){
 const ab=lerp(a,b,t),bc=lerp(b,c,t),cd=lerp(c,d,t),abc=lerp(ab,bc,t),bcd=lerp(bc,cd,t),middle=lerp(abc,bcd,t);
 return{ab,cd,abc,bcd,middle};
}
export function insertAnchor(s:Shape,world:Point,tolerance:number):{d:string;index:number}|null{
 const commands=normalizedPath(s.d) as unknown as Command[];if(!commands.length||commands.length>=256)return null;
 const m=shapeMatrix(s),map=(p:Point):Point=>{const q=new DOMPoint(...p).matrixTransform(m);return[q.x,q.y];};
 let prior:Point|undefined,first:Point|undefined,best:{index:number;t:number;distance:number;start:Point;end:Point;curve:boolean}|undefined;
 for(let i=0;i<commands.length;i++){
  const c=commands[i];if(c.type===SVGPathData.MOVE_TO){prior=first=point(c);continue;}
  if(!prior)continue;
  const closing=c.type===SVGPathData.CLOSE_PATH,end=closing?first:point(c);if(!end||!end.every(Number.isFinite))continue;
  const a=map(prior),d=map(end),curve=c.type===SVGPathData.CURVE_TO;
  let t=0,error=Infinity;
  if(curve){
   const b=map(point(c,"1")),cc=map(point(c,"2")),err=(t:number)=>distance2(split(a,b,cc,d,t).middle,world);
   // Find all sampled basins; refine each local minimum so loops and inflections
   // do not depend on a single Newton initial guess.
   const n=32,values=Array.from({length:n+1},(_,k)=>err(k/n));
   for(let k=0;k<=n;k++){if(k>0&&values[k]>values[k-1]||k<n&&values[k]>values[k+1])continue;
    let lo=Math.max(0,(k-1)/n),hi=Math.min(1,(k+1)/n);
    for(let j=0;j<24;j++){const l=(2*lo+hi)/3,r=(lo+2*hi)/3;if(err(l)<=err(r))hi=r;else lo=l;}
    const p=(lo+hi)/2,e=err(p);if(e<error){error=e;t=p;}
   }
  }else{
   const dx=d[0]-a[0],dy=d[1]-a[1],len=dx*dx+dy*dy;if(len>1e-18){t=Math.max(0,Math.min(1,((world[0]-a[0])*dx+(world[1]-a[1])*dy)/len));error=distance2(lerp(a,d,t),world);}
  }
  if(t>.002&&t<.998&&error<=tolerance*tolerance&&(!best||error<best.distance))best={index:i,t,distance:error,start:prior,end,curve};
  prior=closing?undefined:end;
 }
 if(!best)return null;const {index,t,start,end,curve}=best,c=commands[index];
 if(curve){const z=split(start,point(c,"1"),point(c,"2"),end,t);commands.splice(index,1,cubic(z.ab,z.abc,z.middle),cubic(z.bcd,z.cd,end));}
 else if(c.type===SVGPathData.CLOSE_PATH)commands.splice(index,0,line(lerp(start,end,t)));
 else commands.splice(index,1,line(lerp(start,end,t)),line(end));
 return{d:encode(commands),index};
}
export function modifyAnchor(d:string,index:number,action:"remove"|"smooth"|"collapse"):string|null{
 const commands=normalizedPath(d) as unknown as Command[],a=commands[index-1],b=commands[index],c=commands[index+1];
 // Explicitly reject endpoints and seams. An interior anchor has two adjacent
 // drawing segments and an earlier endpoint in the same subpath.
 if(!a||!b||!c||!(b.type===SVGPathData.LINE_TO||b.type===SVGPathData.CURVE_TO)||!(c.type===SVGPathData.LINE_TO||c.type===SVGPathData.CURVE_TO)||!("x" in a))return null;
 const start=point(a),mid=point(b),end=point(c),incoming=b.type===SVGPathData.CURVE_TO?point(b,"2"):lerp(start,mid,2/3),outgoing=c.type===SVGPathData.CURVE_TO?point(c,"1"):lerp(mid,end,1/3);
 const left=b.type===SVGPathData.CURVE_TO?point(b,"1"):lerp(start,mid,1/3),right=c.type===SVGPathData.CURVE_TO?point(c,"2"):lerp(mid,end,2/3);
 if(action==="remove"){commands.splice(index,2,b.type===SVGPathData.LINE_TO&&c.type===SVGPathData.LINE_TO?line(end):cubic(left,right,end));}
 else if(action==="collapse"){commands[index]=cubic(left,mid,mid);commands[index+1]=cubic(mid,right,end);}
 else{const dx=end[0]-start[0],dy=end[1]-start[1],n=Math.hypot(dx,dy);if(n<1e-9)return null;const l=length(mid,incoming)||length(start,mid)/3,r=length(mid,outgoing)||length(mid,end)/3;commands[index]=cubic(left,[mid[0]-dx/n*l,mid[1]-dy/n*l],mid);commands[index+1]=cubic([mid[0]+dx/n*r,mid[1]+dy/n*r],right,end);}
 return encode(commands);
}
