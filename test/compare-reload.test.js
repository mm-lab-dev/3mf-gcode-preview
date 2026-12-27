const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {EventEmitter}=require('node:events');

test('comparison reload rereads both files and disables stale text diffs on a structure result',async()=>{
  const handlers=new Map(),posts=[],workers=[],diffs=[];
  let receive,disposePanel,textProvider,reads=0,failRead=false,contents=new Uint8Array([1]);
  const uri=value=>({path:value,toString:()=>value});
  const vscode={
    RelativePattern:class {},
    EventEmitter:class {event=()=>{};fire(){};dispose(){}},
    env:{language:'ja'},ViewColumn:{Active:1},Uri:{parse:uri,joinPath:()=>uri('/dist')},
    window:{showErrorMessage:message=>{throw Error(message);},createWebviewPanel:()=>({
      onDidChangeViewState:()=>({dispose(){}}),
      webview:{cspSource:"'self'",asWebviewUri:value=>value.toString(),postMessage:message=>posts.push(message),onDidReceiveMessage:listener=>{receive=listener;return {dispose(){}};}},
      onDidDispose:listener=>{disposePanel=listener;}
    })},
    commands:{registerCommand:(name,handler)=>{handlers.set(name,handler);return {dispose(){}};},
      executeCommand:(...args)=>{diffs.push(args);}},
    workspace:{createFileSystemWatcher:()=>({onDidChange(){},onDidDelete(){},onDidCreate(){},dispose(){}}),
      textDocuments:[],registerTextDocumentContentProvider:(_scheme,provider)=>{textProvider=provider;return {dispose(){}};},
      onDidCloseTextDocument:()=>({dispose(){}}),fs:{
      stat:async()=>{if(failRead)throw Error('File unavailable');return {size:contents.length};},
      readFile:async()=>{reads++;return contents;}
    }}
  };
  class Worker extends EventEmitter {
    constructor(){super();this.messages=[];workers.push(this);}
    postMessage(message){this.messages.push(message);}
    terminate(){}
  }
  const original=Module._load;
  Module._load=function(name,...args){if(name==='vscode')return vscode;if(name==='node:worker_threads')return {Worker};return original.call(this,name,...args);};
  let registerComparison;
  try {({registerComparison}=require('../src/compare-panel'));}finally{Module._load=original;}
  registerComparison({subscriptions:[],extensionPath:'.',extensionUri:uri('/extension')});
  const a=uri('/a.gcode'),b=uri('/b.gcode');
  await handlers.get('3mfGcodePreview.compare')(a,[a,b]);
  assert.equal(reads,2);
  await receive({type:'ready'});
  assert.deepEqual([...workers[0].messages[0].files[0].bytes],[1]);
  await receive({type:'compare',plates:[0,0],precision:0});
  const comparisonId=workers[0].messages.at(-1).id;
  workers[0].emit('message',{type:'result',id:comparisonId,texts:['G90','G91']});
  await receive({type:'textDiff'});
  assert.equal(diffs.length,1);
  const [,leftSource,rightSource]=diffs[0];
  assert.equal(textProvider.provideTextDocumentContent(leftSource),'G90');
  assert.equal(textProvider.provideTextDocumentContent(rightSource),'G91');
  contents=new Uint8Array([2,3]);
  await receive({type:'reload'});
  assert.equal(reads,4);
  const init=workers[0].messages.at(-1);
  assert.equal(init.type,'init');
  assert.deepEqual([...init.files[0].bytes],[2,3]);
  assert.deepEqual([...init.files[1].bytes],[2,3]);
  assert.ok(posts.some(message=>message.type==='loading'));
  const structure={type:'structureResult',id:init.id,structures:[{settings:'<config/>'},undefined]};
  workers[0].emit('message',structure);
  assert.deepEqual(posts.at(-1),structure);
  workers[0].emit('message',{type:'result',id:comparisonId,texts:['stale','stale']});
  await receive({type:'displayed',id:init.id});
  await receive({type:'textDiff'});
  assert.equal(diffs.length,1);
  assert.equal(textProvider.provideTextDocumentContent(leftSource),'');
  assert.equal(textProvider.provideTextDocumentContent(rightSource),'');
  failRead=true;
  await receive({type:'reload'});
  assert.equal(posts.at(-1).type,'error');
  assert.equal(posts.at(-1).message,'File unavailable');
  assert.equal(workers[0].messages.length,3,'a failed read does not reinitialize with stale bytes');
  disposePanel();
});
