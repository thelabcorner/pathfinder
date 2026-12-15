import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import type {PointerEvent as PE,ReactNode} from "react";
import {SVGPathData} from "svg-pathdata";
import type {SVGCommand} from "svg-pathdata";
import type {CameraController} from "@zoomport/core";
import {clientToWorld,navigationOwns,useCamera,useViewport} from "./viewport";
import {sourceFrame,reframeResult} from "./svgEditing";
import {insertAnchor,modifyAnchor} from "./pathOperations";
import {Minus,Waypoints,Square,Plus} from "lucide-react";
import {rect,ellipse,shape,transform,shapeMatrix,affineParts,svgView,stageSvg,cubicD,type Shape,type Scene,type Cubic,type Point} from "./model";
export type Tool="select"|"direct"|"rectangle"|"ellipse"|"line"|"pen"|"hand";
export type View="input"|"overlay"|"result"|"split"|"outline";
type Props={scene:Scene;selection:string[];setSelection:(ids:string[])=>void;tool:Tool;view:View;resultSvg?:string;sourceStrict?:boolean;camera:CameraController;onPreview:(scene:Scene)=>void;onCommit:(scene:Scene,before?:Scene,priorSelection?:string[])=>void;onTool:(t:Tool)=>void;grid:boolean;showRulers:boolean;snap:boolean;space:boolean;touchEdit:boolean;onContext?:(position:{x:number;y:number})=>void};
type B={x:number;y:number;w:number;h:number};
type Frame={box:B;matrix:DOMMatrix;single?:Shape};
type Node={p:Point;in?:Point;out?:Point};
type Gesture={kind:"move"|"draw"|"marquee"|"resize"|"rotate"|"anchor"|"pen"|"split";pointer:number;start:Point;original:Scene;selection:string[];ids:string[];moved:boolean;next?:Scene;frame?:Frame;handle?:Point;id?:string;index?:number;coord?:""|"1"|"2";commands?:SVGCommand[];copies?:Shape[];penBefore?:Node[];draft?:Shape;marquee?:B;clickId?:string;splitBefore?:number};
const add=(a:Point,b:Point):Point=>[a[0]+b[0],a[1]+b[1]],sub=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1]],mul=(a:Point,n:number):Point=>[a[0]*n,a[1]*n],dist=(a:Point,b:Point)=>Math.hypot(...sub(a,b));
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const matrix=shapeMatrix;
const basis=(s:Shape,sx=s.sx,sy=s.sy)=>shapeMatrix({...s,x:0,y:0,sx,sy});
const map=(m:DOMMatrix,p:Point):Point=>{const q=new DOMPoint(...p).matrixTransform(m);return[q.x,q.y];};
const corners=(b:B):Point[]=>[[b.x,b.y],[b.x+b.w,b.y],[b.x+b.w,b.y+b.h],[b.x,b.y+b.h]];
const boxOf=(ps:Point[]):B=>{const xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys);return{x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};};
const cache=new Map<string,B|null>();
function bounds(d:string):B|null{if(cache.has(d))return cache.get(d)!;let result:B|null=null;try{const b=new SVGPathData(d).getBounds();if([b.minX,b.minY,b.maxX,b.maxY].every(Number.isFinite))result={x:b.minX,y:b.minY,w:b.maxX-b.minX,h:b.maxY-b.minY};}catch{}if(cache.size>=512)cache.delete(cache.keys().next().value!);cache.set(d,result);return result;}
const worldCache=new WeakMap<Shape,B|null>();
function worldBounds(s:Shape){if(worldCache.has(s))return worldCache.get(s)!;let result:B|null=null;try{const m=matrix(s),b=new SVGPathData(s.d).toAbs().normalizeHVZ(false,true,true).matrix(m.a,m.b,m.c,m.d,m.e,m.f).getBounds();if([b.minX,b.minY,b.maxX,b.maxY].every(Number.isFinite))result={x:b.minX,y:b.minY,w:b.maxX-b.minX,h:b.maxY-b.minY};}catch{}worldCache.set(s,result);return result;}
function scaleGroup(scene:Scene,ids:string[],pivot:Point,rx:number,ry:number):Scene{
 if(![rx,ry,...pivot].every(Number.isFinite)||rx<=0||ry<=0)return scene;
 const selected=scene.shapes.filter(s=>ids.includes(s.id)&&!s.hidden&&!s.locked),bases=selected.map(s=>[s,matrix(s)] as const);
 const attempt=(x:number,y:number)=>{const affine=new DOMMatrix().translate(...pivot).scale(x,y).translate(-pivot[0],-pivot[1]),patches=new Map<string,Partial<Shape>>();for(const [s,m] of bases){const p=affineParts(affine.multiply(m));if(!p)return null;patches.set(s.id,p);}return patches;};
 let patches=attempt(rx,ry);
 if(!patches){let lo=0,hi=1;for(let i=0;i<24;i++){const t=(lo+hi)/2;const p=attempt(1+(rx-1)*t,1+(ry-1)*t);if(p){lo=t;patches=p;}else hi=t;}}
 if(!patches)return scene;
 return{...scene,shapes:scene.shapes.map(s=>patches!.has(s.id)?{...s,...patches!.get(s.id)}:s)};
}
function selectionFrame(shapes:Shape[],ids:string[]):Frame|null{
 const list=shapes.filter(s=>ids.includes(s.id)&&!s.hidden&&!s.locked);
 if(list.length===1){const b=bounds(list[0].d);if(b)return{box:b,matrix:matrix(list[0]),single:list[0]};}
 const pts=list.flatMap(s=>{const b=worldBounds(s);return b?corners(b):[];});return pts.length?{box:boxOf(pts),matrix:new DOMMatrix()}:null;
}
export function selectionBounds(scene:Scene,ids:string[]){const pts=scene.shapes.filter(s=>ids.includes(s.id)&&!s.hidden).flatMap(s=>{const b=worldBounds(s);return b?corners(b):[];});if(!pts.length)return null;const b=boxOf(pts);return{x:b.x,y:b.y,width:Math.max(b.w,1),height:Math.max(b.h,1)};}

