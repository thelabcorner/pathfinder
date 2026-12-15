import {test,expect,type Page,type Locator} from "@playwright/test";
const host=(page:Page)=>page.getByTestId("canvas-host");
const world=(page:Page)=>page.getByTestId("zoomport-world");
const camera=async(page:Page)=>host(page).evaluate(el=>({x:Number(el.dataset.cameraX),y:Number(el.dataset.cameraY),scale:Number(el.dataset.cameraScale)}));
const coord=async(page:Page,x:number,y:number)=>{const box=await host(page).boundingBox(),c=await camera(page);return{x:box!.x+c.x+x*c.scale,y:box!.y+c.y+y*c.scale};};
const shapes=(page:Page)=>world(page).locator("[data-shape-id]");
const ready=async(page:Page)=>{await expect(page.locator(".statusbar")).toContainText("Engine ready",{timeout:20000});};
const open=async(page:Page)=>{await page.goto("./");await ready(page);await expect(host(page)).toHaveAttribute("data-zoomport","true");};
const center=async(el:Locator)=>{const b=await el.boundingBox();if(!b)throw Error("Element has no box");return{x:b.x+b.width/2,y:b.y+b.height/2};};
async function drag(page:Page,a:{x:number;y:number},b:{x:number;y:number},steps=12){await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps});await page.mouse.up();}
test("ZoomPort cursor anchoring, native SVG, fixed handles and pan isolation",async({page})=>{
 await page.emulateMedia({reducedMotion:"reduce"});await open(page);
 const before=await camera(page),h=await host(page).boundingBox(),raw=await coord(page,280,240),p={x:Math.round(raw.x),y:Math.round(raw.y)},d=await shapes(page).first().getAttribute("d");
 const handle=world(page).locator("[data-resize-handle]").first(),w0=(await handle.boundingBox())!.width;
 await page.mouse.move(p.x,p.y);await page.mouse.wheel(0,-240);
 await expect.poll(async()=>(await camera(page)).scale).toBeGreaterThan(before.scale);
 const after=await camera(page),local={x:p.x-h!.x,y:p.y-h!.y};
 expect(Math.abs((local.x-after.x)/after.scale-(local.x-before.x)/before.scale)).toBeLessThan(.05);
 expect(Math.abs((local.y-after.y)/after.scale-(local.y-before.y)/before.scale)).toBeLessThan(.05);
 expect(Math.abs((await handle.boundingBox())!.width-w0)).toBeLessThan(1.1);
 await page.mouse.move(p.x,p.y);await page.mouse.down({button:"middle"});await page.mouse.move(p.x+70,p.y+36,{steps:8});await page.mouse.up({button:"middle"});
 const pan=await camera(page);expect(pan.x-after.x).toBeCloseTo(70,0);expect(pan.y-after.y).toBeCloseTo(36,0);
 await expect(shapes(page).first()).toHaveAttribute("d",d!);await expect(page.getByRole("button",{name:"Undo (Ctrl+Z)"})).toBeDisabled();
 await expect(world(page)).toHaveAttribute("transform",/translate.*scale/);
 await page.getByRole("button",{name:"Fit artboard",exact:true}).click();await expect.poll(async()=>(await camera(page)).scale).toBeCloseTo(before.scale,4);
});
test("drag, cancel, group transform and alt duplicate are single history transactions",async({page})=>{
 await page.emulateMedia({reducedMotion:"reduce"});await open(page);
 await page.getByRole("button",{name:"Input",exact:true}).click();
 const d0=await shapes(page).first().getAttribute("transform"),a=await coord(page,250,280),b=await coord(page,290,305);
 await drag(page,a,b);await expect(shapes(page).first()).not.toHaveAttribute("transform",d0!);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await expect(shapes(page).first()).toHaveAttribute("transform",d0!);await expect(page.getByRole("button",{name:"Undo (Ctrl+Z)"})).toBeDisabled();
 await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:8});await page.keyboard.press("Escape");await page.mouse.up();await expect(shapes(page).first()).toHaveAttribute("transform",d0!);await expect(page.getByRole("button",{name:"Undo (Ctrl+Z)"})).toBeDisabled();
 await page.keyboard.down("Alt");await drag(page,a,b);await page.keyboard.up("Alt");await expect(shapes(page)).toHaveCount(4);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await expect(shapes(page)).toHaveCount(2);await expect(page.getByRole("button",{name:"Undo (Ctrl+Z)"})).toBeDisabled();
 await page.keyboard.press("Control+a");const handle=world(page).locator('[data-resize-handle="1,1"]'),start=await center(handle),pivot=await center(world(page).locator('[data-resize-handle="0,0"]'));
 await drag(page,start,{x:start.x+45,y:start.y+30});const fixed=await center(world(page).locator('[data-resize-handle="0,0"]'));expect(Math.hypot(fixed.x-pivot.x,fixed.y-pivot.y)).toBeLessThan(1.5);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await expect(shapes(page).first()).toHaveAttribute("transform",d0!);
});
test("Bézier pen, direct anchors, cancellation and movable comparison split",async({page})=>{
 await page.emulateMedia({reducedMotion:"reduce"});await open(page);
 await page.getByRole("button",{name:"Input",exact:true}).click();await page.getByRole("button",{name:/Bézier pen/}).click();
 const a=await coord(page,100,100),b=await coord(page,160,170),c=await coord(page,230,100),handle=await coord(page,192,200);
 await page.mouse.click(a.x,a.y);await drag(page,b,handle);await page.mouse.click(c.x,c.y);await page.keyboard.press("Enter");
 await expect(shapes(page)).toHaveCount(3);const last=shapes(page).last(),path=await last.getAttribute("d");expect(path).toContain("C");expect(path).not.toMatch(/Z$/);await expect(last).toHaveAttribute("fill","none");
 await page.getByRole("button",{name:/Direct selection/}).click();const anchor=world(page).locator("[data-anchor]").last(),start=await center(anchor);
 await drag(page,start,{x:start.x+22,y:start.y+14});await expect(last).not.toHaveAttribute("d",path!);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await expect(last).toHaveAttribute("d",path!);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await expect(shapes(page)).toHaveCount(2);
 await page.keyboard.press("Control+a");await ready(page);await page.getByRole("button",{name:"Split",exact:true}).click();
 const split=world(page).locator("[data-split-handle]");const q=await coord(page,400,210),r=await coord(page,550,210);await drag(page,q,r);
 expect(Number(await split.getAttribute("x1"))).toBeCloseTo(550,0);
});
test("laboratory uses independent ZoomPort viewport and screen-sized draggable handles",async({page})=>{
 await page.emulateMedia({reducedMotion:"reduce"});await open(page);const original=await camera(page);
 await page.getByRole("navigation",{name:"Workspaces"}).getByRole("button",{name:"Curves",exact:true}).click();await ready(page);
 const lab=page.getByTestId("lab-viewport");await expect(lab).toHaveAttribute("data-zoomport","true");
 const marker=lab.locator('[data-lab-handle="a1"]'),a=await center(marker),d=await lab.getByTestId("zoomport-world").getAttribute("transform");
 await page.mouse.move(a.x,a.y);await page.mouse.wheel(0,-120);await expect(lab.getByTestId("zoomport-world")).not.toHaveAttribute("transform",d!);
 const b=await center(marker);expect(Math.hypot(a.x-b.x,a.y-b.y)).toBeLessThan(1.2);
 await drag(page,b,{x:b.x+25,y:b.y+18});await ready(page);
 await page.getByRole("navigation",{name:"Workspaces"}).getByRole("button",{name:"Pathfinder",exact:true}).click();await ready(page);
 expect((await camera(page)).scale).toBeCloseTo(original.scale,3);
});
test("mobile two-finger pinch uses ZoomPort and does not mutate artwork",async({browser})=>{
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:"reduce"});const page=await ctx.newPage();
 try{await open(page);const before=await camera(page),box=await host(page).boundingBox(),x=box!.x+box!.width/2,y=box!.y+box!.height/2,old=await shapes(page).first().getAttribute("transform"),cdp=await ctx.newCDPSession(page);
  const pts=(d:number)=>[{x:x-d,y,id:1},{x:x+d,y,id:2}];
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:pts(36)});await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:pts(64)});await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await expect.poll(async()=>(await camera(page)).scale).toBeGreaterThan(before.scale*1.3);await expect(shapes(page).first()).toHaveAttribute("transform",old!);await expect(page.getByRole("button",{name:"Undo (Ctrl+Z)"})).toBeDisabled();
 }finally{await ctx.close();}
});


