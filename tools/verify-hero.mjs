// Browser verification of the baked 3D projection timeline.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
const phasor=resolve(process.env.PHASOR_DIR??"../Phasor");
const {chromium}=await import(pathToFileURL(resolve(phasor,"node_modules/playwright-core/index.mjs")).href);
const chrome=process.env.CHROME_PATH??(process.platform==="win32"?"C:/Program Files/Google/Chrome/Application/chrome.exe":undefined);
if(chrome&&!existsSync(chrome))throw Error("Set CHROME_PATH");
const svg=readFileSync("assets/pathfinder.svg","utf8"),still=readFileSync("assets/pathfinder-still.svg","utf8"),p=JSON.parse(readFileSync("assets/hero-provenance.json","utf8"));
const hash=b=>createHash("sha256").update(b).digest("hex");
assert.equal(hash(svg),p.svgSha256);assert.equal(hash(still),p.stillSha256);
assert.ok(!/<animate\b/i.test(still));
assert.ok(Buffer.byteLength(svg)<8000000);
assert.ok(!/<(?:script|image|foreignObject)\b|(?:href|src)="(?!#)/i.test(svg));
assert.equal(p.geometry.rotationDegrees,-360);
assert.ok(p.geometry.maxVisibleCapPixels>100&&p.geometry.maxParticles>2000&&p.geometry.exactSampleSeam);
const browser=await chromium.launch({headless:true,...(chrome?{executablePath:chrome}:{})});
try{
  const page=await browser.newPage({viewport:{width:1200,height:400},deviceScaleFactor:1});
  const errors=[];page.on("pageerror",e=>errors.push(String(e)));
  const css='<style>html,body{margin:0}body>svg,img{display:block;width:100%;height:auto}</style>';
  await page.setContent(css+svg,{timeout:60000});
  const labels=await page.locator("svg text").allTextContents();
  assert.deepEqual(labels,["pathfinder","Curve geometry. Boolean topology."]);
  await page.evaluate(()=>document.querySelector("svg").pauseAnimations());
  const setTime=t=>page.evaluate(t=>document.querySelector("svg").setCurrentTime(t),t);
  const hashes=[];
  for(const t of [0,1,2.8,4,6,8,10,12,14,15]){
    await setTime(t);const png=await page.screenshot();hashes.push(hash(png));
    if(process.env.HERO_PREVIEWS==="1")writeFileSync(resolve("assets","hero-3d-preview-"+String(t).replace(".","_")+".png"),png);
  }
  assert.equal(new Set(hashes).size,hashes.length);
  await setTime(0);const first=hash(await page.screenshot());
  await setTime(16);assert.equal(hash(await page.screenshot()),first,"Loop seam");
  await page.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await page.locator("#motion").evaluate(e=>getComputedStyle(e).display),"none");
  assert.equal(await page.locator("#still").evaluate(e=>getComputedStyle(e).display),"inline");
  const reduced=hash(await page.screenshot());await setTime(6);assert.equal(hash(await page.screenshot()),reduced);
  const src="data:image/svg+xml;base64,"+Buffer.from(svg).toString("base64"),staticSrc="data:image/svg+xml;base64,"+Buffer.from(still).toString("base64");
  // Test with actual SVG image restrictions, not only inline markup.
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.setContent(css+'<img id="hero" src="'+src+'">',{timeout:60000});
  await page.locator("#hero").evaluate(img=>img.decode());
  const image0=hash(await page.screenshot());await page.waitForTimeout(1400);
  assert.notEqual(hash(await page.screenshot()),image0);
  const r=await browser.newPage({viewport:{width:1200,height:400},deviceScaleFactor:1,reducedMotion:"reduce"});
  await r.setContent(css+'<picture><source media="(prefers-reduced-motion: reduce)" srcset="'+staticSrc+'"><img id="hero" src="'+src+'"></picture>',{timeout:60000});
  await r.locator("#hero").evaluate(img=>img.decode());assert.equal(await r.locator("#hero").evaluate(img=>img.currentSrc),staticSrc);
  const imageStill=hash(await r.screenshot());await r.waitForTimeout(1400);assert.equal(hash(await r.screenshot()),imageStill);
  await r.close();assert.deepEqual(errors,[]);
  const report={svgSha256:hash(svg),browser:"Chromium "+browser.version(),viewport:[1200,400],checks:{visibleLabels:labels,sampledFrames:hashes.length,distinctFrames:new Set(hashes).size,pixelIdenticalLoopSeam:true,inlineReducedMotion:true,imageModePlayback:true,reducedMotionPictureSource:true,noPageErrors:true},geometryDiagnostics:p.geometry};
  writeFileSync("assets/hero-browser-verification.json",JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify(report));
}finally{await browser.close();}
