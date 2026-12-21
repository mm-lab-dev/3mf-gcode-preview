const test = require('node:test');
const assert = require('node:assert/strict');
const { Worker } = require('node:worker_threads');
const { once } = require('node:events');
const { zipSync, strToU8 } = require('fflate');
const gcode = 'G90\nM83\n;LAYER:0\nG1 Z0.2\nG1 X10 E1 F1200\n';
test('comparison worker selects embedded plates and rejects model-only inputs', async () => {
  const worker = new Worker(require.resolve('../dist/compare-worker.js'));
  try {
    const send = async message => {
      const received = once(worker, 'message');
      worker.postMessage(message);
      return (await received)[0];
    };
    const archive = zipSync({ 'Metadata/plate_2.gcode': strToU8(gcode + 'M106 S1\n'), 'Metadata/plate_1.gcode': strToU8(gcode) });
    const plates = await send({ type: 'init', files: [{ name: 'left.3mf', bytes: archive }, { name: 'right.gcode', bytes: strToU8(gcode) }] });
    assert.equal(plates.type, 'plates');
    assert.equal(plates.plates[0][0], 'Metadata/plate_1.gcode');
    const result = await send({ type: 'compare', plates: [0, 0], precision: 0, id: 4 });
    assert.equal(result.summary.commandsIdentical, true);
    assert.equal(result.gcodeHashes[0], result.gcodeHashes[1]);
    assert.notEqual(result.fileHashes[0], result.fileHashes[1]);
    const different = await send({ type: 'compare', plates: [1, 0], precision: 0, id: 5 });
    assert.equal(different.summary.commandsIdentical, false);
    const error = await send({ type: 'init', files: [{ name: 'model.3mf', bytes: zipSync({ '3D/3dmodel.model': strToU8('<model/>') }) }] });
    assert.equal(error.type, 'error');
    assert.match(error.message, /No sliced G-code/);
  } finally { await worker.terminate(); }
});