test("inspector expression, scrub transaction, zoom menu, panel resize and context menu",async({page})=>{
 await page.emulateMedia({reducedMotion:"reduce"});await open(page);
 await page.getByRole("button",{name:"Input",exact:true}).click();
 const x=page.getByRole("textbox",{name:"X",exact:true}),original=Number(await x.inputValue());
 await x.fill(String(original)+"+25");await x.press("Enter");
 expect(Number(await x.inputValue())).toBeCloseTo(original+25,3);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();expect(Number(await x.inputValue())).toBeCloseTo(original,3);
 const scrub=page.locator('.numeric').filter({has:x}).locator("span"),p=await center(scrub);await drag(page,p,{x:p.x+22,y:p.y},8);
 expect(Number(await x.inputValue())).toBeCloseTo(original+22,1);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();expect(Number(await x.inputValue())).toBeCloseTo(original,3);await expect(page.getByRole("button",{name:"Undo (Ctrl+Z)"})).toBeDisabled();
 await page.getByRole("button",{name:/Zoom \d+ percent/}).click();await page.getByRole("textbox",{name:"Custom zoom percentage"}).fill("150");await page.getByRole("textbox",{name:"Custom zoom percentage"}).press("Enter");await expect.poll(async()=>(await camera(page)).scale).toBeCloseTo(1.5,3);
 await page.getByRole("button",{name:"Fit artboard",exact:true}).click();const panel=page.locator(".right-panel"),w=(await panel.boundingBox())!.width;const sep=page.getByRole("separator",{name:"Resize right panel"}),b=await center(sep);await drag(page,b,{x:b.x-48,y:b.y});await expect.poll(async()=>(await panel.boundingBox())!.width).toBeGreaterThan(w+30);
 const target=await coord(page,250,280);await page.mouse.click(target.x,target.y,{button:"right"});await expect(page.getByRole("menu",{name:"Canvas actions"})).toBeVisible();await page.getByRole("menuitem",{name:/Duplicate/}).click();await expect(shapes(page)).toHaveCount(4);await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await expect(shapes(page)).toHaveCount(2);
});
