const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {EventEmitter}=require('node:events');

test('manual comparison reload rereads both current files and reports read errors',async()=>{
  const handlers=new Map(),posts=[],workers=[];
  let receive,disposePanel,reads=0,failRead=false,contents=new Uint8Array([1]);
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
    commands:{registerCommand:(name,handler)=>{handlers.set(name,handler);return {dispose(){}};}},
    workspace:{createFileSystemWatcher:()=>({onDidChange(){},onDidDelete(){},onDidCreate(){},dispose(){}}),
      textDocuments:[],registerTextDocumentContentProvider:()=>({dispose(){}}),onDidCloseTextDocument:()=>({dispose(){}}),fs:{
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
  contents=new Uint8Array([2,3]);
  await receive({type:'reload'});
  assert.equal(reads,4);
  assert.equal(workers[0].messages[1].type,'init');
  assert.deepEqual([...workers[0].messages[1].files[0].bytes],[2,3]);
  assert.deepEqual([...workers[0].messages[1].files[1].bytes],[2,3]);
  assert.ok(posts.some(message=>message.type==='loading'));
  failRead=true;
  await receive({type:'reload'});
  assert.equal(posts.at(-1).type,'error');
  assert.equal(posts.at(-1).message,'File unavailable');
  assert.equal(workers[0].messages.length,2,'a failed read does not reinitialize with stale bytes');
  disposePanel();
});
