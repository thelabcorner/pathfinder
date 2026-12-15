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
