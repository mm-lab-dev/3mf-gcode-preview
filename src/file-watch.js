const signature = stat => stat.mtime + '/' + stat.size;

// Keep watching the directory across delete/rename/recreate saves.
function watchPreview(vscode, panel, files, post, delay = 400) {
  const entries = files.map(uri => ({ uri, revision: 0, status: null }));
  const subscriptions = [];
  let disposed = false, pending = false, ready = false;

  function publish() {
    pending = true;
    if (!ready || panel.visible === false || disposed) return;
    pending = false;
    post({ type: 'fileStatus', statuses: entries.map(entry => entry.status) });
  }

  function check(entry, changed = false) {
    if (disposed) return;
    if (changed) entry.revision++;
    clearTimeout(entry.timer);
    const revision = entry.revision;
    const sequence = entry.sequence = (entry.sequence ?? 0) + 1;
    entry.timer = setTimeout(async () => {
      let stamp;
      try {
        stamp = signature(await vscode.workspace.fs.stat(entry.uri));
      } catch (error) {
        if (!['FileNotFound', 'ENOENT'].includes(error.code)) return;
        stamp = null;
      }
      if (disposed || sequence !== entry.sequence) return;
      if (entry.stamp === stamp && entry.observed === revision) return;
      entry.stamp = stamp;
      entry.observed = revision;
      entry.status = stamp === null ? 'deleted' : 'changed';
      publish();
    }, delay);
  }

  for (const entry of entries) {
    const { uri } = entry;
    const key = file => process.platform === 'win32' && file.scheme === 'file'
      ? file.fsPath.toLowerCase() : file.toString();
    const receive = file => { if (key(file) === key(uri)) check(entry, true); };
    const pattern = new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), '*');
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);
    subscriptions.push(watcher);
    watcher.onDidChange(receive);
    watcher.onDidCreate(receive);
    watcher.onDidDelete(receive);
  }
  subscriptions.push(panel.onDidChangeViewState(() => {
    if (!panel.visible) return;
    if (pending) publish();
    entries.forEach(entry => check(entry));
  }));

  return {
    // Snapshot before reading. A save during parsing still needs a notification.
    snapshot() { return entries.map(entry => entry.revision); },
    displayed(stats, revisions) {
      ready = true;
      const hadNotice = entries.some(entry => entry.status);
      entries.forEach((entry, i) => {
        entry.stamp = signature(stats[i]);
        entry.observed = revisions[i];
        entry.status = null;
        check(entry);
      });
      if (hadNotice || pending) publish();
    },
    dispose() {
      disposed = true;
      entries.forEach(entry => clearTimeout(entry.timer));
      subscriptions.forEach(subscription => subscription.dispose());
    }
  };
}
module.exports = { watchPreview };