export type SelectionMetric="x"|"y"|"width"|"height"|"angle";
export function selectionMetrics(scene:Scene,ids:string[]){
 const f=selectionFrame(scene.shapes,ids);if(!f)return null;const b=f.box,p=map(f.matrix,[b.x,b.y]);
 return {x:p[0],y:p[1],width:b.w*(f.single?.sx??1),height:b.h*(f.single?.sy??1)*Math.hypot(1,f.single?.shear??0),angle:f.single?.angle??0,group:!f.single};
}
export function setSelectionMetric(scene:Scene,ids:string[],key:SelectionMetric,value:number):Scene{
 const f=selectionFrame(scene.shapes,ids),v=selectionMetrics(scene,ids);if(!f||!v||!Number.isFinite(value))return scene;
 const isSelected=(s:Shape)=>ids.includes(s.id)&&!s.hidden&&!s.locked;
 const anchor:Point=[v.x,v.y],b=f.box,center=map(f.matrix,[b.x+b.w/2,b.y+b.h/2]);
 if(key==="x"||key==="y"){const delta=value-v[key];return {...scene,shapes:scene.shapes.map(s=>isSelected(s)?{...s,[key]:s[key]+delta}:s)};}
 if(key==="angle"){const delta=value-v.angle,m=new DOMMatrix().translate(...center).rotate(delta).translate(-center[0],-center[1]);return {...scene,shapes:scene.shapes.map(s=>{if(!isSelected(s))return s;const q=map(m,[s.x,s.y]);return{...s,x:q[0],y:q[1],angle:s.angle+delta};})};}
 if(v[key]<1e-9)return scene;
 if(f.single){const s=f.single,r=value/v[key],sx=key==="width"?clamp(s.sx*r,.01,100):s.sx,sy=key==="height"?clamp(s.sy*r,.01,100):s.sy,offset=map(basis(s,sx,sy),[b.x,b.y]);return{...scene,shapes:scene.shapes.map(item=>item.id===s.id?{...s,sx,sy,x:anchor[0]-offset[0],y:anchor[1]-offset[1]}:item)};}
 const ratio=Math.max(.0001,Math.min(10000,value/v[key]));return scaleGroup(scene,ids,anchor,key==="width"?ratio:1,key==="height"?ratio:1);
}

