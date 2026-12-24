const vscode=require('vscode');
const assert=require('node:assert/strict');
const {slicedArchive,modelArchive}=require('./fixtures');
const fs=require('node:fs/promises');
const path=require('node:path');
const {watchPreview}=require('../src/file-watch');

async function checkLocalWatcher() {
  const root=path.resolve(__dirname,'../test-results');
  await fs.mkdir(root,{recursive:true});
  const folder=await fs.mkdtemp(path.join(root,'preview-watch-'));
  const file=path.join(folder,'test [1].gcode');
  const uri=vscode.Uri.file(file);
  const panel={visible:true,onDidChangeViewState:()=>new vscode.Disposable(()=>{})};
  const notices=[];
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function expectNotice(state) {
    for(let i=0;i<60 && notices.at(-1)!==state;i++) await wait(100);
    assert.equal(notices.at(-1),state);
  }
  let watch;
  try {
    await fs.writeFile(file,'G1 X1');
    watch=watchPreview(vscode,panel,[uri],msg=>notices.push(msg.statuses[0]));
    watch.displayed([await vscode.workspace.fs.stat(uri)],watch.snapshot());
    await wait(1500);
    assert.deepEqual(notices,[]);
    await fs.writeFile(file,'G1 X2');
    await expectNotice('changed');
    await fs.unlink(file);
    await expectNotice('deleted');
    await fs.writeFile(file,'G1 X3');
    await expectNotice('changed');
  } finally {
    watch?.dispose();
    await fs.rm(file,{force:true});
    await fs.rmdir(folder);
  }
}
async function run() {
  await checkLocalWatcher();
  const data=new Map([['/sliced.3mf',slicedArchive()],['/model.3mf',modelArchive()]]), changes=new vscode.EventEmitter(); let reads=0,writes=0;
  const provider={ onDidChangeFile:changes.event, watch:()=>new vscode.Disposable(()=>{}), stat:uri=>({type:vscode.FileType.File,ctime:0,mtime:0,size:data.get(uri.path).length}), readFile:uri=>{reads++;return data.get(uri.path);}, readDirectory:()=>[], createDirectory:()=>{writes++;throw Error('read only');}, writeFile:()=>{writes++;throw Error('read only');}, delete:()=>{writes++;throw Error('read only');}, rename:()=>{writes++;throw Error('read only');} };
  const registration=vscode.workspace.registerFileSystemProvider('layer-viewer-test',provider,{isReadonly:true});
  async function switchAwayAndBack() {
    const before=reads, viewType=vscode.window.tabGroups.activeTabGroup.activeTab.input.viewType;
    const temporary=await vscode.workspace.openTextDocument({content:'Temporary tab for preview retention check.'});
    await vscode.window.showTextDocument(temporary,{preview:false});
    const temporaryTab=vscode.window.tabGroups.activeTabGroup.activeTab;
    await new Promise(resolve=>setTimeout(resolve,600));
    await vscode.commands.executeCommand('workbench.action.previousEditor');
    await new Promise(resolve=>setTimeout(resolve,1600));
    assert.equal(vscode.window.tabGroups.activeTabGroup.activeTab.input.viewType,viewType);
    assert.equal(reads,before,'returning to a preview tab must not reread its file');
    await vscode.window.tabGroups.close(temporaryTab);
  }
  try {
    const extension=vscode.extensions.getExtension('mm-lab.3mf-gcode-preview'); assert.ok(extension); await extension.activate();
    assert.ok((await vscode.commands.getCommands()).includes('3mfGcodePreview.open'));
    for(const name of ['sliced','model']) {
      await vscode.commands.executeCommand('3mfGcodePreview.open',vscode.Uri.parse(`layer-viewer-test:/${name}.3mf`));
      await new Promise(resolve=>setTimeout(resolve,2000));
      assert.ok(vscode.window.tabGroups.all.flatMap(g=>g.tabs).some(tab=>tab.input instanceof vscode.TabInputCustom && tab.input.viewType==='3mfGcodePreview.editor'));
      await switchAwayAndBack();
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    }
    assert.ok(reads>=2,`expected webview handshake to read both files; actual ${reads}`); assert.equal(writes,0);
    data.set('/second.3mf', slicedArchive());
    const beforeComparison = reads;
    await vscode.commands.executeCommand('3mfGcodePreview.compare',
      vscode.Uri.parse('layer-viewer-test:/sliced.3mf'),
      [vscode.Uri.parse('layer-viewer-test:/sliced.3mf'), vscode.Uri.parse('layer-viewer-test:/second.3mf')]);
    await new Promise(resolve=>setTimeout(resolve,2000));
    assert.ok(reads>=beforeComparison+2, 'Explorer-style multi-selection reads both files');
    assert.ok(vscode.window.tabGroups.all.flatMap(g=>g.tabs).some(tab=>
      tab.input instanceof vscode.TabInputWebview && tab.input.viewType.includes('3mfGcodePreview.compare')));
    await switchAwayAndBack();
    assert.equal(writes,0);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    console.log('PASS extension host: activation, preview, Explorer-style two-file comparison, retained tabs without input rereads, no input writes.');
  } finally { registration.dispose();changes.dispose(); }
}
module.exports={run};
