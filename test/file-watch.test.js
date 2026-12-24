const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { watchPreview } = require('../src/file-watch');

function setup(t) {
  const listeners = [], messages = [];
  const files = ['a.gcode', 'b.gcode.3mf'];
  const stats = files.map(() => ({ mtime: 1, size: 10 }));
  const panel = { visible: true, onDidChangeViewState(fn) {
    this.change = fn;
    return { dispose() { panel.change = undefined; } };
  }};
  const vscode = {
    RelativePattern: class {},
    Uri: { joinPath: () => '/' },
    workspace: {
      createFileSystemWatcher() {
        const events = {};
        listeners.push(events);
        return {
          onDidChange(fn) { events.change = fn; },
          onDidCreate(fn) { events.create = fn; },
          onDidDelete(fn) { events.delete = fn; },
          dispose() { events.disposed = true; }
        };
      },
      fs: { async stat(file) {
        const stat = stats[files.indexOf(file)];
        if (!stat) throw Object.assign(Error(), { code: 'FileNotFound' });
        return stat;
      }}
    }
  };
  const monitor = watchPreview(vscode, panel, files, msg => messages.push(msg.statuses), 2);
  monitor.displayed(stats, monitor.snapshot());
  t.after(() => monitor.dispose());
  return { panel, files, stats, listeners, messages, monitor };
}

test('coalesces replacement events, tracks each side and does not repeat a dismissed notice', async t => {
  const { files, listeners, panel, stats, messages } = setup(t);
  listeners[0].change('unrelated');
  listeners[1].delete(files[1]);
  listeners[1].create(files[1]);
  listeners[1].change(files[1]);
  await wait(25);
  assert.deepEqual(messages, [[null, 'changed']]);
  panel.change();
  await wait(25);
  assert.equal(messages.length, 1);
  stats[0] = null;
  listeners[0].delete(files[0]);
  await wait(25);
  assert.deepEqual(messages.at(-1), ['deleted', 'changed']);
  stats[0] = { mtime: 2, size: 10 };
  listeners[0].create(files[0]);
  await wait(25);
  assert.deepEqual(messages.at(-1), ['changed', 'changed']);
});

test('tab return delivers hidden updates and detects missed size changes using only stat', async t => {
  const { files, listeners, panel, stats, messages } = setup(t);
  panel.visible = false;
  listeners[0].change(files[0]);
  await wait(25);
  assert.deepEqual(messages, []);
  stats[1].size++;
  panel.visible = true;
  panel.change();
  await wait(25);
  assert.deepEqual(messages, [['changed', null], ['changed', 'changed']]);
});

test('successful display acknowledges only the version read and closing cancels pending events', async t => {
  const { files, listeners, panel, stats, messages, monitor } = setup(t);
  const before = monitor.snapshot();
  listeners[0].change(files[0]);
  monitor.displayed(stats, before);
  await wait(25);
  assert.deepEqual(messages, [['changed', null]]);
  monitor.displayed(stats, monitor.snapshot());
  assert.deepEqual(messages.at(-1), [null, null]);
  listeners[1].change(files[1]);
  monitor.dispose();
  await wait(25);
  assert.equal(messages.length, 2);
  assert.ok(listeners.every(listener => listener.disposed));
  assert.equal(panel.change, undefined);
});
