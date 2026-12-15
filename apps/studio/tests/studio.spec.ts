import {test,expect} from "@playwright/test";
const ready=async(page:any)=>{await expect(page.locator(".statusbar")).toContainText("Engine ready",{timeout:20000});await expect(page.locator(".canvas-message")).toHaveCount(0);};
test("real WASM operations, apply, undo and export at Pages subpath",async({page})=>{
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto("./");await ready(page);
 await expect(page.getByRole("button",{name:"Apply",exact:true})).toBeEnabled();
 await page.screenshot({path:"test-results/desktop-dark.png"});
 for(const name of ["Minus Front","Intersect","Exclude","Divide","Trim","Merge","Crop","Outline","Minus Back","Unite"]){
  await page.locator(".op-grid").getByRole("button",{name,exact:true}).click();await ready(page);
  await expect(page.getByRole("button",{name:"Apply",exact:true})).toBeEnabled();
 }
 await page.getByRole("button",{name:"Intersect",exact:true}).click();await ready(page);
 const dl=page.waitForEvent("download");await page.getByRole("button",{name:"Export SVG",exact:true}).click();expect((await dl).suggestedFilename()).toBe("pathfinder-result.svg");
 await page.getByRole("button",{name:"Apply",exact:true}).click();await expect(page.locator(".layer-list .layer-row")).toHaveCount(1);
 await page.getByRole("button",{name:"Undo (Ctrl+Z)",exact:true}).click();await ready(page);await expect(page.locator(".layer-list .layer-row")).toHaveCount(2);
 await page.getByRole("button",{name:"Toggle theme",exact:true}).click();await expect(page.locator("html")).toHaveAttribute("data-theme","light");await page.screenshot({path:"test-results/desktop-light.png"});
 expect(errors).toEqual([]);
});
test("appearance specimen, SVG source, laboratories and command palette",async({page})=>{
 await page.goto("./");await ready(page);
 await page.getByRole("button",{name:"Examples",exact:true}).click();await page.getByRole("button",{name:/Appearance Patterns/}).click();await ready(page);
 await expect(page.getByLabel("SVG profile")).toHaveValue("appearance");
 await expect(page.getByRole("button",{name:"Divide",exact:true})).toBeDisabled();
 await page.getByRole("button",{name:"Edit SVG source",exact:true}).click();await expect(page.getByRole("dialog")).toBeVisible();await expect(page.getByRole("textbox",{name:"SVG source",exact:true})).toHaveValue(/<svg/);
 await page.getByRole("button",{name:"Cancel",exact:true}).click();
 for(const name of ["Curves","Stroke","Slice","Research"]){await page.getByRole("navigation",{name:"Workspaces"}).getByRole("button",{name,exact:true}).click();await ready(page);await expect(page.locator(".lab-artboard")).toBeVisible();}
 await page.keyboard.press("Control+k");await expect(page.getByRole("dialog")).toBeVisible();await page.getByPlaceholder("Search commands…").fill("fit");await page.getByRole("button",{name:"Fit artboard",exact:true}).last().click();await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("mobile canvas and panel toggles",async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto("./");await ready(page);
 await page.screenshot({path:"test-results/mobile.png"});
 await page.getByRole("button",{name:"Toggle properties panel",exact:true}).click();await expect(page.locator(".right-panel")).toBeVisible();await page.getByRole("button",{name:"Toggle properties panel",exact:true}).click();await expect(page.locator(".editor-canvas")).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
