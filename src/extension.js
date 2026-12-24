const vscode = require('vscode');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { Worker } = require('node:worker_threads');
const { getHtml } = require('./html');
const { checkInputSize } = require('./size-limits');
const { normalizeDisplaySettings } = require('./display-settings');
const { registerComparison } = require('./compare-panel');
const { watchPreview } = require('./file-watch');
const DISPLAY_SETTINGS_KEY = 'displaySettings.v1';
function activate(context) {
  registerComparison(context);
  let displaySettings = normalizeDisplaySettings(context.globalState.get(DISPLAY_SETTINGS_KEY));
  let settingsWrite = Promise.resolve();
  const previews = new Set();
  const provider = {
    async openCustomDocument(uri) { return { uri, dispose() {} }; },
    async resolveCustomEditor(document, panel) {
      const root = vscode.Uri.joinPath(context.extensionUri, 'dist');
      panel.webview.options = { enableScripts: true, localResourceRoots: [root] };
      panel.webview.html = getHtml({ scriptUri: panel.webview.asWebviewUri(vscode.Uri.joinPath(root, 'webview.js')), styleUri: panel.webview.asWebviewUri(vscode.Uri.joinPath(root, 'webview.css')), cspSource: panel.webview.cspSource, nonce: randomBytes(18).toString('hex'), language:vscode.env.language });
      let worker, bytes, disposed = false, selectionId = 0, generation = 0;
      const post = message => { if (!disposed) panel.webview.postMessage(message); };
      const watch = watchPreview(vscode, panel, [document.uri], post);
      let plates = [], selectedName, loaded;
      previews.add(post);
      async function load() {
        const current = ++generation; selectionId++;
        const revisions = watch.snapshot();
        loaded = undefined;
        if (worker) { void worker.terminate(); worker = undefined; }
        try {
          post({ type: 'loading' });
          const stat = await vscode.workspace.fs.stat(document.uri);
          checkInputSize(stat.size, document.uri.path);
          const read = await vscode.workspace.fs.readFile(document.uri);
          if (disposed || current !== generation) return;
          loaded = { stat, revisions };
          bytes = read;
          worker = new Worker(path.join(context.extensionPath, 'dist', 'worker.js'));
          const currentWorker = worker;
          worker.on('message', message => {
            if (disposed || current !== generation) return;
            if (message.type === 'archive') {
              plates = message.plates;
              const index = Math.max(0, plates.indexOf(selectedName));
              selectedName = plates[index];
              post({ type: 'archive', plates, index, structure: message.structure, filename: path.basename(document.uri.path) });
              if (plates.length) currentWorker.postMessage({ type: 'plate', index, id: ++selectionId });
              else post({ type: 'model', generation: current, bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64') });
              bytes = undefined;
            } else if (message.type === 'toolpath' && message.id === selectionId) {
              // VS Code messages are JSON: explicitly encode packed arrays.
              for (const key of ['positions','types','sourceTypes','speeds','tools','lines','widths','displayWidths','heights','dimensionSources','eventPositions','eventKinds','eventIndices','eventLayers']) {
                const value = message.data[key]; message.data[key] = Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64');
              }
              post({ ...message, generation: current });
            } else if (message.type === 'error' && (message.id === undefined || message.id === selectionId)) post(message);
          });
          worker.on('error', error => { if (current === generation) post({ type: 'error', message: error.message }); });
          worker.postMessage({ type: 'init', bytes: read, filename: path.basename(document.uri.path) });
        } catch (error) { if (current === generation) post({ type: 'error', message: error.message }); }
      }
      const receiver = panel.webview.onDidReceiveMessage(message => {
        if (message?.type === 'ready') { post({ type: 'displaySettings', settings: displaySettings }); void load(); }
        else if (message?.type === 'reload') void load();
        else if (message?.type === 'displayed' && message.generation === generation && loaded) {
          watch.displayed([loaded.stat], loaded.revisions);
          loaded = undefined;
        }
        else if (message?.type === 'displaySettingsChanged') {
          const next = normalizeDisplaySettings(message.settings);
          if (JSON.stringify(next) === JSON.stringify(displaySettings)) return;
          displaySettings = next;
          for (const preview of previews) if (preview !== post) preview({ type: 'displaySettings', settings: next });
          settingsWrite = settingsWrite.then(() => context.globalState.update(DISPLAY_SETTINGS_KEY, next))
            .catch(error => console.error('Could not save display settings:', error));
        }
        else if (message?.type === 'plate' && Number.isInteger(message.index) && message.index >= 0 && worker) {
          selectedName = plates[message.index];
          worker.postMessage({ type: 'plate', index: message.index, id: ++selectionId });
        }
      });
      panel.onDidDispose(() => { disposed = true; watch.dispose(); previews.delete(post); generation++; receiver.dispose(); if (worker) void worker.terminate(); });
    }
  };
  context.subscriptions.push(vscode.window.registerCustomEditorProvider('3mfGcodePreview.editor', provider, { supportsMultipleEditorsPerDocument: true, webviewOptions: { retainContextWhenHidden: true } }));
  context.subscriptions.push(vscode.commands.registerCommand('3mfGcodePreview.open', async uri => {
    if (!uri) { const selected = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { '3MF / G-code': ['3mf', 'gcode'] } }); uri = selected?.[0]; }
    if (uri) await vscode.commands.executeCommand('vscode.openWith', uri, '3mfGcodePreview.editor');
  }));
}
module.exports = { activate };
