export type Point = readonly [number,number];
export * from "./boolean.js";
export type Cubic = readonly [Point,Point,Point,Point];
export const Q=1/16384;
const add=(a:Point,b:Point):Point=>[a[0]+b[0],a[1]+b[1]];
const sub=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1]];
const mul=(a:Point,s:number):Point=>[a[0]*s,a[1]*s];
const mix=(a:Point,b:Point,t:number):Point=>add(a,mul(sub(b,a),t));
const cross=(a:Point,b:Point)=>a[0]*b[1]-a[1]*b[0];
const norm=(a:Point)=>Math.hypot(...a);
const same=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
const line=(c:Cubic)=>same(c[0],c[1])&&same(c[2],c[3]);
const valid=(c:Cubic)=>Array.isArray(c)&&c.length===4&&c.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6));
export function threshold(precision=10){if(!Number.isFinite(precision)||precision<=0||precision>10000)throw Error("precision out of range");return 4/3*Math.ceil(precision*72/25400/Q)*Q;}
export function depth(c:Cubic,precision=10){if(!valid(c))throw Error("invalid cubic");const tau=threshold(precision);if(line(c))return 0;let m=0,n=0;for(let i=0;i<2;i++)for(let j=0;j<2;j++)m=Math.max(m,Math.abs(c[i][j]-2*c[i+1][j]+c[i+2][j]));while(m>tau){m*=.25;if(++n>16)throw Error("subdivision budget exceeded");}return n;}
export function split(c:Cubic,t:number):[Cubic,Cubic]{const a=mix(c[0],c[1],t),b=mix(c[1],c[2],t),d=mix(c[2],c[3],t),e=mix(a,b,t),f=mix(b,d,t),g=mix(e,f,t);return [[c[0],a,e,g],[g,f,d,c[3]]];}
export const evaluate=(c:Cubic,t:number)=>split(c,t)[0][3];
function lineT(s:number){if(s<=0)return 0;if(s>=1)return 1;let a=0,b=1;for(let i=0;i<52;i++){const t=(a+b)/2;if(t*t*(3-2*t)<s)a=t;else b=t;}return (a+b)/2;}
const clamp=(s:number)=>Math.max(0,Math.min(1,s));
export interface Contact {a:number;b:number;point:Point;residual:number}
export function intersections(a:Cubic,b:Cubic,precision=10){const depth_a=depth(a,precision),depth_b=depth(b,precision),na=2**depth_a,nb=2**depth_b;if(na*nb>4e6)throw Error("pair budget exceeded");
const pa=Array.from({length:na+1},(_,i)=>evaluate(a,i/na)),pb=Array.from({length:nb+1},(_,i)=>evaluate(b,i/nb)),contacts:Contact[]=[];let ambiguous=false;
for(let i=0;i<na;i++){const p=pa[i],u=sub(pa[i+1],p),lu=norm(u);for(let j=0;j<nb;j++){const r=pb[j],v=sub(pb[j+1],r),lv=norm(v);
if([0,1].some(k=>Math.min(p[k],pa[i+1][k])>Math.max(r[k],pb[j+1][k])||Math.min(r[k],pb[j+1][k])>Math.max(p[k],pa[i+1][k])))continue;
if(lu===0||lv===0){ambiguous=true;continue;}const w=sub(r,p),det=cross(u,v);if(Math.abs(det)<=1e-13*lu*lv){if(Math.abs(cross(u,w))<=1e-12*lu*Math.max(norm(w),1))ambiguous=true;continue;}
const s=cross(w,v)/det,t=cross(w,u)/det;if(s< -1e-12||s>1+1e-12||t< -1e-12||t>1+1e-12)continue;
const aa=line(a)?lineT(clamp(s)):(i+clamp(s))/na,bb=line(b)?lineT(clamp(t)):(j+clamp(t))/nb;
if(contacts.some(h=>Math.abs(h.a-aa)<1e-10&&Math.abs(h.b-bb)<1e-10))continue;if(contacts.length>=4096)throw Error("contact budget exceeded");
contacts.push({a:aa,b:bb,point:mix(p,pa[i+1],clamp(s)),residual:norm(sub(evaluate(a,aa),evaluate(b,bb)))});}}
contacts.sort((a,b)=>a.a-b.a||a.b-b.b);return {depth_a,depth_b,contacts,ambiguous};}
export function reconstruct(c:Cubic,a:number,b:number,start:Point,end:Point):Cubic{if(!valid(c)||!Number.isFinite(a)||!Number.isFinite(b)||a<0||b>1||a>=b||![...start,...end].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6))throw Error("invalid reconstruction");if(line(c))return [start,start,end,end];const s=split(split(c,b)[0],a/b)[1],r:Cubic=[start,add(s[1],sub(start,s[0])),add(s[2],sub(end,s[3])),end];if(!valid(r))throw Error("reconstruction out of bounds");return r;}
export function analyze(request:{a:Cubic;b:Cubic;precision?:number}){return {threshold:threshold(request.precision),...intersections(request.a,request.b,request.precision)};}