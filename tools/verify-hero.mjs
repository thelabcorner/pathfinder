// Verify native SVG image playback and exact loop closure in Chromium.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
const phasor=resolve(process.env.PHASOR_DIR??"../Phasor");
const {chromium}=await import(pathToFileURL(resolve(phasor,"node_modules/playwright-core/index.mjs")).href);
const chrome=process.env.CHROME_PATH??(process.platform==="win32"?"C:/Program Files/Google/Chrome/Application/chrome.exe":undefined);
if(chrome&&!existsSync(chrome))throw Error("Set CHROME_PATH to an installed Chromium browser");
const svg=readFileSync("assets/pathfinder.svg","utf8"),p=JSON.parse(readFileSync("assets/hero-provenance.json","utf8"));
const staticSvg=readFileSync("assets/pathfinder-still.svg","utf8");
const hash=b=>createHash("sha256").update(b).digest("hex");
assert.equal(hash(svg),p.svgSha256);
assert.equal(hash(staticSvg),p.stillSha256);
assert.ok(!/<animate\b/i.test(staticSvg));
assert.ok(Buffer.byteLength(svg)<350000);
assert.equal((svg.match(/<animate\b/g)??[]).length,p.phasorReport.effects.length);
assert.ok(!/<(?:script|image|foreignObject|animateTransform)\b|(?:href|src)="(?!#)/i.test(svg));
assert.equal(BigInt(p.geometry.halfArea2[0])+BigInt(p.geometry.halfArea2[1]),2n*BigInt(p.geometry.occupiedCells));
const browser=await chromium.launch({headless:true,...(chrome?{executablePath:chrome}:{})});
try{
  const page=await browser.newPage({viewport:{width:1200,height:400},deviceScaleFactor:1});
  const errors=[];page.on("pageerror",e=>errors.push(String(e)));
  await page.setContent('<style>html,body{margin:0}body>svg{display:block;width:100%;height:auto}</style>'+svg);
  const labels=await page.locator("svg text").allTextContents();
  assert.deepEqual(labels,["pathfinder","Curve geometry. Boolean topology."]);
  await page.evaluate(()=>document.querySelector("svg").pauseAnimations());
  const setTime=t=>page.evaluate(t=>document.querySelector("svg").setCurrentTime(t),t);
  const snapshot=async t=>{await setTime(t);return page.evaluate(()=>{
    const el=id=>document.getElementById(id);
    const pos=id=>[el(id).x.animVal.value,el(id).y.animVal.value];
    const op=id=>Number(getComputedStyle(el(id)).opacity);
    return {upper:pos("upper"),lower:pos("lower"),surface:op("lower-surface"),detail:op("lower-detail"),
      cut:op("cut"),grain:[...document.querySelectorAll('use[id^="grain-"]')].map(e=>({x:e.x.animVal.value,y:e.y.animVal.value,opacity:Number(getComputedStyle(e).opacity)}))};
  });};
  let s=await snapshot(0);assert.deepEqual(s.upper,[0,0]);assert.deepEqual(s.lower,[0,0]);assert.equal(s.surface,1);assert.equal(s.cut,0);
  assert.ok(s.grain.every(g=>g.opacity===0));
  s=await snapshot(2);assert.ok(s.cut>.5);
  s=await snapshot(3.8);assert.deepEqual(s.upper,[-13,-6]);assert.deepEqual(s.lower,[13,6]);assert.equal(s.surface,1);
  s=await snapshot(6);assert.ok(s.surface<1&&s.surface>0);assert.ok(s.grain.some(g=>g.x>13&&g.opacity>0));
  s=await snapshot(8.9);assert.equal(s.surface,0);assert.equal(s.detail,0);
  s=await snapshot(11.7);assert.equal(s.surface,1);assert.equal(s.detail,1);assert.ok(s.grain.every(g=>g.opacity===0));
  s=await snapshot(14);assert.deepEqual(s.upper,[0,0]);assert.deepEqual(s.lower,[0,0]);
  const frameHashes=[];
  for(const t of [0,2,3.8,6,8.9,10.5,11.7,14]){
    await setTime(t);
    const png=await page.screenshot();
    frameHashes.push(hash(png));
    if(process.env.HERO_PREVIEWS==="1")writeFileSync(resolve("assets","hero-preview-"+String(t).replace(".","_")+".png"),png);
  }
  assert.ok(new Set(frameHashes).size>=6);
  await setTime(0);const first=hash(await page.screenshot());
  await setTime(16);assert.equal(hash(await page.screenshot()),first,"pixel-perfect loop seam");
  await page.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await page.locator("#motion").evaluate(e=>getComputedStyle(e).display),"none");
  assert.equal(await page.locator("#still").evaluate(e=>getComputedStyle(e).display),"inline");
  await setTime(0);const still=hash(await page.screenshot());
  await setTime(6);assert.equal(hash(await page.screenshot()),still);
  const src="data:image/svg+xml;base64,"+Buffer.from(svg).toString("base64");
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.setContent('<style>html,body{margin:0}img{display:block;width:100%;height:auto}</style><img id="hero" src="'+src+'">');
  await page.locator("#hero").evaluate(img=>img.decode());
  const image0=hash(await page.screenshot());
  await page.waitForTimeout(3800);
  assert.notEqual(hash(await page.screenshot()),image0,"SVG image mode must animate");
  // Verify README picture selection instead of assuming that media
  // emulation is propagated into a restricted SVG image document.
  const reduced=await browser.newPage({viewport:{width:1200,height:400},deviceScaleFactor:1,reducedMotion:"reduce"});
  const staticSrc="data:image/svg+xml;base64,"+Buffer.from(staticSvg).toString("base64");
  await reduced.setContent('<style>html,body{margin:0}img{display:block;width:100%;height:auto}</style><picture><source media="(prefers-reduced-motion: reduce)" srcset="'+staticSrc+'"><img id="hero" src="'+src+'"></picture>');
  await reduced.locator("#hero").evaluate(img=>img.decode());
  assert.equal(await reduced.locator("#hero").evaluate(img=>img.currentSrc),staticSrc);
  const imageStill=hash(await reduced.screenshot());await reduced.waitForTimeout(3800);
  assert.equal(hash(await reduced.screenshot()),imageStill);
  await reduced.close();
  assert.deepEqual(errors,[]);
  const report={svgSha256:hash(svg),browser:"Chromium "+browser.version(),viewport:[1200,400],checks:{
    visibleLabels:labels,areaConservation:true,cutAndSplit:true,cohortDissolution:true,reassembly:true,
    sampledFrames:frameHashes.length,distinctFrames:new Set(frameHashes).size,pixelIdenticalLoopSeam:true,
    inlineReducedMotion:true,imageModePlayback:true,reducedMotionPictureSource:true,noPageErrors:true}};
  writeFileSync("assets/hero-browser-verification.json",JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify(report));
}finally{await browser.close();}
