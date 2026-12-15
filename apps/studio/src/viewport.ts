import {useLayoutEffect,useRef,useState,useSyncExternalStore} from "react";
import type {RefObject} from "react";
import {CameraController,fitBounds,screenToWorld,type Bounds,type Camera} from "@zoomport/core";
import {connectSVG} from "@zoomport/dom/adapters";
import {bindViewport} from "@zoomport/dom/input";
export const ARTBOARD:Bounds={x:0,y:0,width:800,height:560};
export const createViewport=()=>new CameraController({minScale:.025,maxScale:32,zoomTimeConstant:48,panTimeConstant:42,momentumHalfLife:105,reducedMotion:matchMedia("(prefers-reduced-motion: reduce)").matches});
export const fitPadding=(w:number)=>w<500?36:64;
export const fitArtboard=(camera:CameraController,animated=true)=>{const v=camera.getViewport();if(v.width&&v.height)camera.fit(ARTBOARD,fitPadding(v.width),animated);};
export function useCamera(camera:CameraController){return useSyncExternalStore(camera.subscribe,camera.getSnapshot,camera.getSnapshot);}
export function useZoomPercent(camera:CameraController){return useSyncExternalStore(camera.subscribe,()=>Math.round(camera.getSnapshot().scale*100));}
export function clientToWorld(camera:CameraController,host:HTMLElement,p:{clientX:number;clientY:number}){
 const box=host.getBoundingClientRect();
 return screenToWorld(camera.getSnapshot(),{x:(p.clientX-box.left)*host.clientWidth/Math.max(box.width,1),y:(p.clientY-box.top)*host.clientHeight/Math.max(box.height,1)});
}
type Options={pan:boolean;touchEdit:boolean;editing:()=>boolean};
export function useViewport(camera:CameraController,host:RefObject<HTMLDivElement|null>,world:RefObject<SVGGElement|null>,options:Options){
 const opts=useRef(options);opts.current=options;
 const [size,setSize]=useState({width:1,height:1});
 const touchEditor=useRef(new Set<number>());
 useLayoutEffect(()=>{
  const el=host.current,g=world.current;if(!el||!g)return;
  const adapter=connectSVG(camera,g);
  const paint=(c:Readonly<Camera>)=>{el.style.setProperty("--zp-inverse",String(1/c.scale));el.dataset.cameraScale=String(c.scale);el.dataset.cameraX=String(c.x);el.dataset.cameraY=String(c.y);};
  const unsub=camera.subscribe(paint);paint(camera.getSnapshot());
  const resize=()=>{const width=el.clientWidth,height=el.clientHeight;if(!width||!height)return;const previous=camera.getViewport(),old=camera.getSnapshot();
   const wasFit=previous.width>0&&previous.height>0?(()=>{const f=fitBounds(ARTBOARD,previous,fitPadding(previous.width),.025,32);return Math.abs(old.scale-f.scale)<.0001&&Math.abs(old.x-f.x)<1&&Math.abs(old.y-f.y)<1;})():true;
   camera.stop();camera.setViewport(width,height);setSize({width,height});
   if(wasFit)fitArtboard(camera,false);else camera.jumpTo({x:old.x+(width-previous.width)/2,y:old.y+(height-previous.height)/2,scale:old.scale});
  };
  resize();const ro=new ResizeObserver(resize);ro.observe(el);
  // Touch editing is an explicit mode: otherwise touch gestures are owned by
  // ZoomPort (one-finger pan and two-finger pinch). Mouse/pen edit by default.
  const down=(e:PointerEvent)=>{if(e.pointerType==="touch"&&opts.current.touchEdit&&!opts.current.pan)touchEditor.current.add(e.pointerId);};
  const up=(e:PointerEvent)=>{touchEditor.current.delete(e.pointerId);};
  const blur=()=>touchEditor.current.clear();
  el.addEventListener("pointerdown",down,true);
  const unbind=bindViewport(camera,el,()=>({
   panButtons:opts.current.pan?[0,1]:[1],enableKeyboard:false,enableInertia:true,
   pointerMoveScheduling:"frame",wheelMode:"auto",disabled:touchEditor.current.size>0||opts.current.editing(),
   // Avoid accidental camera movement while a geometry gesture owns capture.
   resolveWheelMode:e=>opts.current.editing()?"none":e.ctrlKey||e.metaKey||e.deltaMode!==0||(Math.abs(e.deltaX)<.01&&Math.abs(e.deltaY)>=45)?"zoom":"pan",
  }));
  window.addEventListener("pointerup",up);window.addEventListener("pointercancel",up);el.addEventListener("lostpointercapture",up);window.addEventListener("blur",blur);
  const media=matchMedia("(prefers-reduced-motion: reduce)");const motion=()=>camera.setReducedMotion(media.matches);media.addEventListener("change",motion);motion();
  return()=>{ro.disconnect();unbind();unsub();adapter.dispose();camera.stop();touchEditor.current.clear();el.removeEventListener("pointerdown",down,true);window.removeEventListener("pointerup",up);window.removeEventListener("pointercancel",up);el.removeEventListener("lostpointercapture",up);window.removeEventListener("blur",blur);media.removeEventListener("change",motion);};
 },[camera,host,world]);
 return size;
}
export const navigationOwns=(e:{button:number;pointerType:string},pan:boolean,touchEdit:boolean)=>e.button===1||pan||e.pointerType==="touch"&&!touchEdit;
