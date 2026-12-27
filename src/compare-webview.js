import {viewer} from './webview';
import {comparisonTranslator} from './compare-i18n';
import {translator,localizeDiagnostic} from './i18n';
import {decodePath,comparisonPath} from './compare-view-data';
import {parameterDiffView} from './compare-parameters-view';
import {parseStructure} from './structure';
const {vscode}=viewer;
const $=id=>document.getElementById(id);
const locale=document.documentElement.lang, t=comparisonTranslator(locale), diagnostic=translator(locale);
const formatNumber=value=>value.toLocaleString(locale==='ja'?'ja-JP':'en-US');
const parameterDiff=parameterDiffView(locale,t,diagnostic,formatNumber);
const structurePlateSelects=[$('structure-plate-a'),$('structure-plate-b')];
let paths=[],result,busy=true,previousRange,structureOnly=false;
function setBusy(value) {
  busy=value;
  parameterDiff.setBusy(value);
  for(const id of ['plate-a','plate-b','precision','comparison-view','text-diff']) $(id).disabled=value||structureOnly;
  for(const id of ['structure-side','reload']) $(id).disabled=value;
  for(const select of structurePlateSelects) select.disabled=value||select.options.length<2;
  if(value) {viewer.clear();$('status').textContent=t('loading');}
}
function selectedClasses() {return new Set([...document.querySelectorAll('[data-class]')].filter(input=>input.checked).map(input=>Number(input.dataset.class)));}
function filter(refresh=true) {const enabled=selectedClasses();viewer.filter((index,data)=>enabled.has(data.classes[index]),refresh);}
function structure() {
  if(!result) return;
  const side=Number($('structure-side').value);
  viewer.structure(result.structures?.[side],result.plateNames[side]);
}
function draw() {
  if(!result||structureOnly) return;
  const view=$('comparison-view').value;
  const range=viewer.range()??previousRange;
  filter(false);
  viewer.load({data:comparisonPath(paths,view),index:0,range},true);
  $('time-summary').hidden=view==='overlay';
  structure();updateMissing();
  $('comparison-order').textContent=view==='overlay'?t('overlayOrder'):t('originalOrder',view.toUpperCase());
}
function updateMissing() {
  if(!result||structureOnly) return;
  const view=$('comparison-view').value, data=comparisonPathLayers();
  const upper=Number($('upper').value)-1,lower=$('single').checked?upper:Number($('lower').value)-1;
  const selected=data.slice(lower,upper+1);
  $('missing-z').textContent=view==='overlay'&&selected.some(layer=>paths.some(p=>!p.layers.some(l=>Math.abs(l.z-layer.z)<0.000005)))?t('missingZ'):'';
}
function comparisonPathLayers() {
  if($('comparison-view').value==='a') return paths[0].layers;
  if($('comparison-view').value==='b') return paths[1].layers;
  return [...new Set(paths.flatMap(p=>p.layers.map(l=>Math.round(l.z*100000)/100000)))].sort((a,b)=>a-b).map(z=>({z}));
}
function showResult(message) {
  result=message;
  paths=message.paths.map(p=>decodePath(p,viewer.decode));
  for (let i = 0; i < 4; i++) $('count-' + i).textContent = formatNumber(message.counts[i]);
  const yesNo = flag => flag ? t('identical') : t('different');
  const summary = message.summary;
  $('summary').replaceChildren();
  for (const [label, identical] of [
    [t('bytes'), message.fileHashes[0] === message.fileHashes[1]],
    [t('gcode'), message.gcodeHashes[0] === message.gcodeHashes[1]],
    [t('commands'), summary.commandsIdentical]
  ]) {
    const row = document.createElement('p');
    row.textContent = label + ': ' + yesNo(identical);
    $('summary').appendChild(row);
  }
  const commandCounts = document.createElement('p');
  commandCounts.textContent = 'A: ' + formatNumber(summary.commandCounts[0]) + ' / B: ' + formatNumber(summary.commandCounts[1]);
  $('summary').appendChild(commandCounts);
  if (summary.firstCommand) {
    const first = document.createElement('pre');
    first.textContent = t('first') + ' #' + summary.firstCommand.number + '\nA: ' + summary.firstCommand.a + '\nB: ' + summary.firstCommand.b;
    $('summary').appendChild(first);
  }
  $('settings-count').textContent = '(' + summary.settings.length + ')';
  $('settings').replaceChildren();
  for (const setting of summary.settings) {
    const row = document.createElement('tr');
    for (const value of [setting.key, setting.a, setting.b]) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.appendChild(cell);
    }
    $('settings').appendChild(row);
  }
  $('warnings').textContent = paths.map((p, i) => ['A', 'B'][i] + ':\n' + p.warnings.map(message=>localizeDiagnostic(message,diagnostic,locale)).join('\n')).join('\n\n');
  $('hashes').textContent = message.fileHashes.map((hash, i) => ['A', 'B'][i] + ':\n' + hash + '\n' + message.gcodeHashes[i]).join('\n\n');

  setBusy(false);draw();
}
function compare() {
  if(busy||structureOnly) return;
  previousRange=viewer.range()??previousRange;
  setBusy(true);
  vscode.postMessage({type:'compare',plates:[Number($('plate-a').value),Number($('plate-b').value)],precision:Number($('precision').value)});
}
function updateStructureDiff() {
  if (!result || busy || !structureOnly) return;
  const selectedPlates=structurePlateSelects.map(select=>select.selectedIndex);
  parameterDiff.setResult({...result,selectedPlates});
}
function showStructureResult(message) {
  structureOnly=true;
  document.body.setAttribute('data-structure-only','');
  paths=[];
  const structurePlates=message.structures.map(source=>parseStructure(source,[],locale,true));
  structurePlates.forEach((plates,side)=>{
    const select=structurePlateSelects[side];
    const previous=select.selectedOptions[0]?.value;
    const options=plates.map(plate=>new Option(plate.name,plate.fileNumber??plate.id));
    select.replaceChildren(...options);
    if (options.filter(option=>option.value===previous).length===1) select.value=previous;
    select.parentElement.hidden=!options.length;
  });
  $('structure-plate-controls').hidden=structurePlates.every(plates=>!plates.length);
  result={...message,structurePlates,plateNames:[[],[]]};
  setBusy(false);
  structure();
  updateStructureDiff();
  $('warning').hidden=true;
  $('status').textContent=t('structureOnly')+' '+t('openStructureComparison');
}
function comparisonFailed(error) {
  setBusy(false);
  result=undefined;
  parameterDiff.setResult(undefined);
  $('text-diff').disabled=true;
  if (error) {
    viewer.clear();
    $('status').textContent=localizeDiagnostic(error.message,diagnostic,locale);
    console.error(error);
  }
}
window.addEventListener('message',event=>{
  const message=event.data;
  if(message.type==='files') {
    message.names.forEach((name,i)=>{const node=$(i?'file-b':'file-a');node.textContent=name;node.title=message.uris[i];});
    parameterDiff.setFiles(message.names,message.uris);
  }
  else if(message.type==='loading') setBusy(true);
  else if(message.type==='plates') {
    if (structureOnly) parameterDiff.setOpen(false);
    structureOnly=false;
    document.body.removeAttribute('data-structure-only');
    message.plates.forEach((names,i)=>{
      const select=$(i?'plate-b':'plate-a'),previous=select.selectedOptions[0]?.textContent;
      select.replaceChildren(...names.map((name,j)=>{const option=document.createElement('option');option.value=j;option.textContent=name;return option;}));
      select.value=String(Math.max(0,names.indexOf(previous)));
    });
    setBusy(false);compare();
  } else if(message.type==='result'||message.type==='structureResult') {
    try {
      if (message.type==='structureResult') showStructureResult(message);
      else {
        showResult(message);
        parameterDiff.setResult(message);
      }
      vscode.postMessage({type:'displayed',id:message.id});
    }catch(error) {comparisonFailed(error);}
  } else if(message.type==='error') comparisonFailed();
});
$('reload').addEventListener('click',()=>{previousRange=viewer.range()??previousRange;},{capture:true});
for(const id of ['plate-a','plate-b','precision']) $(id).addEventListener('change',compare);
for(const select of structurePlateSelects) select.addEventListener('change',updateStructureDiff);
$('comparison-view').addEventListener('change',draw);
$('structure-side').addEventListener('change',structure);
for(const input of document.querySelectorAll('[data-class]')) input.addEventListener('change',()=>filter());
for(const id of ['upper','lower','upper-number','lower-number','single']) $(id).addEventListener(id.endsWith('number')||id==='single'?'change':'input',updateMissing);
$('text-diff').addEventListener('click',()=>vscode.postMessage({type:'textDiff'}));
document.addEventListener('keydown',event=>{if(event.key==='Escape') $('comparison-info').open=false;});
document.addEventListener('pointerdown',event=>{if(!$('comparison-info').contains(event.target)) $('comparison-info').open=false;});
let down;
$('viewport').addEventListener('pointerdown',event=>{down=[event.clientX,event.clientY];});
$('viewport').addEventListener('pointerup',event=>{
  if(busy||!down||Math.hypot(event.clientX-down[0],event.clientY-down[1])>4) return;
  const hit=viewer.pick(event);if(!hit) return;
  $('picked').textContent=t('sourceLine',hit.side?'B':'A',hit.line);
  vscode.postMessage({type:'source',side:hit.side,line:hit.line});
});
vscode.postMessage({type:'ready'});
