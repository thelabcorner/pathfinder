import type {BooleanOperation, Cubic, Point} from "../../../typescript/src/index";
export type {BooleanOperation,Cubic,Point};
export type Shape={id:string;name:string;d:string;fill:string;stroke:string;strokeWidth:number;opacity:number;x:number;y:number;angle:number;sx:number;sy:number;shear?:number;hidden:boolean;locked:boolean;winding:"nonzero"|"evenodd"};
export type Scene={name:string;shapes:Shape[];source?:string};
export type Settings={operation:BooleanOperation;backend:"grid"|"curves";profile:"strict"|"document"|"appearance";tolerance:number};
export const operations: {id:BooleanOperation;name:string}[]=[{id:"union",name:"Unite"},{id:"difference",name:"Minus Front"},{id:"intersection",name:"Intersect"},{id:"xor",name:"Exclude"},{id:"divide",name:"Divide"},{id:"trim",name:"Trim"},{id:"merge",name:"Merge"},{id:"crop",name:"Crop"},{id:"outline",name:"Outline"},{id:"minusBack",name:"Minus Back"}];
export const uid=()=>crypto.randomUUID();
export const rect=(x:number,y:number,w:number,h:number)=>`M${x} ${y}h${w}v${h}h${-w}Z`;
export const ellipse=(x:number,y:number,rx:number,ry:number)=>`M${x-rx} ${y}a${rx} ${ry} 0 1 0 ${2*rx} 0a${rx} ${ry} 0 1 0 ${-2*rx} 0Z`;
export const shape=(name:string,d:string,fill="#252528",extra:Partial<Shape>={}):Shape=>({id:uid(),name,d,fill,stroke:"none",strokeWidth:2,opacity:1,x:0,y:0,angle:0,sx:1,sy:1,hidden:false,locked:false,winding:"nonzero",...extra});
export const transform=(s:Shape)=>"translate("+s.x+" "+s.y+") rotate("+s.angle+")"+(s.shear?" skewX("+Math.atan(s.shear)*180/Math.PI+")":"")+" scale("+s.sx+" "+s.sy+")";
export const shapeMatrix=(s:Shape)=>new DOMMatrix().translate(s.x,s.y).rotate(s.angle).multiply(new DOMMatrix([1,0,s.shear??0,1,0,0])).scale(s.sx,s.sy);
export function affineParts(m:DOMMatrix):Pick<Shape,"x"|"y"|"angle"|"sx"|"sy"|"shear">|null{
 const sx=Math.hypot(m.a,m.b),det=m.a*m.d-m.b*m.c,sy=det/sx,shear=(m.a*m.c+m.b*m.d)/(sx*sy);
 if(![sx,sy,shear,m.e,m.f].every(Number.isFinite)||sx<.01-1e-10||sy<.01-1e-10||sx>100+1e-8||sy>100+1e-8||Math.abs(shear)>10000)return null;
 return{x:m.e,y:m.f,angle:Math.atan2(m.b,m.a)*180/Math.PI,sx,sy,shear:Math.abs(shear)<1e-12?0:shear};
}
const esc=(s:string)=>s.replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;");
export const pathXml=(s:Shape)=>`<path id="s-${s.id}" d="${esc(s.d)}" transform="${transform(s)}" fill="${esc(s.fill)}" stroke="${esc(s.stroke)}" stroke-width="${s.strokeWidth}" opacity="${s.opacity}" fill-rule="${s.winding}"/>`;
export const svgDoc=(scene:Scene,ids?:string[])=>scene.source??`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560" viewBox="0 0 800 560">${scene.shapes.filter(s=>!s.hidden&&(!ids||ids.includes(s.id))).map(pathXml).join("")}</svg>`;
export const presets=[
{id:"orbit",name:"Orbit",desc:"Intersecting cubic forms",create:()=>({name:"Orbit",shapes:[shape("Orbital disc",ellipse(338,280,142,142),"#c5ed45"),shape("Offset capsule","M365 151H481Q535 151 535 205V355Q535 409 481 409H365Q311 409 311 355V205Q311 151 365 151Z","#29292d",{angle:-17,x:-30,y:125})]})},
{id:"aperture",name:"Aperture",desc:"Compound paths & winding",create:()=>({name:"Aperture",shapes:[shape("Ring",ellipse(360,280,151,151)+" "+ellipse(360,280,79,79),"#29292d",{winding:"evenodd"}),shape("Cutter",rect(350,145,177,270),"#c5ed45")]})},
{id:"ribbon",name:"Ribbon",desc:"Cubic curve reconstruction",create:()=>({name:"Ribbon",shapes:[shape("Ribbon A","M153 344C253 65 493 103 607 278L568 361C438 181 295 188 226 394Z","#c5ed45"),shape("Ribbon B","M190 193C326 341 448 363 616 149L653 234C493 448 324 445 145 273Z","#2b2b30")]})},
{id:"tiles",name:"Mosaic",desc:"Multi-operand paint ownership",create:()=>({name:"Mosaic",shapes:[shape("Tile A",rect(230,130,230,220),"#29292d"),shape("Tile B",rect(340,220,230,220),"#c5ed45"),shape("Tile C",ellipse(390,276,108,108),"#29292d")]})},
{id:"appearance",name:"Appearance",desc:"Patterns, gradients & opacity",create:()=>({name:"Appearance",shapes:[],source:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560" viewBox="0 0 800 560"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="14" height="14" patternTransform="rotate(30)"><rect width="7" height="14" fill="#29292d"/></pattern><linearGradient id="g"><stop stop-color="#c5ed45"/><stop offset="1" stop-color="#6f9522" stop-opacity=".5"/></linearGradient></defs><circle cx="330" cy="280" r="150" fill="url(#p)"/><circle cx="460" cy="280" r="150" fill="url(#g)" opacity=".85"/></svg>'})}
] satisfies {id:string;name:string;desc:string;create:()=>Scene}[];
export const defaultScene=()=>presets[0].create();
export const retainedOps=new Set<BooleanOperation>(["union","difference","intersection","xor","minusBack"]);
export const sampleA:Cubic=[[155,360],[300,30],[500,530],[645,190]];
export const sampleB:Cubic=[[155,160],[330,430],[470,90],[645,350]];
export const cubicD=(c:Cubic)=>`M${c[0].join(" ")}C${c[1].join(" ")} ${c[2].join(" ")} ${c[3].join(" ")}`;
export function resultScene(svg:string,name:string):Scene {
 const root=new DOMParser().parseFromString(svg,"image/svg+xml").documentElement;
 // Destructive output contains only generated paths and optional defs. Keep paint servers intact.
 if(root.querySelector("defs")||root.querySelector("g")||root.querySelector("svg"))return {name,shapes:[],source:svg};
 const paths=Array.from(root.querySelectorAll("path"));
 if(!paths.length)return {name,shapes:[]};
 return {name,shapes:paths.map((p,i)=>shape("Region "+(i+1),p.getAttribute("d")??"",p.getAttribute("fill")??"none",{stroke:p.getAttribute("stroke")??"none",strokeWidth:Number(p.getAttribute("stroke-width")??2),winding:p.getAttribute("fill-rule")==="evenodd"?"evenodd":"nonzero",opacity:Number(p.getAttribute("opacity")??1)}))};
}
export function svgView(svg:string):string {
 // Render in image context only. SVG scripts, document navigation and external subresources are disabled by the browser.
 return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
}
export function stageSvg(svg:string):string {
 // Destructive output uses a tight viewBox. Reframe to the editor's fixed coordinate system.
 const doc=new DOMParser().parseFromString(svg,"image/svg+xml");
 if(doc.documentElement.localName!=="svg")return svg;
 const root=doc.documentElement;
 root.setAttribute("viewBox","0 0 800 560");root.setAttribute("width","800");root.setAttribute("height","560");
 return new XMLSerializer().serializeToString(root);
}
