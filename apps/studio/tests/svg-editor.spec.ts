import {test,expect,type Page} from "@playwright/test";
const canvas=(page:Page)=>page.getByTestId("canvas-host");
const world=(page:Page)=>page.getByTestId("zoomport-world");
const paths=(page:Page)=>world(page).locator("[data-shape-id]");
const ready=async(page:Page)=>{await expect(page.locator(".statusbar")).toContainText("Engine ready",{timeout:20000});};
const open=async(page:Page)=>{await page.emulateMedia({reducedMotion:"reduce"});await page.goto("./");await ready(page);};
async function load(page:Page,svg:string){await page.locator('input[type="file"]').setInputFiles({name:"fixture.svg",mimeType:"image/svg+xml",buffer:Buffer.from(svg)});await expect(page.getByRole("tree",{name:"SVG object tree"})).toBeVisible();}
const sourceXml=async(page:Page)=>{const u=await world(page).locator("image").first().getAttribute("href");return decodeURIComponent(u!.slice(u!.indexOf(",")+1));};
const example='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="10 20 200 100"><g fill="#6495ed" transform="translate(10 0) skewX(10)"><rect id="lower" x="40" y="40" width="60" height="35" rx="4"/><circle id="upper" cx="100" cy="67" r="25" fill="#99cc22"/></g></svg>';
test("SVG tree retains XML, editing is undoable, conversion preserves affine geometry and viewport",async({page})=>{
 await open(page);await load(page,example);await ready(page);
 const images=world(page).locator("image");await expect(images).toHaveCount(2);
 await expect(images.first()).toHaveAttribute("width","800");await expect(images.first()).toHaveAttribute("height","400");await expect(images.first()).toHaveAttribute("y","80");
 expect(decodeURIComponent((await images.last().getAttribute("href"))!.split(",").slice(1).join(","))).toContain('viewBox="0 0 400 200"');
 await page.locator(".svg-node-label").filter({hasText:"upper"}).click();
 const fill=page.getByRole("textbox",{name:"SVG fill",exact:true});await fill.fill("#ff3344");await fill.press("Enter");await ready(page);
 expect(await sourceXml(page)).toContain('fill="#ff3344"');expect(await sourceXml(page)).toContain('skewX(10)');
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await ready(page);expect(await sourceXml(page)).toContain('fill="#99cc22"');
 await page.locator(".left-panel").getByRole("button",{name:"Convert",exact:true}).click();await expect(paths(page)).toHaveCount(2);
 await expect(page.getByRole("tree",{name:"SVG object tree"})).toHaveCount(0);
 const matrices=async()=>paths(page).evaluateAll(nodes=>nodes.map(node=>{const p=node as SVGPathElement,root=p.closest('[data-testid="zoomport-world"]') as SVGGElement,m=root.getCTM()!.inverse().multiply(p.getCTM()!);return[m.a,m.b,m.c,m.d,m.e,m.f];}));
 const before=await matrices();expect(before[0][0]).toBeCloseTo(4,4);expect(before[0][2]).toBeCloseTo(Math.tan(10*Math.PI/180)*4,4);expect(before[0][4]).toBeCloseTo(0,4);expect(before[0][5]).toBeCloseTo(0,4);
 const x=Number(await page.getByRole("textbox",{name:"X",exact:true}).inputValue()),w=page.getByRole("textbox",{name:"W",exact:true}),oldW=Number(await w.inputValue()),oldH=Number(await page.getByRole("textbox",{name:"H",exact:true}).inputValue());
 await w.fill(String(oldW*1.4));await w.press("Enter");const after=await matrices();
 for(let i=0;i<before.length;i++){expect(after[i][0]).toBeCloseTo(before[i][0]*1.4,4);expect(after[i][1]).toBeCloseTo(before[i][1],4);expect(after[i][2]).toBeCloseTo(before[i][2]*1.4,4);expect(after[i][3]).toBeCloseTo(before[i][3],4);expect(after[i][4]).toBeCloseTo(x+(before[i][4]-x)*1.4,3);expect(after[i][5]).toBeCloseTo(before[i][5],4);}
 expect(Number(await page.getByRole("textbox",{name:"H",exact:true}).inputValue())).toBeCloseTo(oldH,3);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();const restored=await matrices();for(let i=0;i<before.length;i++)for(let k=0;k<6;k++)expect(restored[i][k]).toBeCloseTo(before[i][k],4);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await expect(page.getByRole("tree",{name:"SVG object tree"})).toBeVisible();expect(await sourceXml(page)).toContain('id="lower"');
});
test("complex SVG remains isolated and structured; unsupported conversion fails without mutation",async({page})=>{
 await open(page);await page.getByRole("button",{name:"Examples",exact:true}).click();await page.getByRole("button",{name:/Appearance Patterns/}).click();await ready(page);await page.getByRole("button",{name:"Layers",exact:true}).click();
 const original=await sourceXml(page);await page.locator(".left-panel").getByRole("button",{name:"Convert",exact:true}).click();await expect(page.locator(".toast")).toContainText("Source retained");expect(await sourceXml(page)).toBe(original);await expect(paths(page)).toHaveCount(0);
 await page.getByRole("textbox",{name:"Find SVG element"}).fill("linearGradient");await page.locator(".svg-node-label").filter({hasText:"g"}).filter({has:page.locator("small",{hasText:"linearGradient"})}).click();
 await page.getByRole("combobox",{name:"Add SVG attribute"}).selectOption("gradientTransform");await page.getByRole("textbox",{name:"New SVG attribute value"}).fill("rotate(20)");await page.getByRole("button",{name:"Set SVG attribute"}).click();await ready(page);expect(await sourceXml(page)).toContain('gradientTransform="rotate(20)"');
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await ready(page);expect(await sourceXml(page)).toBe(original);
 expect(await page.locator("svg defs pattern#p").count()).toBe(0);
});
test("direct anchor insertion subdivides a cubic without changing its geometry",async({page})=>{
 await open(page);await load(page,'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560" viewBox="0 0 800 560"><path id="curve" d="M100 160C200 40 300 280 400 160" fill="none" stroke="#29292d" stroke-width="8"/></svg>');
 await page.locator(".left-panel").getByRole("button",{name:"Convert",exact:true}).click();await expect(paths(page)).toHaveCount(1);await page.getByRole("button",{name:/Direct selection/}).click();
 const path=paths(page).first(),original=await path.getAttribute("d"),samples=async()=>path.evaluate(n=>{const p=n as SVGPathElement,len=p.getTotalLength();return{len,points:Array.from({length:21},(_,i)=>{const q=p.getPointAtLength(len*i/20);return[q.x,q.y];})};}),before=await samples();
 const center=await world(page).evaluate(el=>{const p=new DOMPoint(250,160).matrixTransform((el as SVGGElement).getScreenCTM()!);return{x:p.x,y:p.y};});
 await page.mouse.dblclick(center.x,center.y);await expect(path).not.toHaveAttribute("d",original!);const split=await path.getAttribute("d");expect((split!.match(/C/g)||[]).length).toBe(2);
 const after=await samples();expect(Math.abs(after.len-before.len)).toBeLessThan(.25);for(let i=0;i<before.points.length;i++)expect(Math.hypot(after.points[i][0]-before.points[i][0],after.points[i][1]-before.points[i][1])).toBeLessThan(.4);
 await expect(page.getByRole("toolbar",{name:"Anchor actions"})).toBeVisible();await page.getByRole("button",{name:"Remove anchor",exact:true}).click();expect(((await path.getAttribute("d"))!.match(/C/g)||[]).length).toBe(1);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await expect(path).toHaveAttribute("d",split!);await page.getByRole("button",{name:"Undo (Ctrl+Z)"}).click();await expect(path).toHaveAttribute("d",original!);
});
test("DOCTYPE import rejects without mutating document",async({page})=>{
 await open(page);const before=await paths(page).count();await page.locator('input[type="file"]').setInputFiles({name:"bad.svg",mimeType:"image/svg+xml",buffer:Buffer.from('<!DOCTYPE svg [<!ENTITY x "test">]><svg xmlns="http://www.w3.org/2000/svg"><text>&x;</text></svg>')});await expect(page.locator(".toast")).toContainText("document types");await expect(paths(page)).toHaveCount(before);
});
