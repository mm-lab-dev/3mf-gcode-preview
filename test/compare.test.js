const test = require('node:test');
const assert = require('node:assert/strict');
const { comparePaths, parseComparison, summarize } = require('../src/compare');

const gcode = '; layer_height = 0.2\nG90\nM83\n;LAYER:0\nG1 Z0.2\nG1 X10 E1 F1200\nG1 Y10 E1\n';

test('comments and settings do not imply different executable commands', () => {
  const result = summarize('; name = A\n' + gcode, '; name = B\n' + gcode);
  assert.equal(result.textIdentical, false);
  assert.equal(result.commandsIdentical, true);
  assert.deepEqual(result.settings, [{ key: 'name', a: 'A', b: 'B' }]);
});

test('an inserted command reports a difference without shifting path matching', () => {
  const result = parseComparison(gcode, 'M106 S100\n' + gcode, 0);
  assert.equal(result.summary.commandsIdentical, false);
  assert.equal(result.comparison.counts[1], 0);
  assert.equal(result.comparison.counts[2], 0);
  assert.equal(result.comparison.counts[3], 0);
});

test('E changes and speed changes are marked on corresponding geometry', () => {
  const result = parseComparison(gcode, gcode.replace('X10 E1 F1200', 'X10 E2 F600'), 0);
  assert.ok(result.comparison.counts[3] > 0);
  assert.equal(result.comparison.counts[1], 0);
  assert.equal(result.comparison.counts[2], 0);
});

test('rounding changes overlay matching but never changes strict summary', () => {
  const changed = gcode.replaceAll('X10', 'X10.0001');
  assert.ok(parseComparison(gcode, changed, 0).comparison.counts[1] > 0);
  const rounded = parseComparison(gcode, changed, 0.001);
  assert.equal(rounded.comparison.counts[1], 0);
  assert.equal(rounded.summary.commandsIdentical, false);
});

function paths(speeds) {
  return {
    positions: Float32Array.from(speeds.flatMap(() => [0, 0, 0.2, 1, 0, 0.2])),
    types: new Uint8Array(speeds.length).fill(1), tools: new Uint16Array(speeds.length),
    speeds, widths: speeds.map(() => 0.4), heights: speeds.map(() => 0.2)
  };
}

test('duplicate segments consume one occurrence and prefer unchanged attributes', () => {
  const result = comparePaths(paths([10, 20, 30]), paths([20, 40]));
  assert.deepEqual(Array.from(result.classes[0]), [3, 0, 1]);
  assert.deepEqual(Array.from(result.classes[1]), [0, 3]);
  assert.deepEqual(result.counts, [1, 1, 0, 1]);
});

test('reverse direction and missing layers are not treated as identical paths', () => {
  const a = paths([10]), b = paths([10]);
  b.positions = Float32Array.from([1, 0, 0.2, 0, 0, 0.2]);
  assert.equal(comparePaths(a, b).counts[3], 1);
  b.positions = Float32Array.from([0, 0, 0.4, 1, 0, 0.4]);
  assert.deepEqual(comparePaths(a, b).counts, [0, 1, 1, 0]);
});