const commandsFor=(d:string):SVGCommand[]=>{try{const c=new SVGPathData(d).toAbs().normalizeHVZ(false,true,true).normalizeST().qtToC().aToC().commands;return c.length<=256?c:[];}catch{return[];}};
function editAnchor(g:Gesture,q:Point,snap:boolean,shift:boolean):Scene{
 const s=g.original.shapes.find(s=>s.id===g.id);if(!s||!g.commands||g.index===undefined)return g.original;
 const m=matrix(s),inv=m.inverse(),commands=g.commands.map(c=>({...c})),records=commands as unknown as Record<string,number>[],i=g.index,k=g.coord??"",c=records[i],from:Point=[c["x"+k],c["y"+k]];
 let target=add(from,sub(map(inv,q),map(inv,g.start)));
 if(shift){const d=sub(target,from);target=Math.abs(d[0])>=Math.abs(d[1])?[target[0],from[1]]:[from[0],target[1]];}
 if(snap){const w=map(m,target);target=map(inv,[Math.round(w[0]/10)*10,Math.round(w[1]/10)*10]);}
 const delta=sub(target,from);c["x"+k]=target[0];c["y"+k]=target[1];
 if(!k){const control=(r:Record<string,number>|undefined,k:string)=>{if(r&&("x"+k)in r){r["x"+k]+=delta[0];r["y"+k]+=delta[1];}};control(c,"2");control(records[i+1],"1");
  let first=i;while(first>0&&commands[first].type!==SVGPathData.MOVE_TO)first--;
  let last=first+1;while(last<commands.length&&commands[last].type!==SVGPathData.MOVE_TO&&commands[last].type!==SVGPathData.CLOSE_PATH)last++;
  if(commands[last]?.type===SVGPathData.CLOSE_PATH&&last>first+1){const other=i===first?last-1:i===last-1?first:-1,r=records[other];if(r&&dist([r.x,r.y],from)<1e-7){r.x+=delta[0];r.y+=delta[1];if(other===first)control(records[first+1],"1");else control(r,"2");}}
 }
 return{...g.original,shapes:g.original.shapes.map(v=>v.id===s.id?{...v,d:SVGPathData.encode(commands)}:v)};
}
type Guide={axis:0|1;value:number};
function snapMove(scene:Scene,ids:string[],delta:Point,scale:number,axis?:0|1){
 const b=selectionBounds(scene,ids),guides:Guide[]=[],out:[number,number]=[...delta];if(!b)return{delta,guides};
 const candidates:[number[],number[]]=[[0,400,800],[0,280,560]];
 for(const s of scene.shapes){if(ids.includes(s.id)||s.hidden)continue;const q=worldBounds(s);if(q){candidates[0].push(q.x,q.x+q.w/2,q.x+q.w);candidates[1].push(q.y,q.y+q.h/2,q.y+q.h);}}
 const anchors=[[b.x,b.x+b.width/2,b.x+b.width],[b.y,b.y+b.height/2,b.y+b.height]];
 for(const k of [0,1]as const){if(axis!==undefined&&axis!==k)continue;let best=6/scale,target:number|undefined,offset=0;for(const a of anchors[k])for(const c of candidates[k]){const d=c-(a+delta[k]);if(Math.abs(d)<best){best=Math.abs(d);offset=d;target=c;}}
  if(target===undefined){const grid=Math.round((anchors[k][0]+delta[k])/10)*10,d=grid-(anchors[k][0]+delta[k]);if(Math.abs(d)<=6/scale){target=grid;offset=d;}}
  if(target!==undefined){out[k]+=offset;guides.push({axis:k,value:target});}}
 return{delta:out as Point,guides};
}
function resize(g:Gesture,q:Point,alt:boolean,shift:boolean):Scene{
 const f=g.frame!,h=g.handle!,b=f.box,pivot:Point=[alt?b.x+b.w/2:h[0]===0?b.x+b.w:h[0]===1?b.x:b.x+b.w/2,alt?b.y+b.h/2:h[1]===0?b.y+b.h:h[1]===1?b.y:b.y+b.h/2],handle:Point=[b.x+b.w*h[0],b.y+b.h*h[1]],fixed=map(f.matrix,pivot),old=map(f.matrix,handle),target=add(old,sub(q,g.start));
 if(f.single){const s=f.single,v=map(new DOMMatrix([1,0,-(s.shear??0),1,0,0]).rotate(-s.angle),sub(target,fixed)),d=sub(handle,pivot);let sx=h[0]===.5||Math.abs(d[0])<1e-9?s.sx:clamp(v[0]/d[0],.01,100),sy=h[1]===.5||Math.abs(d[1])<1e-9?s.sy:clamp(v[1]/d[1],.01,100);
  if(shift){const r=h[0]===.5?sy/s.sy:h[1]===.5?sx/s.sx:Math.abs(sx/s.sx-1)>Math.abs(sy/s.sy-1)?sx/s.sx:sy/s.sy;sx=clamp(s.sx*r,.01,100);sy=clamp(s.sy*r,.01,100);}
  const offset=map(basis(s,sx,sy),pivot);return{...g.original,shapes:g.original.shapes.map(v=>v.id===s.id?{...s,sx,sy,x:fixed[0]-offset[0],y:fixed[1]-offset[1]}:v)};
 }
 const d=sub(old,fixed),v=sub(target,fixed);
 let rx=h[0]===.5||Math.abs(d[0])<1e-9?1:clamp(v[0]/d[0],.0001,10000),ry=h[1]===.5||Math.abs(d[1])<1e-9?1:clamp(v[1]/d[1],.0001,10000);
 if(shift){const ratio=h[0]===.5?ry:h[1]===.5?rx:clamp((v[0]*d[0]+v[1]*d[1])/Math.max(1e-12,d[0]*d[0]+d[1]*d[1]),.0001,10000);rx=ry=ratio;}
 return scaleGroup(g.original,g.ids,fixed,rx,ry);
}
function penPath(nodes:Node[],closed:boolean){if(!nodes.length)return"";const p=(v:Point)=>v.join(" "),seg=(a:Node,b:Node)=>a.out||b.in?"C"+p(a.out??a.p)+" "+p(b.in??b.p)+" "+p(b.p):"L"+p(b.p);let d="M"+p(nodes[0].p);for(let i=1;i<nodes.length;i++)d+=seg(nodes[i-1],nodes[i]);if(closed)d+=seg(nodes.at(-1)!,nodes[0])+"Z";return d;}
function Glyph({p,children}:{p:Point;children:ReactNode}){return <g transform={"translate("+p.join(" ")+")"}><g className="screen-fixed">{children}</g></g>;}
function Rulers({camera,size}:{camera:CameraController;size:{width:number;height:number}}){
 const c=useCamera(camera),raw=60/c.scale,pow=Math.pow(10,Math.floor(Math.log10(raw))),step=([1,2,5,10].find(n=>n*pow>=raw)??10)*pow;
 const ticks=(offset:number,extent:number)=>{const list:{v:number;s:number}[]=[];for(let v=Math.ceil(-offset/c.scale/step)*step;v<=(extent-offset)/c.scale&&list.length<200;v+=step)list.push({v,s:offset+v*c.scale});return list;};
 const fmt=(v:number)=>String(Math.round(v*1000)/1000);
 return <g className="rulers" pointerEvents="none"><rect width={size.width} height="19"/><rect width="20" height={size.height}/>{ticks(c.x,size.width).filter(t=>t.s>22).map(t=><g key={t.v}><path d={"M"+t.s+" 14v5"}/><text x={t.s+3} y="11">{fmt(t.v)}</text></g>)}{ticks(c.y,size.height).filter(t=>t.s>20).map(t=><g key={t.v}><path d={"M15 "+t.s+"h5"}/><text transform={"translate(10 "+(t.s+4)+") rotate(-90)"}>{fmt(t.v)}</text></g>)}</g>;
}
export function Canvas(p:Props){
 const host=useRef<HTMLDivElement>(null),art=useRef<SVGGElement>(null),gesture=useRef<Gesture|null>(null),latest=useRef(p),raf=useRef(0),pending=useRef<{q:Point;alt:boolean;shift:boolean}|null>(null),touches=useRef(new Set<number>()),tap=useRef<{id:number;screen:Point;shape?:string}|null>(null);latest.current=p;
 const [draft,setDraft]=useState<Shape|null>(null),[marquee,setMarquee]=useState<B|null>(null),[guides,setGuides]=useState<Guide[]>([]),[pen,setPen]=useState<Node[]>([]),[hover,setHover]=useState<Point|null>(null),[split,setSplit]=useState(400),[dragging,setDragging]=useState(false),[activeAnchor,setActiveAnchor]=useState<{id:string;index:number}|null>(null),penRef=useRef<Node[]>([]);
 const size=useViewport(p.camera,host,art,{pan:p.space||p.tool==="hand",touchEdit:p.touchEdit,editing:()=>!!gesture.current});
 const pos=(e:{clientX:number;clientY:number}):Point=>{const q=clientToWorld(p.camera,host.current!,e);return[q.x,q.y];};
 const frame=useMemo(()=>selectionFrame(p.scene.shapes,p.selection),[p.scene.shapes,p.selection]);
 const previewPaths=useMemo(()=>{if(!p.resultSvg||p.scene.source)return[];const doc=new DOMParser().parseFromString(p.resultSvg,"image/svg+xml");if(doc.querySelector("defs,g,svg svg"))return[];return Array.from(doc.querySelectorAll("path"),el=>({d:el.getAttribute("d")??"",transform:el.getAttribute("transform")??undefined}));},[p.resultSvg,p.scene.source]);
 const sourceBox=useMemo(()=>p.scene.source?sourceFrame(p.scene.source):{width:800,height:560,scale:1,x:0,y:0},[p.scene.source]);
 const imageBox={x:sourceBox.x,y:sourceBox.y,width:sourceBox.width*sourceBox.scale,height:sourceBox.height*sourceBox.scale};
 const previewUrl=useMemo(()=>p.resultSvg?svgView(p.scene.source?reframeResult(p.resultSvg,p.scene.source,p.sourceStrict):stageSvg(p.resultSvg)):"",[p.resultSvg,p.scene.source,p.sourceStrict]),sourceUrl=useMemo(()=>p.scene.source?svgView(p.scene.source):"",[p.scene.source]);
 const changeAnchor=(action:"remove"|"smooth"|"collapse")=>{if(!activeAnchor)return;const current=latest.current,item=current.scene.shapes.find(s=>s.id===activeAnchor.id&&!s.hidden&&!s.locked);if(!item)return;const d=modifyAnchor(item.d,activeAnchor.index,action);if(d===null)return;current.onCommit({...current.scene,shapes:current.scene.shapes.map(s=>s.id===item.id?{...s,d}:s)});if(action==="remove")setActiveAnchor(null);};
 const anchorItem=p.scene.shapes.find(s=>s.id===activeAnchor?.id&&!s.hidden&&!s.locked);
 const anchorEditable=!!anchorItem&&activeAnchor!==null&&p.selection.includes(anchorItem.id)&&modifyAnchor(anchorItem.d,activeAnchor.index,"smooth")!==null;
 const input=p.view!=="result",output=p.view!=="input"&&!!p.resultSvg,editable=input&&!p.scene.source&&p.view!=="split";
 const snapPoint=(q:Point):Point=>p.snap?[Math.round(q[0]/10)*10,Math.round(q[1]/10)*10]:q;
 const clearFrame=()=>{if(raf.current)cancelAnimationFrame(raf.current);raf.current=0;pending.current=null;};
 const updatePen=(nodes:Node[])=>{penRef.current=nodes;setPen(nodes);};
 const finishPen=(closed:boolean)=>{const nodes=penRef.current;if(nodes.length>=(closed?3:2)){const item=shape("Path",penPath(nodes,closed),closed?"#c5ed45":"none",closed?{}:{stroke:"#29292d",strokeWidth:3});const cur=latest.current;cur.onCommit({...cur.scene,shapes:[...cur.scene.shapes,item]});cur.setSelection([item.id]);cur.onTool("select");}updatePen([]);setHover(null);};
 const resetVisual=()=>{setDraft(null);setMarquee(null);setGuides([]);setDragging(false);};
 const cancel=()=>{clearFrame();const g=gesture.current;gesture.current=null;if(g){if(g.next)latest.current.onPreview(g.original);latest.current.setSelection(g.selection);if(g.penBefore)updatePen(g.penBefore);if(g.splitBefore!==undefined)setSplit(g.splitBefore);try{if(host.current?.hasPointerCapture(g.pointer))host.current.releasePointerCapture(g.pointer);}catch{}}resetVisual();};
 const begin=(e:PE,id?:string,extra?:Partial<Gesture>)=>{
  if(e.button!==0&&e.button!==1)return;const pan=p.space||p.tool==="hand";
  if(e.pointerType==="touch"){touches.current.add(e.pointerId);if(touches.current.size>1){tap.current=null;if(gesture.current)cancel();}}
  if(navigationOwns(e,pan,p.touchEdit)){if(e.pointerType==="touch"&&!pan&&touches.current.size===1)tap.current={id:e.pointerId,screen:[e.clientX,e.clientY],shape:id};return;}
  if(gesture.current||e.pointerType==="touch"&&touches.current.size>1)return;e.stopPropagation();host.current?.focus({preventScroll:true});p.camera.stop();const q=pos(e),g:Gesture={kind:"marquee",pointer:e.pointerId,start:q,original:p.scene,selection:p.selection,ids:[],moved:false,...extra};
  if(extra?.kind==="anchor"&&extra.id&&extra.index!==undefined)setActiveAnchor({id:extra.id,index:extra.index});else if(!extra)setActiveAnchor(null);
  if(extra?.kind==="split")g.splitBefore=split;
  else if(!editable)return;
  else if(extra?.kind==="anchor"||extra?.kind==="resize"||extra?.kind==="rotate"){}
  else if(p.tool==="pen"){if(penRef.current.length>=3&&dist(q,penRef.current[0].p)*p.camera.getSnapshot().scale<=10){finishPen(true);return;}if(penRef.current.length&&dist(q,penRef.current.at(-1)!.p)*p.camera.getSnapshot().scale<4)return;g.kind="pen";g.penBefore=penRef.current;g.start=snapPoint(q);updatePen([...penRef.current,{p:g.start}]);}
  else if(["rectangle","ellipse","line"].includes(p.tool)){g.kind="draw";g.start=snapPoint(q);}
  else if(id){const s=p.scene.shapes.find(v=>v.id===id);if(!s||s.locked)return;const toggle=e.shiftKey||e.ctrlKey||e.metaKey,ids=toggle?(p.selection.includes(id)?p.selection.filter(v=>v!==id):[...p.selection,id]):p.selection.includes(id)?p.selection:[id];p.setSelection(ids);if(!ids.includes(id))return;g.kind="move";g.ids=ids.filter(id=>p.scene.shapes.some(s=>s.id===id&&!s.locked&&!s.hidden));g.clickId=!toggle&&!e.altKey?id:undefined;if(e.altKey)g.copies=p.scene.shapes.filter(s=>g.ids.includes(s.id)).map(s=>({...s,id:crypto.randomUUID(),name:s.name+" copy"}));}
  else{g.ids=e.shiftKey?p.selection:[];}
  gesture.current=g;try{host.current?.setPointerCapture(e.pointerId);}catch{}
 };
 const process=({q,alt,shift}:{q:Point;alt:boolean;shift:boolean})=>{
  const g=gesture.current;if(!g)return;let delta=sub(q,g.start);
  if(!g.moved&&dist(q,g.start)*p.camera.getSnapshot().scale<3&&g.kind!=="split")return;
  if(!g.moved){g.moved=true;setDragging(true);if(g.copies)p.setSelection(g.copies.map(s=>s.id));}
  if(g.kind==="move"){let axis:0|1|undefined;if(shift){axis=Math.abs(delta[0])>=Math.abs(delta[1])?0:1;delta=axis===0?[delta[0],0]:[0,delta[1]];}if(p.snap){const v=snapMove(g.original,g.ids,delta,p.camera.getSnapshot().scale,axis);delta=v.delta;setGuides(v.guides);}else setGuides([]);const translate=(s:Shape)=>({...s,x:s.x+delta[0],y:s.y+delta[1]});g.next={...g.original,shapes:g.copies?[...g.original.shapes,...g.copies.map(translate)]:g.original.shapes.map(s=>g.ids.includes(s.id)?translate(s):s)};}
  else if(g.kind==="resize")g.next=resize(g,q,alt,shift);
  else if(g.kind==="rotate"){const f=g.frame!,center=map(f.matrix,[f.box.x+f.box.w/2,f.box.y+f.box.h/2]);let a=Math.atan2(q[1]-center[1],q[0]-center[0])-Math.atan2(g.start[1]-center[1],g.start[0]-center[0]);if(shift)a=Math.round(a/(Math.PI/12))*Math.PI/12;g.next={...g.original,shapes:g.original.shapes.map(s=>{if(!g.ids.includes(s.id))return s;const v=map(new DOMMatrix().translate(...center).rotate(a*180/Math.PI).translate(-center[0],-center[1]),[s.x,s.y]);return{...s,x:v[0],y:v[1],angle:s.angle+a*180/Math.PI};})};}
  else if(g.kind==="anchor")g.next=editAnchor(g,q,p.snap,shift);
  else if(g.kind==="split"){setSplit(clamp(q[0],20,780));return;}
  else if(g.kind==="pen"){let end=q;if(shift){const d=sub(q,g.start),a=Math.round(Math.atan2(d[1],d[0])/(Math.PI/4))*Math.PI/4,r=Math.hypot(...d);end=add(g.start,[Math.cos(a)*r,Math.sin(a)*r]);}updatePen([...(g.penBefore??[]),{p:g.start,out:end,in:sub(mul(g.start,2),end)}]);return;}
  else if(g.kind==="marquee"){g.marquee=boxOf([g.start,q]);setMarquee(g.marquee);return;}
  else if(g.kind==="draw"){let end=snapPoint(q),dx=end[0]-g.start[0],dy=end[1]-g.start[1];if(shift){if(p.tool==="line"){const a=Math.round(Math.atan2(dy,dx)/(Math.PI/4))*Math.PI/4,r=Math.hypot(dx,dy);dx=Math.cos(a)*r;dy=Math.sin(a)*r;}else{const n=Math.max(Math.abs(dx),Math.abs(dy));dx=Math.sign(dx||1)*n;dy=Math.sign(dy||1)*n;}end=add(g.start,[dx,dy]);}const start=alt?sub(g.start,[dx,dy]):g.start,b=boxOf([start,end]),w=Math.max(.1,b.w),h=Math.max(.1,b.h),d=p.tool==="ellipse"?ellipse(b.x+w/2,b.y+h/2,w/2,h/2):p.tool==="line"?"M"+start.join(" ")+"L"+end.join(" "):rect(b.x,b.y,w,h);g.draft=g.draft?{...g.draft,d}:shape(p.tool==="ellipse"?"Ellipse":p.tool==="line"?"Line":"Rectangle",d,p.tool==="line"?"none":"#c5ed45",p.tool==="line"?{stroke:"#29292d",strokeWidth:3}:{});setDraft(g.draft);return;}
  if(g.next)p.onPreview(g.next);
 };
 const move=(e:PE)=>{if(tap.current?.id===e.pointerId&&dist(tap.current.screen,[e.clientX,e.clientY])>5)tap.current=null;if(!gesture.current){if(p.tool==="pen"&&editable)setHover(pos(e));return;}if(gesture.current.pointer!==e.pointerId)return;pending.current={q:pos(e),alt:e.altKey,shift:e.shiftKey};if(!raf.current)raf.current=requestAnimationFrame(()=>{raf.current=0;const next=pending.current;pending.current=null;if(next)process(next);});};
 const end=(e:PE)=>{touches.current.delete(e.pointerId);if(tap.current?.id===e.pointerId){const t=tap.current;tap.current=null;if(!touches.current.size&&editable)p.setSelection(t.shape?[t.shape]:[]);}const g=gesture.current;if(!g||g.pointer!==e.pointerId)return;clearFrame();process({q:pos(e),alt:e.altKey,shift:e.shiftKey});gesture.current=null;if(g.next)p.onCommit(g.next,g.original,g.selection);else if(g.kind==="move"&&!g.moved&&g.clickId)p.setSelection([g.clickId]);else if(g.kind==="marquee"){if(g.marquee){const m=g.marquee,contained=pos(e)[0]>=g.start[0];const ids=p.scene.shapes.filter(s=>{if(s.hidden||s.locked)return false;const b=worldBounds(s);return b&&(contained?b.x>=m.x&&b.x+b.w<=m.x+m.w&&b.y>=m.y&&b.y+b.h<=m.y+m.h:b.x+b.w>=m.x&&b.x<=m.x+m.w&&b.y+b.h>=m.y&&b.y<=m.y+m.h);}).map(s=>s.id);p.setSelection([...new Set([...g.ids,...ids])]);}else p.setSelection(g.ids);}else if(g.kind==="draw"&&g.draft){p.onCommit({...g.original,shapes:[...g.original.shapes,g.draft]},g.original,g.selection);p.setSelection([g.draft.id]);p.onTool("select");}resetVisual();try{if(host.current?.hasPointerCapture(e.pointerId))host.current.releasePointerCapture(e.pointerId);}catch{}};
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(p.tool==="direct"&&activeAnchor&&host.current?.contains(document.activeElement)&&!(e.target instanceof HTMLElement&&e.target.closest("input,textarea,button,[contenteditable]"))){if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();e.stopPropagation();changeAnchor("remove");return;}if(e.key==="Escape"&&!gesture.current){e.preventDefault();e.stopPropagation();setActiveAnchor(null);return;}}if(e.key==="Escape"&&(gesture.current||penRef.current.length)){e.preventDefault();e.stopPropagation();cancel();updatePen([]);setHover(null);}else if(p.tool==="pen"&&penRef.current.length&&host.current?.contains(document.activeElement)){if(e.key==="Enter"){e.preventDefault();e.stopPropagation();finishPen(false);}else if(e.key==="Backspace"){e.preventDefault();e.stopPropagation();updatePen(penRef.current.slice(0,-1));}}};const blur=()=>{cancel();touches.current.clear();tap.current=null;};window.addEventListener("keydown",key,true);window.addEventListener("blur",blur);return()=>{window.removeEventListener("keydown",key,true);window.removeEventListener("blur",blur);};});
 useLayoutEffect(()=>{if(p.tool!=="direct")setActiveAnchor(null);if(p.tool!=="pen"){updatePen([]);setHover(null);}if(gesture.current)cancel();},[p.tool,p.view,p.scene.source]);
 useEffect(()=>()=>{clearFrame();},[]);
 const cursor=p.space||p.tool==="hand"?"grab":p.tool==="select"||p.tool==="direct"?"default":"crosshair";
 const handle=(e:PE,kind:"resize"|"rotate",h?:Point)=>{e.stopPropagation();if(frame)begin(e,undefined,{kind,frame,handle:h,ids:p.selection.filter(id=>p.scene.shapes.some(s=>s.id===id&&!s.locked&&!s.hidden))});};
 const selectOverlay=editable&&frame&&p.tool==="select"&&(()=>{const b=frame.box,m=frame.matrix,points=corners(b).map(v=>map(m,v)),top=map(m,[b.x+b.w/2,b.y]),center=map(m,[b.x+b.w/2,b.y+b.h/2]),d=sub(top,center),hs:Point[]=[[0,0],[.5,0],[1,0],[1,.5],[1,1],[.5,1],[0,1],[0,.5]];return <g stroke="#2563eb" fill="white"><polygon points={points.map(v=>v.join(",")).join(" ")} fill="none" vectorEffect="non-scaling-stroke" pointerEvents="none"/>{hs.map(h=><Glyph key={h.join()} p={map(m,[b.x+b.w*h[0],b.y+b.h*h[1]])}><rect data-resize-handle={h.join()} x="-4" y="-4" width="8" height="8" rx="1" style={{cursor:h[0]===.5?"ns-resize":h[1]===.5?"ew-resize":h[0]===h[1]?"nwse-resize":"nesw-resize"}} onPointerDown={e=>handle(e,"resize",h)}/></Glyph>)}<Glyph p={top}><g transform={"rotate("+(Math.atan2(d[1],d[0])*180/Math.PI+90)+")"}><line y2="-22" pointerEvents="none"/><circle data-rotate-handle="true" cy="-23" r="4" style={{cursor:"crosshair"}} onPointerDown={e=>handle(e,"rotate")}/></g></Glyph></g>;})();
 const directOverlay=editable&&p.tool==="direct"&&p.scene.shapes.filter(s=>p.selection.includes(s.id)&&!s.hidden&&!s.locked).map(s=>{const cmds=commandsFor(s.d),m=matrix(s);let prior:Point|undefined;return <g key={s.id} stroke="#2563eb" fill="white">{cmds.map((cmd,i)=>{const c=cmd as unknown as Record<string,number>;if(!("x"in c&&"y"in c)){if(cmd.type===SVGPathData.CLOSE_PATH)prior=undefined;return null;}const prev=prior;prior=map(m,[c.x,c.y]);const control=(k:"1"|"2")=>map(m,[c["x"+k],c["y"+k]]);return <g key={i}>{prev&&"x1"in c&&<line x1={prev[0]} y1={prev[1]} x2={control("1")[0]} y2={control("1")[1]} vectorEffect="non-scaling-stroke" pointerEvents="none"/>}{"x2"in c&&<line x1={prior[0]} y1={prior[1]} x2={control("2")[0]} y2={control("2")[1]} vectorEffect="non-scaling-stroke" pointerEvents="none"/>}{(["","1","2"]as const).filter(k=>("x"+k)in c&&("y"+k)in c).map(k=><Glyph key={k} p={map(m,[c["x"+k],c["y"+k]])}>{k===""?<rect data-anchor="true" data-anchor-index={i} data-anchor-selected={activeAnchor?.id===s.id&&activeAnchor.index===i?"true":undefined} fill={activeAnchor?.id===s.id&&activeAnchor.index===i?"#2563eb":"white"} x="-4" y="-4" width="8" height="8" style={{cursor:"crosshair"}} onPointerDown={e=>{e.stopPropagation();begin(e,undefined,{kind:"anchor",id:s.id,ids:[s.id],commands:cmds,index:i,coord:k});}}/>:<circle data-bezier-handle="true" r="3.5" style={{cursor:"crosshair"}} onPointerDown={e=>{e.stopPropagation();begin(e,undefined,{kind:"anchor",id:s.id,ids:[s.id],commands:cmds,index:i,coord:k});}}/>}</Glyph>)}</g>;})}</g>;});
 return <div ref={host} tabIndex={0} aria-label="Vector canvas" className={"canvas-host"+(dragging?" editing":"")} data-testid="canvas-host" data-zoomport="true" style={{cursor}} onPointerDown={e=>begin(e,(e.target as Element).closest("[data-shape-id]")?.getAttribute("data-shape-id")??undefined)} onPointerMove={move} onPointerUp={end} onPointerCancel={e=>{touches.current.delete(e.pointerId);tap.current=null;if(gesture.current?.pointer===e.pointerId)cancel();}} onLostPointerCapture={e=>{if(gesture.current?.pointer===e.pointerId)cancel();}} onDoubleClick={e=>{if(p.tool==="pen")finishPen(false);else if(p.tool==="select"&&p.selection.length===1)p.onTool("direct");else if(p.tool==="direct"&&editable){const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-shape-id]")?.getAttribute("data-shape-id"),q=pos(e),tolerance=12/p.camera.getSnapshot().scale;const candidates=p.scene.shapes.filter(s=>!s.hidden&&!s.locked&&(s.id===hit||p.selection.includes(s.id))).reverse().sort((a,b)=>Number(b.id===hit)-Number(a.id===hit));for(const item of candidates){const next=insertAnchor(item,q,tolerance);if(next){p.onCommit({...p.scene,shapes:p.scene.shapes.map(s=>s.id===item.id?{...s,d:next.d}:s)});p.setSelection([item.id]);setActiveAnchor({id:item.id,index:next.index});break;}}}}} onContextMenu={e=>{e.preventDefault();const id=(e.target as Element).closest("[data-shape-id]")?.getAttribute("data-shape-id");if(id&&!p.selection.includes(id))p.setSelection([id]);p.onContext?.({x:e.clientX,y:e.clientY});}}>
 <svg className="editor-canvas" width={size.width} height={size.height} aria-hidden="true">
 <defs><pattern id="art-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" stroke="#e5e7eb" strokeWidth=".5" fill="none"/></pattern><clipPath id="art-clip"><rect width="800" height="560"/></clipPath><clipPath id="split-clip"><rect x={split} width={800-split} height="560"/></clipPath><clipPath id="split-input"><rect width={split} height="560"/></clipPath></defs>
 <g ref={art} data-testid="zoomport-world"><Glyph p={[0,0]}><text x="0" y="-10" className="artboard-label" fontSize="11" pointerEvents="none">01 · {p.scene.name}</text></Glyph><rect width="800" height="560" fill="#fff" className="artboard-paper"/>{p.grid&&<rect width="800" height="560" fill="url(#art-grid)" pointerEvents="none"/>}
 <g clipPath="url(#art-clip)">
 {input&&<g clipPath={p.view==="split"?"url(#split-input)":undefined}>{p.scene.source?<image {...imageBox} href={sourceUrl} opacity={p.view==="overlay"?.75:1} pointerEvents="none"/>:p.scene.shapes.filter(s=>!s.hidden).map(s=><path key={s.id} data-shape-id={s.id} d={s.d} transform={transform(s)} fill={p.view==="outline"?"none":s.fill} fillRule={s.winding} stroke={p.view==="outline"?"#71717a":s.stroke} strokeWidth={p.view==="outline"?1.2:s.strokeWidth} vectorEffect={p.view==="outline"?"non-scaling-stroke":undefined} opacity={p.view==="overlay"&&output?.8*s.opacity:s.opacity} pointerEvents={s.locked?"none":undefined} style={{cursor:editable&&!s.locked&&p.tool==="select"?"move":cursor}}/>)}</g>}
 {output&&<g clipPath={p.view==="split"?"url(#split-clip)":undefined} pointerEvents="none">{(p.view==="overlay"||p.view==="outline")&&previewPaths.length?previewPaths.map((v,i)=><path key={i} {...v} fill="none" stroke="#2563eb" strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeDasharray={p.view==="overlay"?"5 3":undefined}/>):p.view!=="outline"&&<image {...imageBox} href={previewUrl} opacity={p.view==="overlay"?.45:1}/>}</g>}
 {p.view==="split"&&output&&<><line x1={split} x2={split} y1="0" y2="560" stroke="#2563eb" strokeWidth="1.5" vectorEffect="non-scaling-stroke" pointerEvents="none"/><line data-split-handle="true" x1={split} x2={split} y1="0" y2="560" stroke="transparent" strokeWidth="16" vectorEffect="non-scaling-stroke" style={{cursor:"ew-resize"}} onPointerDown={e=>{e.stopPropagation();begin(e,undefined,{kind:"split"});}}/><Glyph p={[split,280]}><rect x="-8" y="-13" width="16" height="26" rx="4" fill="#2563eb" stroke="white" style={{cursor:"ew-resize"}} onPointerDown={e=>{e.stopPropagation();begin(e,undefined,{kind:"split"});}}/></Glyph></>}
 {draft&&<path d={draft.d} fill={draft.fill} stroke={draft.stroke==="none"?"#2563eb":draft.stroke} strokeWidth={draft.strokeWidth} opacity=".75" pointerEvents="none"/>}
 {pen.length>0&&<g stroke="#2563eb" fill="none"><path d={penPath(pen,false)} strokeWidth="1.5" vectorEffect="non-scaling-stroke" pointerEvents="none"/>{hover&&!gesture.current&&<path d={penPath([pen.at(-1)!,{p:hover}],false)} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}{pen.map((v,i)=><g key={i}>{v.out&&<line x1={v.p[0]} y1={v.p[1]} x2={v.out[0]} y2={v.out[1]} vectorEffect="non-scaling-stroke" pointerEvents="none"/>}<Glyph p={v.p}><rect x="-4" y="-4" width="8" height="8" fill="white" pointerEvents="none"/></Glyph></g>)}</g>}
 </g>{guides.map((v,i)=><line key={i} x1={v.axis===0?v.value:-10000} x2={v.axis===0?v.value:10000} y1={v.axis===1?v.value:-10000} y2={v.axis===1?v.value:10000} stroke="#ec4899" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>)}{selectOverlay}{directOverlay}{marquee&&<rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="#2563eb" fillOpacity=".1" stroke="#2563eb" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
 </g>{p.showRulers&&<Rulers camera={p.camera} size={size}/>}</svg>{editable&&p.tool==="direct"&&activeAnchor&&anchorItem&&p.selection.includes(anchorItem.id)&&<div className="anchor-toolbar" role="toolbar" aria-label="Anchor actions" onPointerDown={e=>e.stopPropagation()}><span>Anchor</span><button className="icon-button" title="Smooth anchor" aria-label="Smooth anchor" disabled={!anchorEditable} onClick={()=>changeAnchor("smooth")}><Waypoints size={14}/></button><button className="icon-button" title="Collapse handles" aria-label="Collapse handles" disabled={!anchorEditable} onClick={()=>changeAnchor("collapse")}><Square size={14}/></button><button className="icon-button" title="Remove anchor (Delete)" aria-label="Remove anchor" disabled={!anchorEditable} onClick={()=>changeAnchor("remove")}><Minus size={14}/></button></div>}</div>;
}
export function LabCanvas({a,b,setA,setB,mode,result,width,camera,space,touchEdit}:{a:Cubic;b:Cubic;setA:(a:Cubic)=>void;setB:(b:Cubic)=>void;mode:"curve"|"stroke"|"slice"|"research";result:any;width:number;camera:CameraController;space:boolean;touchEdit:boolean}){
 const host=useRef<HTMLDivElement>(null),world=useRef<SVGGElement>(null),drag=useRef<{which:"a"|"b";i:number;id:number;original:Cubic}|null>(null);
 const size=useViewport(camera,host,world,{pan:space,touchEdit,editing:()=>!!drag.current});
 function down(e:PE,which:"a"|"b",i:number){if(navigationOwns(e,space,touchEdit)||e.button!==0)return;e.stopPropagation();host.current?.focus({preventScroll:true});camera.stop();drag.current={which,i,id:e.pointerId,original:which==="a"?a:b};host.current?.setPointerCapture(e.pointerId);}
 function move(e:PE){const d=drag.current;if(!d||d.id!==e.pointerId)return;const q=clientToWorld(camera,host.current!,e),next=d.original.map((p,i)=>i===d.i?[Math.round(q.x),Math.round(q.y)]as Point:p)as unknown as Cubic;(d.which==="a"?setA:setB)(next);}
 const end=(e:PE)=>{if(drag.current?.id!==e.pointerId)return;move(e);drag.current=null;};
 const cancel=()=>{const d=drag.current;if(d){drag.current=null;(d.which==="a"?setA:setB)(d.original);}};
 useEffect(()=>{window.addEventListener("blur",cancel);return()=>window.removeEventListener("blur",cancel);});
 const showB=mode!=="stroke";
 return <div ref={host} className="canvas-host lab-stage" data-testid="lab-viewport" data-zoomport="true" tabIndex={0} aria-label="Geometry laboratory canvas" onPointerMove={move} onPointerUp={end} onPointerCancel={cancel} onLostPointerCapture={cancel}><svg width={size.width} height={size.height} className="editor-canvas lab-artboard"><g ref={world} data-testid="zoomport-world"><rect width="800" height="560" fill="white" className="artboard-paper"/>
 {mode==="slice"&&<rect x="230" y="150" width="340" height="260" fill="#c5ed45" opacity=".55"/>}
 {mode==="stroke"&&result?.contours?.map((c:Cubic[],i:number)=><path key={i} d={c.map((v,j)=>j===0?cubicD(v):"C"+v.slice(1).map(p=>p.join(" ")).join(" ")).join("")+"Z"} fill="#c5ed45" stroke="#6b8a16" strokeWidth="1"/>)}
 {mode==="slice"&&result?.regions?.map((r:any,i:number)=><path key={i} d={r.contours.map((c:number[][])=>"M"+c.map(p=>p.map(v=>v*result.grid_size).join(" ")).join("L")+"Z").join(" ")} fill={i%2?"#c5ed45":"#29292d"} fillOpacity=".75"/>)}
 <path d={cubicD(a)} fill="none" stroke="#252528" strokeWidth={mode==="stroke"?1.5:3}/>{showB&&<path d={cubicD(b)} fill="none" stroke="#8bb91d" strokeWidth="3"/>}
 {([["a",a],...(showB?[["b",b]]:[])]as ["a"|"b",Cubic][]).map(([which,c])=><g key={which} stroke="#2563eb" fill="#fff"><path d={"M"+c[0].join(" ")+"L"+c[1].join(" ")+"M"+c[2].join(" ")+"L"+c[3].join(" ")} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" fill="none"/>{c.map((p,i)=><Glyph key={i} p={p}><circle data-lab-handle={which+i} r={i===0||i===3?5:4} style={{cursor:"grab"}} onPointerDown={e=>down(e,which,i)}/></Glyph>)}</g>)}
 {mode==="curve"&&result?.contacts?.map((c:any,i:number)=><Glyph key={i} p={c.point}><circle r="6" fill="#2563eb" stroke="white" strokeWidth="2"/><text x="10" y="-10" fill="#2563eb" fontSize="12">C{i+1}</text></Glyph>)}
 {mode==="stroke"&&<text x="24" y="32" fontSize="12" fill="#71717a">Width {width}</text>}</g></svg></div>;
}
