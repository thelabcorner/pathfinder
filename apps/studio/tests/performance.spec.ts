import {test,expect} from "@playwright/test";
test("128-object native SVG navigation frame and mutation budget",async({page})=>{
 await page.emulateMedia({reducedMotion:"reduce"});
 await page.addInitScript(()=>{
  const shapes=Array.from({length:128},(_,i)=>{const x=25+(i%16)*46,y=25+Math.floor(i/16)*60;return{id:"bench-"+i,name:"Object "+i,d:"M"+x+" "+y+"h34v42h-34Z",fill:i%2?"#c5ed45":"#29292d",stroke:"none",strokeWidth:1,opacity:1,x:0,y:0,angle:0,sx:1,sy:1,hidden:false,locked:false,winding:"nonzero"};});
  localStorage.setItem("pathfinder-studio-v1",JSON.stringify({scene:{name:"Viewport benchmark",shapes},settings:{operation:"union",backend:"grid",profile:"document",tolerance:.05}}));
 });
 await page.goto("./");const host=page.getByTestId("canvas-host");await expect(host.locator("[data-shape-id]")).toHaveCount(128);
 await page.keyboard.press("Escape");await page.getByRole("button",{name:"Input",exact:true}).click();
 const sample=await host.evaluate(async el=>{
  const world=el.querySelector('[data-testid="zoomport-world"]')!,bounds=el.getBoundingClientRect(),intervals:number[]=[],handlers:number[]=[];
  const before=Number(el.dataset.cameraX);let cameraWrites=0,geometryWrites=0,last=0;
  const observer=new MutationObserver(records=>{for(const r of records){if(r.target===world&&r.attributeName==="transform")cameraWrites++;else if(r.target instanceof Element&&r.target.hasAttribute("data-shape-id"))geometryWrites++;}});
  observer.observe(world,{subtree:true,attributes:true,attributeFilter:["transform","d","fill","stroke"]});
  for(let i=0;i<60;i++){
   const now=await new Promise<number>(resolve=>requestAnimationFrame(resolve));if(last)intervals.push(now-last);last=now;
   const start=performance.now();
   el.dispatchEvent(new WheelEvent("wheel",{deltaX:2,deltaY:1,clientX:bounds.x+bounds.width/2,clientY:bounds.y+bounds.height/2,bubbles:true,cancelable:true}));
   handlers.push(performance.now()-start);
  }
  await new Promise<number>(resolve=>requestAnimationFrame(resolve));observer.disconnect();
  const quantile=(x:number[],p:number)=>{const s=[...x].sort((a,b)=>a-b);return s[Math.floor((s.length-1)*p)];};
  return{objects:world.querySelectorAll("[data-shape-id]").length,frames:60,cameraWrites,geometryWrites,panDelta:Number(el.dataset.cameraX)-before,handlerP50Ms:quantile(handlers,.5),handlerP95Ms:quantile(handlers,.95),frameP50Ms:quantile(intervals,.5),frameP95Ms:quantile(intervals,.95)};
 });
 console.log("VIEWPORT_BENCH",JSON.stringify(sample));
 expect(sample.objects).toBe(128);expect(sample.geometryWrites).toBe(0);expect(sample.cameraWrites).toBe(60);expect(sample.panDelta).toBeCloseTo(-120,3);
 // Performance measurements are reported rather than made into timing-flaky
 // CI assertions. The architecture-level mutation and displacement invariants
 // are enforced even on slower or heavily loaded machines.
 await expect(page.getByRole("button",{name:"Undo (Ctrl+Z)"})).toBeDisabled();
});
