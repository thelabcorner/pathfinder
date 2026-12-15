import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {createSvgEngine} from '../typescript/dist/index.js';
const require=createRequire(import.meta.url);
const wasm=require('../wasm/pkg/pathfinder_research.js');
const cli=process.platform==='win32'?'target/release/pathfinder.exe':'target/release/pathfinder';
const svg='<svg><g transform="translate(4 5)" fill="red"><rect width="10" height="10"/><rect x="5" width="10" height="10"/></g></svg>';
for (const backend of ['grid','curves']) {
  for (const operation of ['union','difference','intersection','xor','minusBack','divide','trim','merge','crop','outline']) {
    const request={svg,operation,backend,...(backend==='grid'?{grid_size:1e-6}:{epsilon:1e-6})};
    const p=spawnSync(cli,['--svg'],{input:JSON.stringify(request),encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);
    const native=JSON.parse(p.stdout);
    const result=createSvgEngine(wasm)(request);
    assert.deepEqual(result,native);
  }
}
console.log('20 SVG CLI/WASM/TypeScript operation cases passed');

const raw=spawnSync(cli,['--svg-xml','union','grid','0.001'],{input:svg,encoding:'utf8'});
assert.equal(raw.status,0,raw.stderr);
assert.equal(raw.stdout.trim(),createSvgEngine(wasm)({svg,operation:'union',backend:'grid',curve_tolerance:0.001}).svg.trim());
console.log('Raw SVG CLI smoke test passed');

const documentSvg='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><linearGradient id="g"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient><clipPath id="c"><rect width="30" height="20"/></clipPath><rect id="r" width="15" height="15"/></defs><style>.paint{fill:url(#g)}</style><g clip-path="url(#c)" transform="translate(5 4)"><use href="#r" class="paint"/><rect x="8" width="15" height="15" fill="#000001"/></g></svg>';
for(const backend of ['grid','curves']){
  for(const operation of ['union','difference','intersection','xor','minusBack','divide','trim','merge','crop','outline']){
    const request={svg:documentSvg,document:true,operation,backend,...(backend==='grid'?{grid_size:1e-6,curve_tolerance:.001}:{epsilon:1e-6})};
    const p=spawnSync(cli,['--svg'],{input:JSON.stringify(request),encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);
    assert.deepEqual(createSvgEngine(wasm)(request),JSON.parse(p.stdout));
  }
}
const docRaw=spawnSync(cli,['--svg-document','union','grid','0.001'],{input:documentSvg,encoding:'utf8'});
assert.equal(docRaw.status,0,docRaw.stderr);
assert.equal(docRaw.stdout.trim(),createSvgEngine(wasm)({svg:documentSvg,document:true,operation:'union',backend:'grid',curve_tolerance:0.001}).svg.trim());
console.log('20 normalized document CLI/WASM/TypeScript operation cases and raw document CLI passed');

const retainedSvg='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="4" height="4"><rect width="2" height="4" fill="red"/></pattern><mask id="m"><rect width="100" height="100" fill="white" opacity=".5"/></mask><filter id="f"><feGaussianBlur stdDeviation="1"/></filter></defs><g opacity=".5" mask="url(#m)" filter="url(#f)"><rect width="10" height="10" fill="url(#p)"/><rect x="5" width="10" height="10" fill="blue"/></g></svg>';
for(const backend of ['grid','curves']){
  for(const operation of ['union','intersection','difference','minusBack','xor']){
    const request={svg:retainedSvg,document:true,retain_appearance:true,operation,backend,...(backend==='grid'?{grid_size:1e-6,curve_tolerance:.001}:{epsilon:1e-6})};
    const p=spawnSync(cli,['--svg'],{input:JSON.stringify(request),encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);
    const result=createSvgEngine(wasm)(request);
    assert.deepEqual(result,JSON.parse(p.stdout));
    assert.equal(result.appearance_semantics,'source-composite-clipped-to-geometric-set');
    assert.ok(result.svg.includes('<pattern'));
    assert.ok(result.svg.includes('<mask'));
    assert.ok(result.svg.includes('<filter'));
  }
}
const retainedRaw=spawnSync(cli,['--svg-appearance','union','grid','0.001'],{input:retainedSvg,encoding:'utf8'});
assert.equal(retainedRaw.status,0,retainedRaw.stderr);
assert.equal(retainedRaw.stdout.trim(),createSvgEngine(wasm)({svg:retainedSvg,document:true,retain_appearance:true,operation:'union',backend:'grid',curve_tolerance:0.001}).svg.trim());
const cssStroke='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><style>.pen {vector-effect:non-scaling-stroke}</style><g transform="scale(2 3)"><path class="pen" d="M5 5H15" stroke="red" stroke-width="4" fill="none"/></g><rect x="10" y="14" width="1" height="1"/></svg>';
for(const retain_appearance of [false,true]){
  const request={svg:cssStroke,document:true,retain_appearance,operation:'union',backend:'grid',curve_tolerance:.001};
  const p=spawnSync(cli,['--svg'],{input:JSON.stringify(request),encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  assert.deepEqual(createSvgEngine(wasm)(request),JSON.parse(p.stdout));
}
console.log('12 retained-appearance/non-scaling stroke parity cases and raw appearance CLI passed');
