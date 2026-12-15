// Browser evidence for the compiled SVG, including external-image semantics.
// Use PHASOR's installed playwright-core; no additional runtime dependency.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
const phasor=resolve(process.env.PHASOR_DIR??"../Phasor");
const {chromium}=await import(pathToFileURL(resolve(phasor,"node_modules/playwright-core/index.mjs")).href);
const chrome=process.env.CHROME_PATH??(process.platform==="win32"?"C:/Program Files/Google/Chrome/Application/chrome.exe":undefined);
if(chrome&&!existsSync(chrome))throw Error("Set CHROME_PATH to an installed Chromium browser");
const svg=readFileSync("assets/pathfinder.svg","utf8"),provenance=JSON.parse(readFileSync("assets/hero-provenance.json","utf8"));
const hash=b=>createHash("sha256").update(b).digest("hex");
assert.equal(hash(svg),provenance.svgSha256);
assert.ok(Buffer.byteLength(svg)<50000);
assert.equal((svg.match(/<animate\b/g)??[]).length,11);
assert.ok(!/<(?:script|image|foreignObject|animateTransform)\b|(?:href|src)="(?!#)/i.test(svg));
const browser=await chromium.launch({headless:true,...(chrome?{executablePath:chrome}:{})});
try{
  const page=await browser.newPage({viewport:{width:1200,height:400},deviceScaleFactor:1});
  const errors=[];
  page.on("pageerror",e=>errors.push(String(e)));
  await page.setContent('<style>html,body{margin:0}svg{display:block;width:100%;height:auto}</style>'+svg);
  await page.evaluate(()=>document.querySelector("svg").pauseAnimations());
  const setTime=t=>page.evaluate(t=>document.querySelector("svg").setCurrentTime(t),t);
  const snapshot=async t=>{
    await setTime(t);
    return page.evaluate(()=>({
      opacity:["01","02","03","04"].map(i=>Number(getComputedStyle(document.getElementById("state-"+i)).opacity)),
      width:["01","02","03","04"].map(i=>document.getElementById("sweep-"+i).width.animVal.value),
      scanner:document.getElementById("scanner").x1.animVal.value,
      scanOpacity:Number(getComputedStyle(document.getElementById("scanner")).opacity)
    }));
  };
  const holds=[];
  for(const [i,t] of [1,4.5,8.5,12.5].entries()){
    const s=await snapshot(t);
    assert.deepEqual(s.opacity,[0,1,2,3].map(j=>Number(j===i)));
    assert.equal(s.width[i],515);
    assert.equal(s.scanOpacity,0);
    holds.push(hash(await page.screenshot()));
  }
  assert.equal(new Set(holds).size,4);
  const mid=await snapshot(2.625);
  assert.ok(Math.abs(mid.width[1]-257.5)<.01);
  assert.ok(Math.abs(mid.scanner-862.5)<.01);
  assert.ok(mid.scanOpacity>.5);
  await setTime(0);
  const first=hash(await page.screenshot());
  await setTime(16);
  assert.equal(hash(await page.screenshot()),first,"pixel-perfect loop seam");
  await page.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await page.locator("#motion").evaluate(e=>getComputedStyle(e).display),"none");
  assert.equal(await page.locator("#still").evaluate(e=>getComputedStyle(e).display),"inline");
  await setTime(0);const still=hash(await page.screenshot());
  await setTime(8.5);assert.equal(hash(await page.screenshot()),still);
  // Test image embedding separately. SMIL playback inside an img is
  // restricted differently from inline SVG and is what README uses.
  const src="data:image/svg+xml;base64,"+Buffer.from(svg).toString("base64");
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.setContent('<style>html,body{margin:0}img{display:block;width:100%;height:auto}</style><img id="hero" src="'+src+'">');
  await page.locator("#hero").evaluate(img=>img.decode());
  const image0=hash(await page.screenshot());
  await page.waitForTimeout(3500);
  const image1=hash(await page.screenshot());
  assert.notEqual(image1,image0,"SVG image mode must animate");
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.waitForTimeout(100);
  const imageStill=hash(await page.screenshot());
  await page.waitForTimeout(1500);
  assert.equal(hash(await page.screenshot()),imageStill,"SVG image reduced motion must remain static");
  assert.deepEqual(errors,[]);
  const report={svgSha256:hash(svg),browser:"Chromium "+browser.version(),viewport:[1200,400],checks:{
    phaseHolds:4,synchronizedSweep:true,pixelIdenticalLoopSeam:true,inlineReducedMotion:true,
    imageModePlayback:true,imageModeReducedMotion:true,noPageErrors:true
  }};
  writeFileSync("assets/hero-browser-verification.json",JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify(report));
}finally{await browser.close();}