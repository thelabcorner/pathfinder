import {SVGPathData} from "svg-pathdata";
import {shape,rect,ellipse,affineParts,type Scene,type Shape} from "./model";
const NS="http://www.w3.org/2000/svg";
const LIMIT=2*1024*1024;
const NUMBER=/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g;
export function parseSvg(xml:string):XMLDocument{
 if(new TextEncoder().encode(xml).length>LIMIT)throw Error("SVG exceeds the 2 MiB input limit.");
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error("SVG document types and entities are not supported.");
 const doc=new DOMParser().parseFromString(xml,"image/svg+xml");
 if(doc.documentElement.localName!=="svg"||doc.documentElement.namespaceURI!==NS||doc.querySelector("parsererror"))throw Error("Invalid SVG document.");
 const stack:[Element,number][]=[[doc.documentElement,0]];let count=0;
 while(stack.length){const [el,depth]=stack.pop()!;if(++count>4096||depth>64)throw Error("SVG document exceeds the element or nesting budget.");for(const child of Array.from(el.children))stack.push([child,depth+1]);}
 return doc;
}
export function numbers(text:string):number[]{
 const values=Array.from(text.matchAll(NUMBER),m=>Number(m[0]));
 if(text.replace(NUMBER,"").replace(/[\s,]/g,"")||values.some(v=>!Number.isFinite(v)||Math.abs(v)>1e7))throw Error("Invalid SVG numeric value.");
 return values;
}
function scalar(text:string|null,defaultValue=0):number{
 if(text===null)return defaultValue;
 if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?(?:px)?$/.test(text.trim()))throw Error("Relative or unsupported SVG units.");
 const n=Number(text.trim().replace(/px$/,""));if(!Number.isFinite(n)||Math.abs(n)>1e7)throw Error("SVG coordinate exceeds limits.");return n;
}
export function transformMatrix(text:string|null):DOMMatrix{
 const m=new DOMMatrix();if(!text?.trim())return m;
 const re=/([a-zA-Z]+)\s*\(([^()]*)\)/g;let end=0;
 for(const match of text.matchAll(re)){
  if(text.slice(end,match.index).replace(/[\s,]/g,""))throw Error("Invalid SVG transform.");
  end=match.index!+match[0].length;const a=numbers(match[2]);let t:DOMMatrix;
  switch(match[1]){
   case "matrix":if(a.length!==6)throw Error("Invalid matrix.");t=new DOMMatrix(a);break;
   case "translate":if(a.length<1||a.length>2)throw Error("Invalid translate.");t=new DOMMatrix().translate(a[0],a[1]??0);break;
   case "scale":if(a.length<1||a.length>2)throw Error("Invalid scale.");t=new DOMMatrix().scale(a[0],a[1]??a[0]);break;
   case "rotate":if(a.length!==1&&a.length!==3)throw Error("Invalid rotate.");t=new DOMMatrix().translate(a[1]??0,a[2]??0).rotate(a[0]).translate(-(a[1]??0),-(a[2]??0));break;
   case "skewX":case "skewY":if(a.length!==1)throw Error("Invalid skew.");t=match[1]==="skewX"?new DOMMatrix().skewX(a[0]):new DOMMatrix().skewY(a[0]);break;
   default:throw Error("Unsupported SVG transform.");
  }m.multiplySelf(t);
 }
 if(!end||text.slice(end).replace(/[\s,]/g,""))throw Error("Invalid SVG transform.");
 if(![m.a,m.b,m.c,m.d,m.e,m.f].every(v=>Number.isFinite(v)&&Math.abs(v)<1e8))throw Error("SVG transform exceeds limits.");return m;
}
// A common viewport for input and WASM output. Keep the document's original
// intrinsic viewport (including percentage geometry), then scale it as a whole.
// Unknown intrinsic sizes stay in source mode with an explicit 800x560 viewport.
export type SvgFrame={width:number;height:number;scale:number;x:number;y:number};
function lengthPx(s:string|null):number|undefined{
 if(!s)return;const m=s.trim().match(/^(\d+(?:\.\d*)?|\.\d+)(px|in|cm|mm|pt|pc|Q)?$/i);if(!m)return;
 const unit=(m[2]??"px").toLowerCase(),f:Record<string,number>={px:1,in:96,cm:96/2.54,mm:96/25.4,pt:96/72,pc:16,q:96/101.6};
 const n=Number(m[1])*f[unit];return n>0&&n<=1e6?n:undefined;
}
export function svgFrame(root:Element):SvgFrame{
 let w=lengthPx(root.getAttribute("width")),h=lengthPx(root.getAttribute("height"));let vb:number[]=[];
 try{vb=numbers(root.getAttribute("viewBox")??"");}catch{}
 const ratio=vb.length===4&&vb[2]>0&&vb[3]>0?vb[2]/vb[3]:undefined;
 if(w&&!h)h=ratio?w/ratio:150;if(h&&!w)w=ratio?h*ratio:300;
 w=w??(ratio?vb[2]:800);h=h??(ratio?vb[3]:560);
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0||w>1e6||h>1e6)throw Error("SVG viewport exceeds supported dimensions.");
 const scale=Math.min(800/w,560/h);
 return{width:w,height:h,scale,x:(800-w*scale)/2,y:(560-h*scale)/2};
}
type Paint={fill:string;stroke:string;strokeWidth:number;winding:"nonzero"|"evenodd"};
const defaults:Paint={fill:"#000000",stroke:"none",strokeWidth:1,winding:"nonzero"};
const geometry:Record<string,string[]>={path:["d"],rect:["x","y","width","height","rx","ry"],circle:["cx","cy","r"],ellipse:["cx","cy","rx","ry"],line:["x1","y1","x2","y2"],polygon:["points"],polyline:["points"]};
const presentations=new Set(["fill","stroke","stroke-width","fill-rule","opacity"]);
const common=new Set(["id","transform","fill","stroke","stroke-width","fill-rule","opacity","style"]);
function color(v:string):string{
 const value=v.trim().toLowerCase();if(value==="none")return value;
 if(/url\(|var\(|currentcolor|inherit|context-|transparent/i.test(value)||!CSS.supports("color",value))throw Error("Non-solid paint requires source editing.");
 // Canonicalize named and functional opaque colors; alpha is not silently lost.
 const ctx=document.createElement("canvas").getContext("2d");if(!ctx)throw Error("Color conversion unavailable.");ctx.fillStyle=value;const out=ctx.fillStyle;
 if(!/^#[0-9a-f]{6}$/i.test(out))throw Error("Translucent or wide-gamut paint requires source editing.");return out;
}
function attributes(el:Element,root:boolean){
 const allowed=new Set([...common,...(geometry[el.localName]??[]),...(root?["width","height","viewBox","preserveAspectRatio","version","x","y"]:[])]);
 for(const a of Array.from(el.attributes)){
  if(a.namespaceURI==="http://www.w3.org/2000/xmlns/")continue;
  if(a.namespaceURI||!allowed.has(a.name))throw Error("Unsupported attribute "+a.name+" on <"+el.localName+">.");
 }
 const attrs=new Map(Array.from(el.attributes,a=>[a.name,a.value]));
 if(attrs.has("style"))for(const raw of attrs.get("style")!.split(";")){if(!raw.trim())continue;const i=raw.indexOf(":");const k=raw.slice(0,i).trim(),v=raw.slice(i+1).trim();if(i<1||!presentations.has(k)||v.includes("!"))throw Error("Unsupported inline CSS: "+k);attrs.set(k,v);}
 return attrs;
}
function paint(attrs:Map<string,string>,parent:Paint):Paint{
 const result={...parent};
 if(attrs.has("fill"))result.fill=color(attrs.get("fill")!);
 if(attrs.has("stroke"))result.stroke=color(attrs.get("stroke")!);
 if(attrs.has("stroke-width")){result.strokeWidth=scalar(attrs.get("stroke-width")!);if(result.strokeWidth<0||result.strokeWidth>500)throw Error("Stroke width outside editor range.");}
 if(attrs.has("fill-rule")){const v=attrs.get("fill-rule");if(v!=="nonzero"&&v!=="evenodd")throw Error("Invalid fill rule.");result.winding=v;}
 return result;
}
function pathFor(el:Element):string{
 const n=(k:string,d=0)=>scalar(el.getAttribute(k),d);
 switch(el.localName){
  case "path":return el.getAttribute("d")??"";
  case "rect":{const x=n("x"),y=n("y"),w=n("width"),h=n("height");if(w<=0||h<=0)throw Error("Empty rectangle.");if(n("rx")||n("ry")){let rx=n("rx",n("ry")),ry=n("ry",rx);rx=Math.max(0,Math.min(w/2,rx));ry=Math.max(0,Math.min(h/2,ry));return "M"+(x+rx)+" "+y+"H"+(x+w-rx)+"A"+rx+" "+ry+" 0 0 1 "+(x+w)+" "+(y+ry)+"V"+(y+h-ry)+"A"+rx+" "+ry+" 0 0 1 "+(x+w-rx)+" "+(y+h)+"H"+(x+rx)+"A"+rx+" "+ry+" 0 0 1 "+x+" "+(y+h-ry)+"V"+(y+ry)+"A"+rx+" "+ry+" 0 0 1 "+(x+rx)+" "+y+"Z";}return rect(x,y,w,h);}
  case "circle":case "ellipse":{const rx=el.localName==="circle"?n("r"):n("rx"),ry=el.localName==="circle"?rx:n("ry");if(rx<=0||ry<=0)throw Error("Empty ellipse.");return ellipse(n("cx"),n("cy"),rx,ry);}
  case "line":return "M"+n("x1")+" "+n("y1")+"L"+n("x2")+" "+n("y2");
  case "polygon":case "polyline":{const a=numbers(el.getAttribute("points")??"");if(a.length<4||a.length%2)throw Error("Invalid points.");return "M"+a.join(" ")+(el.localName==="polygon"?"Z":"");}
  default:throw Error("Unsupported editable element <"+el.localName+">.");
 }
}
function viewportMatrix(root:Element,f:SvgFrame):DOMMatrix{
 const vb=numbers(root.getAttribute("viewBox")??"");
 if(!vb.length)return new DOMMatrix().translate(f.x,f.y).scale(f.scale);
 if(vb.length!==4||vb[2]<=0||vb[3]<=0)throw Error("Invalid SVG viewBox.");
 const [x,y,w,h]=vb,par=(root.getAttribute("preserveAspectRatio")??"xMidYMid meet").trim().split(/\s+/);
 let sx=f.width/w,sy=f.height/h,dx=0,dy=0;
 if(par[0]!=="none"){
  if(!/^x(Min|Mid|Max)Y(Min|Mid|Max)$/.test(par[0])||par[1]&&par[1]!=="meet")throw Error("Clipped SVG viewport requires source editing.");
  sx=sy=Math.min(sx,sy);dx=(f.width-w*sx)*(par[0].startsWith("xMin")?0:par[0].startsWith("xMid")?.5:1);dy=(f.height-h*sy)*(par[0].endsWith("YMin")?0:par[0].endsWith("YMid")?.5:1);
 }
 return new DOMMatrix().translate(f.x+dx*f.scale,f.y+dy*f.scale).scale(sx*f.scale,sy*f.scale).translate(-x,-y);
}
export function editableSvg(xml:string,name:string):Scene{
 const doc=parseSvg(xml),root=doc.documentElement,out:Shape[]=[];const f=svgFrame(root);
 // Converted documents flatten grouping and preserve positive-determinant affine transforms.
 // No partial conversion: unsupported source remains fully intact.
 function visit(el:Element,m:DOMMatrix,parent:Paint,isRoot=false){
  if(el.namespaceURI!==NS)throw Error("Foreign XML requires source editing.");
  if(["title","desc","metadata"].includes(el.localName))return;
  const attrs=attributes(el,isRoot),style=paint(attrs,parent),opacity=scalar(attrs.get("opacity")??null,1);
  if(opacity<0||opacity>1)throw Error("Opacity outside range.");
  const local=m.multiply(transformMatrix(attrs.get("transform")??null));
  if(isRoot||el.localName==="g"){if(opacity!==1)throw Error("Group opacity requires retained compositing.");for(const child of Array.from(el.children))visit(child,local,style);return;}
  if(!(el.localName in geometry)||el.children.length)throw Error("Unsupported editable element <"+el.localName+">.");
  const parts=affineParts(local);if(!parts)throw Error("Reflected or extreme transforms require source editing.");const {sx,sy}=parts;
  const d=pathFor(el),p=new SVGPathData(d);if(!p.commands.length||p.commands.length>2048)throw Error("Path exceeds editable complexity budget.");
  const b=p.getBounds();if(![b.minX,b.minY,b.maxX,b.maxY].every(Number.isFinite))throw Error("Invalid path bounds.");
  const world=p.toAbs().normalizeHVZ(false,true,true).matrix(local.a,local.b,local.c,local.d,local.e,local.f).getBounds();
  const pad=style.stroke==="none"?0:style.strokeWidth*Math.hypot(local.a,local.b,local.c,local.d)*2;
  if(world.minX-pad<f.x-.00001||world.minY-pad<f.y-.00001||world.maxX+pad>f.x+f.width*f.scale+.00001||world.maxY+pad>f.y+f.height*f.scale+.00001)throw Error("Artwork crosses the viewport; source editing preserves clipping.");
  if(out.length>=128)throw Error("Editable object limit exceeded.");
  out.push(shape(attrs.get("id")||el.localName,d,style.fill,{...style,opacity,...parts}));
 }
 visit(root,viewportMatrix(root,f),defaults,true);
 if(!out.length)throw Error("No convertible vector objects.");return{name,shapes:out};
}
export type XmlNode={key:string;tag:string;label:string;attrs:{name:string;value:string}[];children:XmlNode[]};
export function svgTree(xml:string):XmlNode{
 const root=parseSvg(xml).documentElement;
 function visit(el:Element,key:string):XmlNode{return{key,tag:el.localName,label:el.getAttribute("id")||el.localName,attrs:Array.from(el.attributes).filter(a=>!a.namespaceURI&&!/^on/i.test(a.name)).map(a=>({name:a.name,value:a.value})),children:Array.from(el.children).map((c,i)=>visit(c,key+"."+i))};}
 return visit(root,"0");
}
export function findXmlNode(root:XmlNode,key:string):XmlNode|undefined{
 if(root.key===key)return root;for(const c of root.children){const n=findXmlNode(c,key);if(n)return n;}
}
export const EDITABLE_ATTRS=["d","x","y","x1","x2","y1","y2","cx","cy","r","rx","ry","width","height","points","transform","fill","stroke","stroke-width","fill-rule","opacity","fill-opacity","stroke-opacity","display","visibility","style","offset","stop-color","stop-opacity","gradientTransform","patternTransform","viewBox","preserveAspectRatio","clip-path","mask","filter","stroke-dasharray","stroke-dashoffset","stroke-linecap","stroke-linejoin","vector-effect","paint-order"];
export function changeXml(xml:string,key:string,action:{kind:"attribute";name:string;value:string}|{kind:"delete"|"duplicate"|"forward"|"backward"}):string{
 const doc=parseSvg(xml),root=doc.documentElement;let node:Element=root;
 for(const s of key.split(".").slice(1)){const n=node.children[Number(s)];if(!n)throw Error("SVG node no longer exists.");node=n;}
 if(action.kind==="attribute"){
  if(!EDITABLE_ATTRS.includes(action.name)||action.value.length>131072)throw Error("Unsupported attribute edit.");
  if(!action.value.trim())node.removeAttribute(action.name);else node.setAttribute(action.name,action.value);
 }else{
  if(node===root)throw Error("Cannot remove or reorder the document root.");
  if(action.kind==="delete")node.remove();
  if(action.kind==="duplicate"){const clone=node.cloneNode(true) as Element;if(clone.hasAttribute("id")||clone.querySelector("[id]"))throw Error("Duplicate nodes with IDs via source to preserve references.");node.after(clone);}
  if(action.kind==="forward"&&node.nextElementSibling)node.nextElementSibling.after(node);
  if(action.kind==="backward"&&node.previousElementSibling)node.previousElementSibling.before(node);
 }
 const result=new XMLSerializer().serializeToString(root);parseSvg(result);return result;
}

export function sourceFrame(xml:string):SvgFrame{try{return svgFrame(parseSvg(xml).documentElement);}catch{return{width:800,height:560,scale:1,x:0,y:0};}}
export function reframeResult(output:string,source:string,strict=false):string{
 const root=parseSvg(output).documentElement,f=sourceFrame(source);
 let viewBox="0 0 "+f.width+" "+f.height;
 if(strict){const original=parseSvg(source).documentElement;viewBox=original.getAttribute("viewBox")??viewBox;}
 root.setAttribute("viewBox",viewBox);root.setAttribute("width",String(f.width));root.setAttribute("height",String(f.height));
 if(strict){const original=parseSvg(source).documentElement;const par=original.getAttribute("preserveAspectRatio");if(par)root.setAttribute("preserveAspectRatio",par);}
 return new XMLSerializer().serializeToString(root);
}
