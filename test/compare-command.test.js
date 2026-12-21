const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('comparison command accepts Explorer multi-selection and rejects invalid selections before reading', async () => {
  const handlers = new Map(), errors = [];
  let reads = 0;
  const vscode = {
    EventEmitter: class { event = () => {}; dispose() {} },
    env: { language: 'ja' },
    window: { showErrorMessage: message => errors.push(message) },
    commands: { registerCommand: (name, handler) => { handlers.set(name, handler); return { dispose() {} }; } },
    workspace: {
      registerTextDocumentContentProvider: () => ({ dispose() {} }),
      onDidCloseTextDocument: () => ({ dispose() {} }),
      fs: { stat: () => { reads++; throw Error('Unexpected read'); } }
    }
  };
  const original = Module._load;
  let registerComparison;
  Module._load = function(id, ...args) { return id === 'vscode' ? vscode : original.call(this, id, ...args); };
  try { ({ registerComparison } = require('../src/compare-panel')); }
  finally { Module._load = original; }
  registerComparison({ subscriptions: [] });
  const command = handlers.get('3mfGcodePreview.compare');
  const file = name => ({ path: '/' + name, toString: () => 'test:/' + name });
  const a = file('a.gcode'), b = file('b.3mf');
  await command(a, [a]);
  await command(a, [a, a]);
  await command(a, [a, b, file('c.gcode')]);
  await command(a, [a, file('c.txt')]);
  assert.equal(reads, 0);
  assert.equal(errors.length, 4);
  const manifest = require('../package.json');
  assert.ok(manifest.contributes.commands.some(c => c.command === '3mfGcodePreview.compare'));
  assert.ok(manifest.contributes.menus['explorer/context'].some(item => item.command === '3mfGcodePreview.compare'));
});
