import {useLayoutEffect,useMemo,useRef,useState} from "react";
import {SVGPathData} from "svg-pathdata";
import type {SVGCommand} from "svg-pathdata";
import type {PointerEvent as PE} from "react";
import {rect,ellipse,shape,transform,svgDoc,svgView,stageSvg,cubicD,type Shape,type Scene,type Cubic,type Point} from "./model";
export type Tool="select"|"direct"|"rectangle"|"ellipse"|"line"|"pen"|"hand";
export type View="input"|"overlay"|"result"|"split"|"outline";
export type Camera={x:number;y:number;zoom:number};
type Props={scene:Scene;selection:string[];setSelection:(ids:string[])=>void;tool:Tool;view:View;resultSvg?:string;camera:Camera;setCamera:(c:Camera)=>void;onPreview:(scene:Scene)=>void;onCommit:(scene:Scene,before?:Scene)=>void;onTool:(t:Tool)=>void;grid:boolean;showRulers:boolean;snap:boolean;space:boolean;onZoom:(n:number)=>void;};
const snapTo=(v:number,s:boolean)=>s?Math.round(v/10)*10:v;
type Gesture={kind:"move"|"pan"|"draw"|"marquee"|"scale"|"rotate"|"anchor";start:Point;original:Scene;ids:string[];camera:Camera;handle?:Point;id?:string;screen?:Point;commands?:SVGCommand[];commandIndex?:number;coordinate?:""|"1"|"2";matrix?:DOMMatrix};
function editableCommands(d:string):SVGCommand[]{try{const commands=new SVGPathData(d).toAbs().normalizeHVZ(true,true,false).normalizeST().qtToC().aToC().commands;return commands.length<=256?commands:[];}catch{return [];}}
function bounds(s:Shape,el:SVGPathElement|null):{x:number;y:number;w:number;h:number}|null{
 if(!el)return null;try{const b=el.getBBox();return{x:b.x,y:b.y,w:b.width,h:b.height};}catch{return null;}
}
export function Canvas(p:Props){
 const host=useRef<HTMLDivElement>(null),svg=useRef<SVGSVGElement>(null),art=useRef<SVGGElement>(null),paths=useRef(new Map<string,SVGPathElement>()),gesture=useRef<Gesture|null>(null),latest=useRef(p.scene);
 const [size,setSize]=useState({w:900,h:650}),[draft,setDraft]=useState<Shape|null>(null),[marquee,setMarquee]=useState<{x:number;y:number;w:number;h:number}|null>(null),[boxes,setBoxes]=useState<Record<string,{x:number;y:number;w:number;h:number}>>({}),[pen,setPen]=useState<Point[]>([]);
 latest.current=p.scene;
 useLayoutEffect(()=>{const el=host.current;if(!el)return;const ro=new ResizeObserver(([r])=>setSize({w:r.contentRect.width,h:r.contentRect.height}));ro.observe(el);return()=>ro.disconnect();},[]);
 useLayoutEffect(()=>{const next:typeof boxes={};for(const s of p.scene.shapes){if(p.selection.includes(s.id)){const b=bounds(s,paths.current.get(s.id)??null);if(b)next[s.id]=b;}}setBoxes(next);},[p.scene,p.selection,p.view]);
 const fit=Math.max(.08,Math.min((size.w-80)/800,(size.h-108)/560));
 const scale=fit*p.camera.zoom, tx=(size.w-800*scale)/2+p.camera.x,ty=(size.h-560*scale)/2+p.camera.y;
 const pos=(e:{clientX:number;clientY:number}):Point=>{const m=art.current?.getScreenCTM();if(!m)return[0,0];const q=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());return[q.x,q.y];};
 const screen=(e:{clientX:number;clientY:number}):Point=>[e.clientX,e.clientY];
 const capture=(e:PE)=>svg.current?.setPointerCapture(e.pointerId);
 const beginAnchor=(e:PE,s:Shape,commands:SVGCommand[],index:number,coordinate:""|"1"|"2")=>{e.stopPropagation();if(s.locked)return;const matrix=paths.current.get(s.id)?.getScreenCTM();if(!matrix)return;gesture.current={kind:"anchor",start:pos(e),original:p.scene,ids:[s.id],camera:p.camera,id:s.id,commands,commandIndex:index,coordinate,matrix:matrix.inverse()};capture(e);};
 const begin=(e:PE,id?:string,kind?:"scale"|"rotate",handle?:Point)=>{
  if(e.button!==0&&e.button!==1)return;e.stopPropagation();const q=pos(e),s=screen(e);
  if(p.space||p.tool==="hand"||e.button===1){gesture.current={kind:"pan",start:q,screen:s,original:p.scene,ids:[],camera:p.camera};capture(e);return;}
  if(kind&&id){gesture.current={kind,start:q,original:p.scene,ids:[id],camera:p.camera,handle,id};capture(e);return;}
  if(p.tool==="pen"){const next:[number,number]=[snapTo(q[0],p.snap),snapTo(q[1],p.snap)];setPen(a=>[...a,next]);return;}
  if(["rectangle","ellipse","line"].includes(p.tool)){gesture.current={kind:"draw",start:[snapTo(q[0],p.snap),snapTo(q[1],p.snap)],original:p.scene,ids:[],camera:p.camera};capture(e);return;}
  if(id){const item=p.scene.shapes.find(s=>s.id===id);if(!item||item.locked)return;const toggle=e.shiftKey||e.ctrlKey||e.metaKey;
   const ids=toggle?(p.selection.includes(id)?p.selection.filter(i=>i!==id):[...p.selection,id]):p.selection.includes(id)?p.selection:[id];
   p.setSelection(ids);if(ids.includes(id)){gesture.current={kind:"move",start:q,original:p.scene,ids,camera:p.camera};capture(e);}return;
  }
  if(!e.shiftKey)p.setSelection([]);gesture.current={kind:"marquee",start:q,original:p.scene,ids:e.shiftKey?p.selection:[],camera:p.camera};capture(e);
 };
 const move=(e:PE)=>{const g=gesture.current;if(!g)return;const q=pos(e),dx=q[0]-g.start[0],dy=q[1]-g.start[1];
  if(g.kind==="pan"){p.setCamera({...g.camera,x:g.camera.x+e.clientX-g.screen![0],y:g.camera.y+e.clientY-g.screen![1]});return;}
  if(g.kind==="anchor"&&g.commands&&g.matrix&&g.commandIndex!==undefined){const q=new DOMPoint(e.clientX,e.clientY).matrixTransform(g.matrix);const commands=g.commands.map(c=>({...c}));const cmd=commands[g.commandIndex] as unknown as Record<string,number>;cmd["x"+g.coordinate]=snapTo(q.x,p.snap);cmd["y"+g.coordinate]=snapTo(q.y,p.snap);const next={...g.original,shapes:g.original.shapes.map(s=>s.id===g.id?{...s,d:SVGPathData.encode(commands)}:s)};latest.current=next;p.onPreview(next);return;}
  if(g.kind==="move"){const deltaX=snapTo(dx,p.snap),deltaY=snapTo(dy,p.snap);p.onPreview({...g.original,shapes:g.original.shapes.map(s=>g.ids.includes(s.id)&&!s.locked?{...s,x:s.x+deltaX,y:s.y+deltaY}:s)});return;}
  if(g.kind==="scale"||g.kind==="rotate"){const item=g.original.shapes.find(s=>s.id===g.id);if(!item||!g.handle)return;
   const [cx,cy]=g.handle;let patch:Partial<Shape>;
   if(g.kind==="rotate"){const a=Math.atan2(g.start[1]-cy,g.start[0]-cx),b=Math.atan2(q[1]-cy,q[0]-cx);const d=b-a,cos=Math.cos(d),sin=Math.sin(d),x=item.x-cx,y=item.y-cy;patch={angle:item.angle+d*180/Math.PI,x:cx+cos*x-sin*y,y:cy+sin*x+cos*y};}
   else{const a=Math.hypot(g.start[0]-cx,g.start[1]-cy),b=Math.hypot(q[0]-cx,q[1]-cy),ratio=Math.max(.03,Math.min(20,b/Math.max(a,.01)));patch={sx:item.sx*ratio,sy:item.sy*ratio,x:cx+(item.x-cx)*ratio,y:cy+(item.y-cy)*ratio};}
   p.onPreview({...g.original,shapes:g.original.shapes.map(s=>s.id===g.id?{...s,...patch}:s)});return;
  }
  const x=Math.min(g.start[0],q[0]),y=Math.min(g.start[1],q[1]),w=Math.abs(q[0]-g.start[0]),h=Math.abs(q[1]-g.start[1]);
  if(g.kind==="marquee"){setMarquee({x,y,w,h});return;}
  if(g.kind==="draw"){const end:Point=[snapTo(q[0],p.snap),snapTo(q[1],p.snap)];const X=Math.min(g.start[0],end[0]),Y=Math.min(g.start[1],end[1]),W=Math.max(.1,Math.abs(end[0]-g.start[0])),H=Math.max(.1,Math.abs(end[1]-g.start[1]));
   const d=p.tool==="ellipse"?ellipse(X+W/2,Y+H/2,W/2,H/2):p.tool==="line"?`M${g.start[0]} ${g.start[1]}L${end[0]} ${end[1]}`:rect(X,Y,W,H);
   setDraft(shape(p.tool==="ellipse"?"Ellipse":p.tool==="line"?"Line":"Rectangle",d,p.tool==="line"?"none":"#c5ed45",p.tool==="line"?{stroke:"#29292d",strokeWidth:4}:{}));
  }
 };
 const end=(e:PE)=>{const g=gesture.current;gesture.current=null;if(!g)return;
  if(svg.current?.hasPointerCapture(e.pointerId))svg.current.releasePointerCapture(e.pointerId);
  if(g.kind==="move"||g.kind==="scale"||g.kind==="rotate"||g.kind==="anchor")p.onCommit(latest.current,g.original);
  if(g.kind==="draw"&&draft){p.onCommit({...g.original,shapes:[...g.original.shapes,draft]});p.setSelection([draft.id]);p.onTool("select");}
  if(g.kind==="marquee"&&marquee){const m=marquee;const ids=p.scene.shapes.filter(s=>{if(s.hidden||s.locked)return false;const el=paths.current.get(s.id);const matrix=el?.getCTM(),root=art.current?.getCTM();if(!el||!matrix||!root)return false;const b=el.getBBox(),t=root.inverse().multiply(matrix);const points=[[b.x,b.y],[b.x+b.width,b.y],[b.x+b.width,b.y+b.height],[b.x,b.y+b.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(t));const minX=Math.min(...points.map(v=>v.x)),maxX=Math.max(...points.map(v=>v.x)),minY=Math.min(...points.map(v=>v.y)),maxY=Math.max(...points.map(v=>v.y));return maxX>=m.x&&minX<=m.x+m.w&&maxY>=m.y&&minY<=m.y+m.h;}).map(s=>s.id);p.setSelection([...new Set([...g.ids,...ids])]);}
  setDraft(null);setMarquee(null);
 };
 const cancel=()=>{const g=gesture.current;gesture.current=null;if(g&&["move","scale","rotate","anchor"].includes(g.kind))p.onPreview(g.original);setDraft(null);setMarquee(null);};
 const finishPen=()=>{if(pen.length<2){setPen([]);return;}const s=shape("Path",`M${pen.map(v=>v.join(" ")).join("L")}Z`,"#c5ed45");p.onCommit({...p.scene,shapes:[...p.scene.shapes,s]});p.setSelection([s.id]);setPen([]);p.onTool("select");};
 useLayoutEffect(()=>{if(p.tool!=="pen")setPen([]);},[p.tool]);
 const input=p.view!=="result",output=p.view!=="input"&&!!p.resultSvg;
 const previewPaths=useMemo(()=>{if(!p.resultSvg)return [];const doc=new DOMParser().parseFromString(p.resultSvg,"image/svg+xml");if(doc.querySelector("defs,g,svg svg"))return [];return Array.from(doc.querySelectorAll("path"),el=>({d:el.getAttribute("d")??"",transform:el.getAttribute("transform")??undefined}));},[p.resultSvg]);
 const normalizedPreview=useMemo(()=>p.resultSvg?svgView(stageSvg(p.resultSvg)):"",[p.resultSvg]);
 const sourcePreview=useMemo(()=>p.scene.source?svgView(p.scene.source):"",[p.scene.source]);
 const editable=input&&!p.scene.source&&p.view!=="split";
 const cursor=p.space||p.tool==="hand"?"grab":p.tool==="select"||p.tool==="direct"?"default":"crosshair";
 const drawShapes=(outline=false,ghost=false)=>p.scene.shapes.filter(s=>!s.hidden).map(s=><g key={s.id} transform={transform(s)} opacity={ghost?.8*s.opacity:s.opacity}><path ref={el=>{if(el)paths.current.set(s.id,el);else paths.current.delete(s.id);}} d={s.d} fill={outline?"none":s.fill} fillRule={s.winding} stroke={outline?"#71717a":s.stroke} strokeWidth={outline?1.3/scale:s.strokeWidth} onPointerDown={e=>editable&&begin(e,s.id)} style={{cursor:editable&&!s.locked?(p.tool==="select"?"move":cursor):cursor}}/>{editable&&p.selection.includes(s.id)&&!s.locked&&p.tool==="direct"&&(()=>{const commands=editableCommands(s.d),r=3.4/scale/Math.max(Math.abs(s.sx),Math.abs(s.sy),.01);let prior:Point|undefined;return <g stroke="#2563eb" strokeWidth={1/scale} fill="#fff">{commands.map((command,i)=>{const c=command as unknown as Record<string,number>;if(!("x" in c&&"y" in c))return null;const previous=prior;prior=[c.x,c.y];return <g key={i}>{previous&&"x1" in c&&<line x1={previous[0]} y1={previous[1]} x2={c.x1} y2={c.y1} pointerEvents="none"/>}{"x2" in c&&<line x1={c.x} y1={c.y} x2={c.x2} y2={c.y2} pointerEvents="none"/>}{(["","1","2"] as const).filter(k=>("x"+k) in c&&("y"+k) in c).map(k=>k===""?<rect key={k} data-anchor="true" x={c.x-r} y={c.y-r} width={2*r} height={2*r} onPointerDown={e=>beginAnchor(e,s,commands,i,k)} style={{cursor:"crosshair"}}/>:<circle key={k} cx={c["x"+k]} cy={c["y"+k]} r={r*.8} onPointerDown={e=>beginAnchor(e,s,commands,i,k)} style={{cursor:"crosshair"}}/>)}</g>;})}</g>;})()}{editable&&p.selection.includes(s.id)&&!s.locked&&p.tool!=="direct"&&boxes[s.id]&&(()=>{const b=boxes[s.id],r=4/scale/Math.max(Math.abs(s.sx),Math.abs(s.sy),.01),m=art.current?.getCTM(),el=paths.current.get(s.id),ctm=el?.getCTM();const center=m&&ctm?new DOMPoint(b.x+b.w/2,b.y+b.h/2).matrixTransform(m.inverse().multiply(ctm)):new DOMPoint(s.x+b.x+b.w/2,s.y+b.y+b.h/2);return <g fill="#fff" stroke="#2563eb" strokeWidth={1/scale} vectorEffect="non-scaling-stroke"><rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" pointerEvents="none" vectorEffect="non-scaling-stroke"/>{[[b.x,b.y],[b.x+b.w,b.y],[b.x+b.w,b.y+b.h],[b.x,b.y+b.h]].map(([x,y],i)=><rect key={i} x={x-r} y={y-r} width={2*r} height={2*r} style={{cursor:"nwse-resize"}} onPointerDown={e=>begin(e,s.id,"scale",[center.x,center.y])}/>)}
 <line x1={b.x+b.w/2} y1={b.y} x2={b.x+b.w/2} y2={b.y-18/scale} pointerEvents="none"/><circle cx={b.x+b.w/2} cy={b.y-18/scale} r={r} style={{cursor:"crosshair"}} onPointerDown={e=>begin(e,s.id,"rotate",[center.x,center.y])}/></g>;})()}</g>);
 return <div ref={host} className="canvas-host" data-testid="canvas-host">
 <svg ref={svg} className="editor-canvas" width={size.w} height={size.h} style={{cursor}} onPointerDown={e=>begin(e)} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel} onDoubleClick={()=>p.tool==="pen"&&finishPen()} onWheel={e=>{const factor=Math.exp(-e.deltaY*.0016);const next=Math.max(.15,Math.min(8,p.camera.zoom*factor));const box=svg.current!.getBoundingClientRect(),x=e.clientX-box.left-size.w/2,y=e.clientY-box.top-size.h/2,ratio=next/p.camera.zoom;p.setCamera({zoom:next,x:x-(x-p.camera.x)*ratio,y:y-(y-p.camera.y)*ratio});}}>
 <defs><pattern id="art-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" stroke="#e5e7eb" strokeWidth=".5" fill="none"/></pattern><clipPath id="art-clip"><rect width="800" height="560"/></clipPath><clipPath id="split-clip"><rect x="400" width="400" height="560"/></clipPath><clipPath id="split-input"><rect width="400" height="560"/></clipPath></defs>
 <g ref={art} transform={`translate(${tx} ${ty}) scale(${scale})`}>
 <text x="0" y={-10/scale} className="artboard-label" fontSize={11/scale}>01 · {p.scene.name}</text>
 <rect width="800" height="560" fill="#fff" className="artboard-paper"/>
 {p.grid&&<rect width="800" height="560" fill="url(#art-grid)" pointerEvents="none"/>}
 <g clipPath="url(#art-clip)">
 {input&&<g clipPath={p.view==="split"?"url(#split-input)":undefined}>{p.scene.source?<image width="800" height="560" href={sourcePreview} opacity={p.view==="overlay"?.75:1} pointerEvents="none"/>:drawShapes(p.view==="outline",p.view==="overlay"&&!!p.resultSvg)}</g>}
 {output&&<g clipPath={p.view==="split"?"url(#split-clip)":undefined} pointerEvents="none">{(p.view==="overlay"||p.view==="outline")&&previewPaths.length?previewPaths.map((path,i)=><path key={i} {...path} fill="none" stroke="#2563eb" strokeWidth={1.7/scale} strokeDasharray={p.view==="overlay"?String(5/scale)+" "+String(3/scale):undefined}/>):p.view!=="outline"&&<image width="800" height="560" href={normalizedPreview} opacity={p.view==="overlay"?.45:1}/>}</g>}
 {p.view==="split"&&output&&<line x1="400" x2="400" y1="0" y2="560" stroke="#2563eb" strokeWidth={1/scale}/>}
 {draft&&<path d={draft.d} fill={draft.fill} stroke={draft.stroke==="none"?"#2563eb":draft.stroke} strokeWidth={draft.strokeWidth} opacity=".75" pointerEvents="none"/>}
 {pen.length>0&&<><polyline points={pen.map(v=>v.join(",")).join(" ")} fill="none" stroke="#2563eb" strokeWidth={1/scale}/>{pen.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={3/scale} fill="white" stroke="#2563eb" onPointerDown={e=>{if(i===0&&pen.length>2){e.stopPropagation();finishPen();}}}/>)}</>}
 {marquee&&<rect {...marquee} width={marquee.w} height={marquee.h} fill="#2563eb" fillOpacity=".12" stroke="#2563eb" strokeWidth={1/scale}/>}
 </g></g>
 {p.showRulers&&<g className="rulers" pointerEvents="none"><rect width={size.w} height="19"/><rect width="20" height={size.h}/>{Array.from({length:Math.ceil(size.w/50)},(_,i)=><g key={i}><path d={`M${i*50} 14v5`}/><text x={i*50+3} y="11">{Math.round((i*50-tx)/scale)}</text></g>)}{Array.from({length:Math.ceil(size.h/50)},(_,i)=><g key={i}><path d={`M15 ${i*50}h5`}/><text x="3" y={i*50+10} transform={`rotate(-90 8 ${i*50+10})`}>{Math.round((i*50-ty)/scale)}</text></g>)}</g>}
 </svg>
 </div>;
}
export function LabCanvas({a,b,setA,setB,mode,result,width}:{a:Cubic;b:Cubic;setA:(a:Cubic)=>void;setB:(b:Cubic)=>void;mode:"curve"|"stroke"|"slice"|"research";result:any;width:number}){
 const ref=useRef<SVGSVGElement>(null),drag=useRef<{which:"a"|"b";i:number}|null>(null);
 function down(e:PE,which:"a"|"b",i:number){e.stopPropagation();drag.current={which,i};ref.current?.setPointerCapture(e.pointerId);}
 function move(e:PE){const d=drag.current,m=ref.current?.getScreenCTM();if(!d||!m)return;const q=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse()),src=d.which==="a"?a:b;const next=src.map((p,i)=>i===d.i?[Math.round(q.x),Math.round(q.y)] as Point:p) as unknown as Cubic;(d.which==="a"?setA:setB)(next);}
 const showB=mode!=="stroke";
 return <div className="lab-stage"><svg ref={ref} viewBox="0 0 800 560" onPointerMove={move} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null} className="lab-artboard">
 {mode==="slice"&&<rect x="230" y="150" width="340" height="260" fill="#c5ed45" opacity=".55"/>}
 {mode==="stroke"&&result?.contours?.map((c:Cubic[],i:number)=><path key={i} d={c.map((v,j)=>j===0?cubicD(v):"C"+v.slice(1).map(p=>p.join(" ")).join(" ")).join("")+"Z"} fill="#c5ed45" stroke="#6b8a16" strokeWidth="1"/>)}
 {mode==="slice"&&result?.regions?.map((r:any,i:number)=><path key={i} d={r.contours.map((c:number[][])=>"M"+c.map(p=>p.map(v=>v*result.grid_size).join(" ")).join("L")+"Z").join(" ")} fill={i%2?"#c5ed45":"#29292d"} fillOpacity=".75"/>)}
 <path d={cubicD(a)} fill="none" stroke="#252528" strokeWidth={mode==="stroke"?1.5:3}/>
 {showB&&<path d={cubicD(b)} fill="none" stroke="#8bb91d" strokeWidth="3"/>}
 {([["a",a],...(showB?[["b",b]]:[])] as ["a"|"b",Cubic][]).map(([which,c])=><g key={which} stroke="#2563eb" fill="#fff"><path d={`M${c[0].join(" ")}L${c[1].join(" ")}M${c[2].join(" ")}L${c[3].join(" ")}`} strokeDasharray="4 3" fill="none"/>{c.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i===0||i===3?5:4} style={{cursor:"grab"}} onPointerDown={e=>down(e,which,i)}/>)}</g>)}
 {mode==="curve"&&result?.contacts?.map((c:any,i:number)=><g key={i}><circle cx={c.point[0]} cy={c.point[1]} r="6" fill="#2563eb" stroke="white" strokeWidth="2"/><text x={c.point[0]+10} y={c.point[1]-10} fill="#2563eb" fontSize="12">C{i+1}</text></g>)}
 {mode==="stroke"&&<text x="24" y="32" fontSize="12" fill="#71717a">Width {width}</text>}
 </svg></div>;
}
