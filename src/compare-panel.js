const vscode = require('vscode');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { Worker } = require('node:worker_threads');
const { checkInputSize } = require('./size-limits');
const { getCompareHtml } = require('./compare-html');
const {comparisonTranslator}=require('./compare-i18n');
const {localeFor,translator,localizeDiagnostic}=require('./i18n');
const { normalizeDisplaySettings } = require('./display-settings');
const { watchPreview } = require('./file-watch');

function registerComparison(context) {
  const documents = new Map();
  const activeDocuments = new Set();
  const changes = new vscode.EventEmitter();
  context.subscriptions.push(changes);
  context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('gcode-compare', {
    onDidChange: changes.event,
    provideTextDocumentContent: uri => documents.get(uri.toString()) ?? ''
  }));
  context.subscriptions.push(vscode.workspace.onDidCloseTextDocument(document => {
    const key = document.uri.toString();
    if (!activeDocuments.has(key)) documents.delete(key);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('3mfGcodePreview.compare', async (uri, selected) => {
    const locale=localeFor(vscode.env.language), t=comparisonTranslator(locale), diagnostic=translator(locale);
    const fail = message => vscode.window.showErrorMessage(localizeDiagnostic(message,diagnostic,locale));
    let files = Array.isArray(selected) && selected.length ? selected : uri ? [uri] : [];
    if (!files.length) files = await vscode.window.showOpenDialog({
      canSelectMany: true, filters: { '3MF / G-code': ['3mf', 'gcode'] },
      title: t('selectFiles')
    }) ?? [];
    if (!files.length) return;
    if (files.length !== 2 || files.some(f => !/\.(3mf|gcode)$/i.test(f.path)) ||
        files[0].toString() === files[1].toString()) {
      return fail(t('invalidFiles'));
    }
    try {
      const readFiles = () => Promise.all(files.map(async file => {
        const stat = await vscode.workspace.fs.stat(file);
        checkInputSize(stat.size, file.path);
        return { name: path.basename(file.path), stat, bytes: await vscode.workspace.fs.readFile(file) };
      }));
      let contents = await readFiles();
      const panel = vscode.window.createWebviewPanel('3mfGcodePreview.compare',
        t('title'), vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
      const root = vscode.Uri.joinPath(context.extensionUri, 'dist');
      panel.webview.options = { enableScripts: true, localResourceRoots: [root] };
      const worker = new Worker(path.join(context.extensionPath, 'dist', 'compare-worker.js'));
      const token = randomBytes(12).toString('hex');
      const sources = files.map((file, i) => vscode.Uri.parse(
        'gcode-compare:/' + token + '/' + i + '/' + encodeURIComponent(path.basename(file.path) + '.txt')));
      sources.forEach(source => activeDocuments.add(source.toString()));
      let disposed = false, request = 0, textsReady = false;
      const post = value => { if (!disposed) void panel.webview.postMessage(value); };
      const watch = watchPreview(vscode, panel, files, post);
      let revisions = watch.snapshot();
      const receiver = panel.webview.onDidReceiveMessage(async message => {
        if (message?.type === 'ready') {
          post({type:'displaySettings',settings:normalizeDisplaySettings(context.globalState?.get('displaySettings.v1'))});
          post({ type: 'files', names: contents.map(f => f.name), uris: files.map(f => f.toString()) });
          worker.postMessage({ type: 'init', files: contents, id: request });
        } else if (message?.type === 'displayed' && message.id === request && revisions) {
          watch.displayed(contents.map(file => file.stat), revisions);
          revisions = undefined;
        } else if (message?.type === 'displaySettingsChanged') {
          await context.globalState?.update('displaySettings.v1',normalizeDisplaySettings(message.settings));
        } else if (message?.type === 'reload') {
          textsReady=false;
          const current=++request;
          const snapshot=watch.snapshot();
          post({type:'loading'});
          try {
            const fresh=await readFiles();
            if(disposed||current!==request) return;
            contents=fresh;
            revisions=snapshot;
            worker.postMessage({type:'init',files:contents,id:current});
          } catch(error) {if(!disposed&&current===request) post({type:'error',message:error.message});}
        } else if (message?.type === 'compare') {
          textsReady = false;
          worker.postMessage({ type: 'compare', plates: message.plates, precision: message.precision, id: ++request });
        } else if (message?.type === 'textDiff' && textsReady) {
          try {
            await vscode.commands.executeCommand('vscode.diff', sources[0], sources[1],
              contents.map(f => f.name).join(' ↔ '));
          } catch (error) { post({ type: 'error', message: error.message }); }
        } else if (message?.type === 'source' && textsReady && [0, 1].includes(message.side) &&
                   Number.isInteger(message.line) && message.line > 0) {
          try {
            const line = message.line - 1;
            await vscode.window.showTextDocument(sources[message.side], {
              selection: new vscode.Range(line, 0, line, 0), preview: true
            });
          } catch (error) { post({ type: 'error', message: error.message }); }
        }
      });
      worker.on('message', message => {
        if (disposed || (message.id !== undefined && message.id !== request)) return;
        if (message.type === 'result') {
          message.texts.forEach((text, i) => {
            documents.set(sources[i].toString(), text);
            changes.fire(sources[i]);
          });
          textsReady = true;
          const { texts, ...result } = message;
          post(result);
        } else {
          if (message.type === 'structureResult') {
            textsReady = false;
            for (const source of sources) if (documents.delete(source.toString())) changes.fire(source);
          }
          post(message);
        }
      });
      worker.on('error', error => post({ type: 'error', message: error.message }));
      worker.on('exit', code => {
        if (!disposed && code !== 0) post({ type: 'error', message: 'Comparison worker exited: ' + code });
      });
      panel.onDidDispose(() => {
        disposed = true;
        watch.dispose();
        receiver.dispose();
        void worker.terminate();
        for (const source of sources) {
          const key = source.toString();
          activeDocuments.delete(key);
          if (!vscode.workspace.textDocuments.some(doc => doc.uri.toString() === key)) documents.delete(key);
        }
      });
      context.subscriptions.push({ dispose: () => { if (!disposed) panel.dispose(); } });
      panel.webview.html = getCompareHtml({
        scriptUri: panel.webview.asWebviewUri(vscode.Uri.joinPath(root, 'compare-webview.js')),
        styleUri: panel.webview.asWebviewUri(vscode.Uri.joinPath(root, 'webview.css')),
        comparisonStyleUri: panel.webview.asWebviewUri(vscode.Uri.joinPath(root, 'compare.css')),
        cspSource: panel.webview.cspSource, nonce: randomBytes(18).toString('hex'), language: vscode.env.language
      });
    } catch (error) { await fail(error.message); }
  }));
}
module.exports = { registerComparison };
