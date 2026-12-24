import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadModel } from './model';
import { parseStructure } from './structure';
import { parseParameters } from './parameters';
import { createBeadMesh, createBeadCaps, beadNeighbor, connected, writeBead, writeBeadCap, uploadBeads } from './bead';
import { translator, localizeDiagnostic } from './i18n';
import { normalizeDisplaySettings } from './display-settings';
import { createMarkerOcclusion } from './marker-occlusion';
import { selectionDimensions } from './dimensions';
import { trackCameraMotion } from './camera-motion';
import { createSurfacePicker, installSurfacePan } from './surface-pan';
const vscode = acquireVsCodeApi();
const comparisonMode=document.body.dataset.comparison==='true';
let comparisonFilter=()=>true;
const differenceColors=['#8c929a','#f06969','#58b9ff','#ffb347'].map(value=>new THREE.Color(value));
const $ = id => document.getElementById(id);
const locale=document.documentElement.lang==='ja'?'ja':'en', t=translator(locale), numberLocale=locale==='ja'?'ja-JP':'en-US';
const featureKeys=['other','outerWall','innerWall','infill','solidInfill','topSurface','support','skirtBrim','bridge','travel','overhangWall','supportInterface','floatingShell','ironing','primeTower','gapInfill'];
const featureName=index=>t(featureKeys[index]||'other');
const formatNumber=value=>value.toLocaleString(numberLocale);
const palette = ['#8b929e','#ff9e57','#ffe16a','#bb82f4','#579eef','#ef638f','#51d3ae','#b4d45a','#f07550','#75849c','#d76bce','#39c7e9','#c7ad87','#9ebcff','#e0e0e0','#d85c69'];
const toolPalette = ['#51d3ae','#ff9e57','#579eef','#ef638f','#ffe16a','#bb82f4'];
const paletteColors=palette.map(value=>new THREE.Color(value)), toolColors=toolPalette.map(value=>new THREE.Color(value)), speedColor=new THREE.Color();
const speedBands=[0,50,100,150,200,300];
const eventOptions=[['retract',0,t('retract'),'#e43dc5'],['unretract',1,t('unretract'),'#39c7e9'],['wipe',2,t('wipe'),'#e7d93a'],['outerStart',3,t('outerStart'),'#e9edf2']];
const hiddenCategories={feature:new Set(),speed:new Set(),tool:new Set()};
let data, pathObjects=[], eventObjects=[], model, animation, timer, renderer, controls, fitBox, selectedPlate=0, structurePlates=[], parameters=[], structureNodes=new Map(), selectedNode;
let travelVisible=false;
let eventVisible={retract:true,unretract:true,wipe:true,outerStart:true,currentPosition:true};
let displaySettings=normalizeDisplaySettings();
let visibilityVersion=0;
const MIN_ZOOM=1, MAX_ZOOM=100000;
let zoomReferenceDistance, zoomReferenceFar, zoomEditing=false;
let surfacePan;
const surfacePicker=createSurfacePicker();
const markerOcclusion=createMarkerOcclusion();
function requestRender() { if(renderer&&animation===undefined) animation=requestAnimationFrame(render); }
function render() {
  animation=undefined;
  const moving=controls.update();
  // Keep enough depth precision to distinguish 0.1 mm layers, including on
  // beds positioned far from the world origin. Follow zoom instead of using
  // an unnecessarily close fixed near plane.
  const distance=camera.position.distanceTo(controls.target), near=Math.max(distance/100,0.001);
  const far=zoomReferenceFar?Math.max(zoomReferenceFar,distance*2):camera.far;
  if(camera.near!==near||camera.far!==far) { camera.near=near; camera.far=far; camera.updateProjectionMatrix(); }
  if(data&&(marker.visible||eventObjects.some(object=>object.visible&&object.count)))
    markerOcclusion.renderPaths(renderer,scene,camera,[marker,...eventObjects,bed,...pathObjects.filter(object=>object.userData.category==='travel')]);
  renderer.render(scene,camera);
  if(moving) requestRender();
}
const scene = new THREE.Scene(); scene.background = new THREE.Color('#141920');
const camera = new THREE.PerspectiveCamera(40,1,0.01,100000); camera.up.set(0,0,1);
scene.add(new THREE.HemisphereLight(0xffffff,0x667788,1.2));
const light=new THREE.DirectionalLight(0xffffff,2); light.position.set(100,-100,200); scene.add(light);
const gridStep=10;
let gridSize=20;
function createGrid(size) {
  const grid=new THREE.GridHelper(size,size/gridStep,0x657487,0x303b48);
  grid.rotation.x=Math.PI/2; grid.position.z=-0.05; scene.add(grid);
  return grid;
}
let bed=createGrid(gridSize);
const marker = new THREE.Mesh(new THREE.SphereGeometry(0.7,12,8), markerOcclusion.material(0xffffff)); marker.visible=false; scene.add(marker);
marker.geometry.setAttribute('markerLayerBounds',new THREE.BufferAttribute(new Float32Array(marker.geometry.attributes.position.count*2),2));
const eventMatrix=new THREE.Matrix4();
const wipeStart=new THREE.Vector3(), wipeEnd=new THREE.Vector3(), wipeDirection=new THREE.Vector3();
const wipeRotation=new THREE.Quaternion(), wipeScale=new THREE.Vector3(), wipeUp=new THREE.Vector3(0,1,0);
const wipeRadius=0.05;
function stop() { if(timer) clearInterval(timer); timer=undefined; $('play').textContent='▶'; $('play').setAttribute('aria-label',t('play')); }
function disposeObject(object) { scene.remove(object); object.traverse(child=>{ child.geometry?.dispose(); const materials=Array.isArray(child.material)?child.material:[child.material]; materials.forEach(material=>material?.dispose()); }); }
function clear() { surfacePan?.cancel(); stop(); pathObjects.forEach(disposeObject); pathObjects=[]; eventObjects.forEach(disposeObject); eventObjects=[]; if(model) disposeObject(model); model=undefined; data=undefined; fitBox=undefined; zoomReferenceDistance=undefined; zoomReferenceFar=undefined; zoomEditing=false; syncZoom(); marker.visible=false; $('time-summary').hidden=true; ['upper','lower','upper-number','lower-number','step','play','single','color','render-mode'].forEach(id=>$(id).disabled=true); $('layer-label').textContent='—'; $('step-label').textContent='—'; $('event-legend').replaceChildren(); $('event-section').hidden=true; $('path-section').hidden=true; $('legend').replaceChildren(); document.querySelectorAll('.layer-track').forEach(track=>track.classList.remove('has-range')); requestRender(); }
function warning(messages=[]) { $('warning').hidden=!messages.length; $('warning').textContent=messages.map(message=>localizeDiagnostic(message,t,locale)).join('\n'); }
function routineGcodeWarning(message) {
  message=message.replace(/^[AB]:\s*/,'');
  return message==='Special tool selection commands are not simulated.'
    || /^G\d+(?:\.\d+)?: unsupported G command omitted\.$/.test(message)
    || /^[GM]\d+(?:\.\d+)?: firmware behavior is not simulated; preview may differ from printer execution\.$/.test(message);
}
function status(text) { $('status').textContent=text; }
function syncDetails() { $('details-content').textContent=$('details').textContent; }
function closeDetails(restoreFocus=false) {
  $('details-popover').hidden=true;
  $('details-toggle').setAttribute('aria-expanded','false');
  if(restoreFocus) $('details-toggle').focus();
}
function closeStructure() { $('structure-popover').hidden=true; $('structure-toggle').setAttribute('aria-expanded','false'); }
const parameterSource={projectSettings:'projectSettingsSource',settings:'settingsSource',sliceInfo:'sliceInfoSource',model:'modelSource'};
const parameterPaths={
  projectSettings:'Metadata/project_settings.config', settings:'Metadata/model_settings.config',
  sliceInfo:'Metadata/slice_info.config', model:'3D/3dmodel.model'
};
const parameterPath=row=>parameterPaths[row.file]??row.file;
function matchesNode(row,node) {
  const target=row.target;
  if(target.kind!==node.kind) return false;
  if(node.kind==='project') return true;
  if(node.kind==='plate') return String(target.plateId)===String(node.plateId);
  if(String(target.objectId)!==String(node.objectId)) return false;
  if(node.kind==='part') return String(target.partId)===String(node.partId);
  return !target.plateId||String(target.plateId)===String(node.plateId);
}
function updateParameters() {
  const query=$('parameters-filter').value.trim().toLocaleLowerCase();
  const available=selectedNode?.rows?.()??parameters.filter(row=>selectedNode&&matchesNode(row,selectedNode));
  const matches=available.filter(row=>!query||[row.source,parameterPath(row),row.key,row.value].some(value=>value.toLocaleLowerCase().includes(query)));
  const body=$('parameters-rows'), fragment=document.createDocumentFragment();
  let previousFile;
  for(const row of matches) {
    if(row.file!==previousFile) {
      const heading=document.createElement('tr'), cell=document.createElement('td');
      heading.className='parameter-source'; cell.colSpan=2; cell.textContent=row.source; cell.title=parameterPath(row);
      heading.append(cell); fragment.append(heading); previousFile=row.file;
    }
    const tr=document.createElement('tr');
    for(const value of [row.key,row.value]) {
      const cell=document.createElement('td'); cell.textContent=value; tr.append(cell);
    }
    fragment.append(tr);
  }
  body.replaceChildren(fragment);
  $('parameters-count').textContent=t('parametersCount',formatNumber(available.length),formatNumber(matches.length));
  $('parameters-empty').hidden=matches.length>0;
  $('parameters-empty').textContent=available.length?t('parametersNoMatch'):t('parametersEmpty');
}
function selectStructureNode(node,focus=false) {
  selectedNode=node; $('selected-structure').textContent=node.name;
  for(const button of document.querySelectorAll('.structure-select')) button.setAttribute('aria-current',String(button.dataset.key===node.key));
  updateParameters();
  if(focus) document.querySelector(`.structure-select[data-key="${node.key}"]`)?.focus();
}
function structureNode(node) {
  structureNodes.set(node.key,node);
  const item=document.createElement('li'), row=document.createElement('div'), select=document.createElement(node.kind==='group'?'span':'button');
  row.className='structure-row'; select.className='structure-select'; select.dataset.key=node.key; select.textContent=node.name;
  if(node.kind==='group') select.className='structure-group';
  else select.addEventListener('click',()=>selectStructureNode(node));
  if(node.kind==='filament') {
    const swatch=document.createElement('span');
    swatch.className='structure-swatch';
    if(/^#[\da-f]{6}([\da-f]{2})?$/i.test(node.color)) swatch.style.backgroundColor=node.color;
    select.title=node.name;
    select.prepend(swatch);
  }
  if(node.children.length) {
    const expand=document.createElement('button'), list=document.createElement('ul');
    expand.className='structure-expand'; expand.textContent='▾'; expand.setAttribute('aria-label',`${node.name}: ${t('hide')}`); expand.setAttribute('aria-expanded','true');
    for(const child of node.children) list.append(structureNode(child));
    expand.addEventListener('click',()=>{ const open=list.hidden; list.hidden=!open; expand.textContent=open?'▾':'▸'; expand.setAttribute('aria-expanded',String(open)); expand.setAttribute('aria-label',`${node.name}: ${t(open?'hide':'show')}`); });
    if(node.kind==='group') select.addEventListener('click',()=>expand.click());
    row.append(expand,select); item.append(row,list);
  } else { const spacer=document.createElement('span'); spacer.className='structure-expand'; row.append(spacer,select); item.append(row); }
  return item;
}
function loadStructure(source,plateNames) {
  $('parameters-filter').value='';
  structurePlates=parseStructure(source,plateNames,locale);
  const {rows,filaments,presets}=parseParameters(source,t);
  parameters=rows.map(row=>({ ...row, source:t(parameterSource[row.file]) }));
  const root={key:'project',kind:'project',name:t('projectLabel'),children:structurePlates.map((plate,index)=>({
    key:`plate:${index}`,kind:'plate',plateId:plate.id,name:plate.name,children:plate.objects.map((object,objectIndex)=>({
      key:`object:${index}:${objectIndex}`,kind:'object',plateId:plate.id,objectId:object.id,name:object.name,children:object.parts.map((part,partIndex)=>({
        key:`part:${index}:${objectIndex}:${partIndex}`,kind:'part',plateId:plate.id,objectId:object.id,partId:part.id,name:part.name,children:[]
      }))
    }))
  }))};
  if(filaments.length) root.children.unshift({key:'filaments',kind:'group',name:t('filamentLabel'),children:filaments});
  structureNodes=new Map();
  const list=document.createElement('ul');
  list.append(structureNode(root));
  if(presets.length) list.append(structureNode({key:'presets',kind:'group',name:t('embeddedPresets'),children:presets}));
  $('structure-tree').replaceChildren(list);
  $('structure-toggle').disabled=false; selectStructureNode(root);
}
function updateStructure() {
  const plate=structureNodes.get(`plate:${selectedPlate}`);
  if(plate) selectStructureNode(plate);
}
function resetStructure() {
  structurePlates=[]; parameters=[]; structureNodes.clear(); selectedNode=undefined; $('structure-tree').replaceChildren(); $('parameters-rows').replaceChildren(); $('parameters-filter').value=''; $('structure-toggle').disabled=true; closeStructure();
}
function decode(value, Constructor=Uint8Array) { const raw=atob(value); const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0)); return new Constructor(bytes.buffer); }
function colorFor(index) {
  if($('color').value==='difference') return differenceColors[data.classes[index]];
  if(data.types[index]===9) return paletteColors[9];
  if($('color').value==='tool') return toolColors[data.tools[index]%toolColors.length];
  if($('color').value==='speed') return speedColor.setHSL((1-Math.min(data.speeds[index]/300,1))*0.65,0.85,0.6);
  return paletteColors[data.types[index]];
}
function categoryFor(index) {
  if(data.types[index]===9) return 'travel';
  if($('color').value==='difference') return String(data.classes[index]);
  if($('color').value==='tool') return String(data.tools[index]);
  if($('color').value==='speed') { let band=0; while(band+1<speedBands.length&&data.speeds[index]>=speedBands[band+1]) band++; return String(band); }
  return String(data.types[index]);
}
function categoryVisible(key) { return key==='travel' ? travelVisible : $('color').value==='difference'||!hiddenCategories[$('color').value].has(key); }
function updateLegend() {
  for(const button of document.querySelectorAll('#legend button,#event-legend button')) {
    const visible=button.dataset.event ? eventVisible[button.dataset.event] : categoryVisible(button.dataset.category);
    button.setAttribute('aria-pressed',String(visible));
    button.title=`${t(visible?'hide':'show')}: ${button.dataset.label}`;
    if(button.dataset.sources) button.title+=`\n${t('sourceFeature')}:\n${button.dataset.sources}`;
    button.querySelector('.legend-state').textContent=visible?'✓':'−';
  }
}
function recolor() {
  if(!data) return;
  // Group geometry by legend item once per color mode, preserving motion order.
  pathObjects.forEach(disposeObject); pathObjects=[];
  const groups=new Map();
  for(let index=0;index<data.segmentCount;index++) { if(!comparisonFilter(index,data)) continue; const key=categoryFor(index); if(!groups.has(key)) groups.set(key,[]); groups.get(key).push(index); }
  for(const [category,indices] of groups) {
    const bead=category!=='travel'&&$('render-mode').value==='bead'; let object;
    if(bead) {
      object=createBeadMesh(indices.length);
      const runStarts=[0];
      for(let i=1;i<indices.length;i++) if(indices[i]!==indices[i-1]+1||beadNeighbor(data,indices[i-1],true)!==indices[i]||!connected(data,indices[i-1],indices[i])) runStarts.push(i);
      const caps=createBeadCaps(runStarts.length*2);
      object.add(caps); Object.assign(object.userData,{runStarts,caps});

    } else {
      const positions=new Float32Array(indices.length*6), colors=new Float32Array(indices.length*6);
      indices.forEach((index,j)=>{ positions.set(data.positions.subarray(index*6,index*6+6),j*6); const c=colorFor(index); colors.set([c.r,c.g,c.b,c.r,c.g,c.b],j*6); });
      const geometry=new THREE.BufferGeometry(); geometry.setAttribute('position',new THREE.BufferAttribute(positions,3)); geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
      const travel=category==='travel'; object=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({vertexColors:true,transparent:travel,opacity:travel?0.35:1}));
    }
    Object.assign(object.userData,{indices,category,bead}); object.frustumCulled=false; scene.add(object); pathObjects.push(object);
  }
  $('legend').replaceChildren();
  $('path-section').hidden=false;
  const mode=$('color').value;
  // Groups contain all parsed paths, regardless of layer range or visibility.
  // Hiding a category must keep its button available so it can be restored.
  // Difference visibility belongs only to the comparison filters. The path
  // legend retains travel and the normal feature/speed/tool categories.
  const items=mode==='difference' ? [] : mode==='feature' ? data.features.flatMap((_,i)=>i!==9&&groups.has(String(i))?[[String(i),featureName(i),palette[i]]]:[]) : mode==='tool' ? [...new Set(data.tools)].sort((a,b)=>a-b).map(tool=>[String(tool),t('toolLabel',tool),toolPalette[tool%toolPalette.length]]) : speedBands.map((min,i)=>[String(i),`${i+1<speedBands.length?`${min}–<${speedBands[i+1]}`:'300+'} mm/s`,new THREE.Color().setHSL((1-Math.min((min+(speedBands[i+1]??min))/2/300,1))*0.65,0.85,0.6).getStyle()]).filter(([key])=>groups.has(key));
  if(mode==='tool'||groups.has('travel')) items.unshift(['travel',t('travel'),palette[9]]);
  $('path-section').hidden=items.length===0;
  for(const [key,name,color] of items) {
    const row=document.createElement('button'), swatch=document.createElement('i'), indicator=document.createElement('span');
    row.type='button'; row.dataset.category=key; row.dataset.label=name; row.setAttribute('aria-label',name);
    if(mode==='feature'&&key!=='travel') row.dataset.sources=(data.sourceFeatures||[]).filter(source=>String(source.type)===key&&source.extrusionSegments>0).map(source=>`${source.name||t('noFeatureTag')} (${formatNumber(source.extrusionSegments)})`).join('\n');
    swatch.style.backgroundColor=color; swatch.setAttribute('aria-hidden','true'); indicator.className='legend-state'; indicator.setAttribute('aria-hidden','true');
    row.append(swatch,document.createTextNode(name),indicator);
    row.addEventListener('click',()=>{ if(key==='travel') travelVisible=!travelVisible; else { const hidden=hiddenCategories[mode]; if(hidden.has(key)) hidden.delete(key); else hidden.add(key); } visibilityVersion++; update(); saveDisplaySettings(); });
    $('legend').append(row);
  }
  $('event-legend').replaceChildren();
  if(comparisonMode) { $('event-section').hidden=true; updateLegend(); return; }
  const presentEvents=new Set(data.eventKinds);
  $('event-section').hidden=!(presentEvents.size||data.segmentCount);
  for(const [key,kind,name,color] of [...eventOptions,['currentPosition',null,t('currentPosition'),'#ffffff']]) {
    if(kind===null?!data.segmentCount:!presentEvents.has(kind)) continue;
    const row=document.createElement('button'), swatch=document.createElement('i'), indicator=document.createElement('span');
    row.type='button'; row.dataset.event=key; row.dataset.label=name; row.setAttribute('aria-label',name);
    swatch.style.backgroundColor=color; swatch.setAttribute('aria-hidden','true'); indicator.className='legend-state'; indicator.setAttribute('aria-hidden','true');
    row.append(swatch,document.createTextNode(name),indicator);
    row.addEventListener('click',()=>{ eventVisible[key]=!eventVisible[key]; update(); saveDisplaySettings(); });
    $('event-legend').append(row);
  }
  updateLegend();
}
function createEventObjects() {
  if(comparisonMode) return;
  const grouped=eventOptions.map(()=>[]);
  for(let i=0;i<data.eventCount;i++) grouped[data.eventKinds[i]]?.push(i);
  for(const [key,kind,,color] of eventOptions) {
    const indices=grouped[kind], geometry=kind===2?new THREE.CylinderGeometry(1,1,1,8):kind===3?new THREE.OctahedronGeometry(0.3):new THREE.SphereGeometry(0.24,10,8);
    geometry.setAttribute('markerLayerBounds',new THREE.InstancedBufferAttribute(new Float32Array(indices.length*2),2));
    const object=new THREE.InstancedMesh(geometry,markerOcclusion.material(color),indices.length);
    object.count=0; object.frustumCulled=false; object.userData={kind:key,indices,orders:indices.map(i=>data.eventIndices[i])};
    if(kind===2) {
      // Round joints connect tessellated wipe moves into a continuous thin path.
      const geometry=new THREE.SphereGeometry(1,8,6);
      geometry.setAttribute('markerLayerBounds',new THREE.InstancedBufferAttribute(new Float32Array(indices.length*4),2));
      const joints=new THREE.InstancedMesh(geometry,markerOcclusion.material(color),indices.length*2);
      joints.count=0; joints.frustumCulled=false; object.add(joints); object.userData.joints=joints;
    }
    scene.add(object); eventObjects.push(object);
  }
}
function zoomPercent() {
  return zoomReferenceDistance?100*zoomReferenceDistance/camera.position.distanceTo(controls.target):100;
}
function syncZoom() {
  const ready=!!zoomReferenceDistance, percent=zoomPercent();
  $('zoom').disabled=!ready;
  $('zoom-out').disabled=!ready||percent<=MIN_ZOOM+1e-6;
  $('zoom-in').disabled=!ready||percent>=MAX_ZOOM-1e-6;
  const text=String(Math.round(percent));
  if(!zoomEditing&&$('zoom').value!==text) $('zoom').value=text;
}
function setZoom(percent) {
  if(!zoomReferenceDistance||!Number.isFinite(percent)||percent<=0) { zoomEditing=false; syncZoom(); return; }
  const value=Math.max(MIN_ZOOM,Math.min(MAX_ZOOM,Math.round(percent)));
  const offset=camera.position.clone().sub(controls.target);
  offset.setLength(zoomReferenceDistance*100/value);
  camera.position.copy(controls.target).add(offset);
  zoomEditing=false; controls.update(); syncZoom(); requestRender();
}
function commitZoom() { setZoom($('zoom').valueAsNumber); }
function fit(top=false) {
  surfacePan?.cancel();
  if(!fitBox || !controls) return;
  const center=fitBox.getCenter(new THREE.Vector3()), size=fitBox.getSize(new THREE.Vector3());
  const extent=Math.max(size.x,size.y,size.z,10), distance=extent/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)))*1.5/Math.min(camera.aspect,1);
  controls.minDistance=0; controls.maxDistance=Infinity;
  controls.target.copy(center); camera.position.copy(center).add(top ? new THREE.Vector3(0,-0.001,distance) : new THREE.Vector3(distance*0.65,-distance*0.85,distance*0.75));
  camera.near=Math.max(distance/100,0.001); camera.far=distance*100; camera.updateProjectionMatrix(); controls.update();
  zoomReferenceDistance=camera.position.distanceTo(controls.target); zoomReferenceFar=camera.far; zoomEditing=false;
  controls.minDistance=zoomReferenceDistance*100/MAX_ZOOM; controls.maxDistance=zoomReferenceDistance*100/MIN_ZOOM;
  syncZoom();
  const nextGridSize=Math.ceil(Math.max(size.x,size.y,20)/(gridStep*2))*gridStep*2;
  if(nextGridSize!==gridSize) {
    disposeObject(bed);
    gridSize=nextGridSize;
    bed=createGrid(gridSize);
  }
  bed.position.x=center.x; bed.position.y=center.y; requestRender();
}
function rememberRange() { vscode.setState({ upper:Number($('upper').value), lower:Number($('lower').value), single:$('single').checked }); }
function saveDisplaySettings() {
  displaySettings=normalizeDisplaySettings({
    color:$('color').value==='difference'?displaySettings.color:$('color').value,
    renderMode:$('render-mode').value,
    travel:travelVisible,
    eventVisible,
    legendExpanded:{markers:$('event-section').open,paths:$('path-section').open},
    hiddenCategories:Object.fromEntries(Object.entries(hiddenCategories).map(([mode,hidden])=>[mode,[...hidden]]))
  });
  vscode.postMessage({type:'displaySettingsChanged',settings:displaySettings});
}
function applyDisplaySettings(value) {
  displaySettings=normalizeDisplaySettings(value);
  $('event-section').open=displaySettings.legendExpanded.markers;
  $('path-section').open=displaySettings.legendExpanded.paths;
  $('color').value=comparisonMode?'difference':displaySettings.color;
  $('render-mode').value=displaySettings.renderMode;
  travelVisible=displaySettings.travel;
  eventVisible={...displaySettings.eventVisible};
  for(const mode of ['feature','speed','tool']) hiddenCategories[mode]=new Set(displaySettings.hiddenCategories[mode]);
  if(data) { visibilityVersion++; recolor(); update(); }
}
function updateLayerControls(lower, upper) {
  const single=$('single').checked, count=data.layers.length;
  $('lower-control').hidden=$('lower-number-control').hidden=single;
  $('layer-slider').classList.toggle('single',single);
  $('upper-caption').textContent=t(single?'layer':'layerRange');
  $('upper-number-caption').textContent=t(single?'layer':'upper');
  $('upper').title=t(single?'displayLayer':'upperKnob');
  $('upper').setAttribute('aria-label',t(single?'displayLayer':'upperLayer'));
  $('upper-number').setAttribute('aria-label',t(single?'displayLayerNumber':'upperNumber'));
  const start=count>1?(lower-1)/(count-1)*100:0, end=count>1?(upper-1)/(count-1)*100:100;
  document.querySelectorAll('.layer-track').forEach(track=>{
    track.classList.add('has-range');
    // A collapsed range marks only the selected layer, including either endpoint.
    track.style.setProperty('--range-start',start===end?`max(0%, calc(${start}% - 2px))`:`${start}%`);
    track.style.setProperty('--range-end',start===end?`min(100%, calc(${end}% + 2px))`:`${end}%`);
  });
}
function update(changed, resetStep=false) {
  if(!data) return;
  let upper=Number($('upper').value), lower=Number($('lower').value);
  const single=$('single').checked;
  if(!single&&lower>upper) { if(changed==='lower') upper=lower; else lower=upper; }
  $('upper').value=$('upper-number').value=String(upper); $('lower').value=$('lower-number').value=String(lower);
  const displayedLower=single?upper:lower;
  updateLayerControls(displayedLower,upper);
  const low=data.layers[displayedLower-1], high=data.layers[upper-1], count=high.end-low.start;
  $('step').max=String(count); if(resetStep) $('step').value=String(count);
  const step=Math.min(Number($('step').value),count), end=low.start+step;
  const dimensions=selectionDimensions(data.layers,displayedLower-1,upper-1);
  const mm=range=>range?`${range[0].toFixed(3)}${Math.abs(range[1]-range[0])>0.0000001?` – ${range[1].toFixed(3)}`:''} mm`:'—';
  $('layer-label').textContent=`${displayedLower} – ${upper} / ${data.layers.length}\n${t('pathZ')}: ${mm(dimensions.z)}\n${t('layerPitch')}: ${mm(dimensions.pitch)}\n${t('depositedZ')}: ${mm(dimensions.bounds)}\n${t('beadWidth')}: ${mm(dimensions.width)}${dimensions.estimatedWidth?` (${t('estimated')})`:''}\n${t('beadHeight')}: ${mm(dimensions.height)}${dimensions.estimatedHeight?` (${t('estimated')})`:''}`;
  $('layer-label').title=t('selectedDimensions');
  if(dimensions.ironingSpacing) $('layer-label').textContent+=`\n${t('displayWidth')}: ${mm(dimensions.displayWidth)}\n${t('ironingSpacing')}: ${mm(dimensions.ironingSpacing)}`;
  $('step-label').textContent=`${step} / ${count}`;
  let visibleSegments=0;
  for(const object of pathObjects) {
    const indices=object.userData.indices;
    const begin=lowerBound(indices,low.start), finish=lowerBound(indices,end);
    if(object.userData.bead) {
      if(object.userData.drawStart!==begin||object.userData.drawEnd!==finish||object.userData.drawVisibilityVersion!==visibilityVersion) {
        const previousEnd=object.userData.drawEnd, first=object.userData.drawStart===begin&&previousEnd!==undefined&&finish>=previousEnd?previousEnd-begin:0;
        object.geometry.instanceCount=finish-begin;
        for(let i=first;i<object.geometry.instanceCount;i++) {
          const index=indices[begin+i];
          writeBead(object,i,index,data,colorFor(index));
        }
        if(first<object.geometry.instanceCount) uploadBeads(object,first,object.geometry.instanceCount);
        const caps=object.userData.caps, runStarts=object.userData.runStarts;
        caps.count=0;
        if(begin<finish) {
          const firstRun=Math.max(0,lowerBound(runStarts,begin+1)-1);
          for(let run=firstRun;run<runStarts.length&&runStarts[run]<finish;run++) {
            const start=Math.max(begin,runStarts[run]), stop=Math.min(finish,runStarts[run+1]??indices.length);
            const firstIndex=indices[start], lastIndex=indices[stop-1];
            const previous=beadNeighbor(data,firstIndex,false), next=beadNeighbor(data,lastIndex,true);
            if(previous<low.start||previous>=end||!connected(data,previous,firstIndex)||!comparisonFilter(previous,data)||!categoryVisible(categoryFor(previous)))
              writeBeadCap(object,caps,caps.count++,start-begin,false,colorFor(firstIndex));
            if(next<low.start||next>=end||!connected(data,lastIndex,next)||!comparisonFilter(next,data)||!categoryVisible(categoryFor(next)))
              writeBeadCap(object,caps,caps.count++,stop-1-begin,true,colorFor(lastIndex));
          }
        }
        if(caps.count) { caps.instanceMatrix.needsUpdate=true; caps.instanceColor.needsUpdate=true; }
        object.userData.drawStart=begin; object.userData.drawEnd=finish;
        object.userData.drawVisibilityVersion=visibilityVersion;
      }
    } else object.geometry.setDrawRange(begin*2,(finish-begin)*2);
    object.visible=categoryVisible(object.userData.category);
    if(object.visible) visibleSegments+=finish-begin;
  }
  const index=step>0?end-1:low.start, current=layerForSegment(index);
  const currentLayer=data.layers.indexOf(current);
  const layerHeight=markerLayerHeight(currentLayer,index);
  for(const object of eventObjects) {
    const {indices,orders,kind}=object.userData;
    const begin=lowerBound(orders,low.start), finish=upperBound(orders,end);
    let drawn=0;
    for(let i=begin;i<finish;i++) {
      const event=indices[i], layer=data.eventLayers[event];
      if(layer<displayedLower-1||layer>upper-1) continue;
      const offset=event*3;
      const eventLayer=data.layers[layer];
      const segment=Math.max(eventLayer.start,Math.min(data.eventIndices[event]-1,eventLayer.end-1));
      const height=data.eventPathHeights?.[event]??markerLayerHeight(layer,segment);
      const eventZ=data.eventPositions[offset+2];
      object.geometry.attributes.markerLayerBounds.setXY(drawn,eventZ-height,eventZ);
      if(kind==='wipe') {
        // Overlay events retain their own source motion even when its common
        // path was omitted. Single-file events reference the preceding motion.
        const positions=data.eventPathPositions??data.positions;
        const pathOffset=data.eventPathPositions?event*6:(data.eventIndices[event]-1)*6;
        wipeStart.fromArray(positions,pathOffset); wipeEnd.fromArray(positions,pathOffset+3);
        wipeDirection.subVectors(wipeEnd,wipeStart);
        const length=wipeDirection.length();
        wipeRotation.setFromUnitVectors(wipeUp,wipeDirection.divideScalar(length));
        wipeScale.set(wipeRadius,length,wipeRadius);
        const joints=object.userData.joints;
        for(let endpoint=0;endpoint<2;endpoint++) {
          const joint=drawn*2+endpoint;
          eventMatrix.makeScale(wipeRadius,wipeRadius,wipeRadius);
          eventMatrix.setPosition(endpoint?wipeEnd:wipeStart);
          joints.setMatrixAt(joint,eventMatrix);
          joints.geometry.attributes.markerLayerBounds.setXY(joint,eventZ-height,eventZ);
        }
        eventMatrix.compose(wipeStart.add(wipeEnd).multiplyScalar(0.5),wipeRotation,wipeScale);
      } else eventMatrix.makeTranslation(data.eventPositions[offset],data.eventPositions[offset+1],data.eventPositions[offset+2]);
      object.setMatrixAt(drawn++,eventMatrix);
    }
    object.count=drawn; if(drawn) { object.instanceMatrix.needsUpdate=true; object.geometry.attributes.markerLayerBounds.needsUpdate=true; }
    object.visible=eventVisible[kind];
    const joints=object.userData.joints;
    if(joints) { joints.count=drawn*2; if(drawn) { joints.instanceMatrix.needsUpdate=true; joints.geometry.attributes.markerLayerBounds.needsUpdate=true; } }
  }
  updateLegend();
  const markerScale=$('render-mode').value==='bead'?0.35:1;
  marker.scale.setScalar(markerScale);
  const bounds=marker.geometry.attributes.markerLayerBounds;
  const markerZ=data.positions[index*6+5];
  for(let i=0;i<bounds.count;i++) bounds.setXY(i,markerZ-layerHeight,markerZ);
  bounds.needsUpdate=true;
  marker.visible=!comparisonMode&&eventVisible.currentPosition&&step>0&&comparisonFilter(end-1,data)&&categoryVisible(categoryFor(end-1));
  if(step>0) marker.position.fromArray(data.positions,(end-1)*6+3);
  $('details').textContent=t('visibleSegments',formatNumber(visibleSegments),current.number,formatNumber(current.extrusion),formatNumber(current.travel),featureName(data.types[index]),(data.speeds[index]??0).toFixed(1),data.tools[index]??0,data.lines[index]??'—');
  const source=data.sourceFeatures?.[data.sourceTypes?.[index]];
  if(source&&data.types[index]!==9) $('details').textContent+=` | ${t('sourceFeature')}: ${source.name||t('noFeatureTag')}`;
  if(step>0) {
    const offset=index*6, source=data.dimensionSources[index];
    const dimension=(key,value,origin)=>`${t(key)}: ${value.toFixed(3)} mm (${t(origin)})`;
    $('details').textContent+=` | ${t('pathZ')}: ${mm([Math.min(data.positions[offset+2],data.positions[offset+5]),Math.max(data.positions[offset+2],data.positions[offset+5])])} | ${t('layerPitch')}: ${mm(current.pitch===null?null:[current.pitch,current.pitch])}`;
    const ironing=data.types[index]===13;
    const widthOrigin=source&1?(ironing?'slicerEquivalent':'specified'):source&2?'fromVolume':'defaultValue';
    const heightOrigin=source&4?(ironing?'slicerEquivalent':'specified'):source&8?'fromPitch':source&2&&data.types[index]===8?'fromVolume':'defaultValue';
    if(data.types[index]!==9) $('details').textContent+=` | ${dimension('beadWidth',data.widths[index],widthOrigin)} | ${dimension('beadHeight',data.heights[index],heightOrigin)}`;
    if(ironing&&current.ironingSpacing) $('details').textContent+=` | ${t('displayWidth')}: ${data.displayWidths[index].toFixed(3)} mm | ${t('ironingSpacing')}: ${current.ironingSpacing.toFixed(3)} mm`;
  } else $('details').textContent+=` | ${t('noCurrentPath')}`;
  syncDetails();
  rememberRange(); requestRender();
}
function markerLayerHeight(layer,index) {
  return data.heights[index]||data.layers[layer].heightRange?.[1]||data.layers[layer].pitch||0.2;
}
function lowerBound(a,value) { let lo=0,hi=a.length; while(lo<hi) { const mid=(lo+hi)>>>1; if(a[mid]<value) lo=mid+1; else hi=mid; } return lo; }
function upperBound(a,value) { let lo=0,hi=a.length; while(lo<hi) { const mid=(lo+hi)>>>1; if(a[mid]<=value) lo=mid+1; else hi=mid; } return lo; }
function layerForSegment(index) { let lo=0,hi=data.layers.length; while(lo<hi) { const mid=(lo+hi)>>>1; if(data.layers[mid].end<=index) lo=mid+1; else hi=mid; } return data.layers[Math.min(lo,data.layers.length-1)]; }
let reloadView;
function restoreView() {
  const view=reloadView;
  reloadView=undefined;
  if(!view || view.isModel!==!!model) return fit();
  camera.position.copy(view.position);
  controls.target.copy(view.target);
  zoomReferenceDistance=view.distance;
  zoomReferenceFar=view.far;
  controls.update(); syncZoom(); requestRender();
}
function showToolpath(message,decoded=false) {
  const comparisonColor=$('color').value;
  const saved=vscode.getState(); clear(); data=message.data; selectedPlate=message.index; $('plate').value=String(selectedPlate);
  if(!decoded) for(const [key,Type] of Object.entries({positions:Float32Array,types:Uint8Array,sourceTypes:Uint32Array,speeds:Float32Array,tools:Uint16Array,lines:Uint32Array,widths:Float32Array,displayWidths:Float32Array,heights:Float32Array,dimensionSources:Uint8Array,eventPositions:Float32Array,eventKinds:Uint8Array,eventIndices:Uint32Array,eventLayers:Uint32Array})) data[key]=decode(data[key],Type);
  $('time-summary').hidden=false; $('model-time').textContent=data.modelTime||'—'; $('total-time').textContent=data.totalTime||'—';
  fitBox=new THREE.Box3();
  for(let i=0;i<data.segmentCount;i++) if(data.types[i]!==9) {
    for(const offset of [i*6,i*6+3]) {
      const x=data.positions[offset], y=data.positions[offset+1], z=data.positions[offset+2], radius=data.widths[i]/2;
      fitBox.expandByPoint(new THREE.Vector3(x-radius,y-radius,z-data.heights[i]));
      fitBox.expandByPoint(new THREE.Vector3(x+radius,y+radius,z));
    }
  }
  for(const id of ['upper','lower','upper-number','lower-number']) { $(id).max=String(data.layers.length); $(id).disabled=false; }
  $('upper').value=String(Math.min(saved?.upper??data.layers.length,data.layers.length)); $('lower').value=String(Math.min(saved?.lower??1,data.layers.length));
  $('single').checked=saved?.single??false;
  const range=message.range??reloadView?.range;
  if(range) {
    const nearest=z=>data.layers.reduce((best,layer,i)=>Math.abs(layer.z-z)<Math.abs(data.layers[best].z-z)?i:best,0)+1;
    $('upper').value=String(range.all?data.layers.length:nearest(range.upperZ));
    $('lower').value=String(range.all?1:nearest(range.lowerZ));
    $('single').checked=range.single;
  }
  $('color').value=comparisonMode?comparisonColor:displaySettings.color; $('render-mode').value=displaySettings.renderMode;
  travelVisible=displaySettings.travel; eventVisible={...displaySettings.eventVisible};
  for(const mode of ['feature','speed','tool']) hiddenCategories[mode]=new Set(displaySettings.hiddenCategories[mode]);
  ['step','play','single','color','render-mode'].forEach(id=>$(id).disabled=false); warning(data.warnings.filter(message=>!routineGcodeWarning(message))); createEventObjects(); recolor(); update('upper',true); restoreView();
  status(t('toolpathStatus',$('plate').selectedOptions[0]?.textContent??'',data.layers.length,formatNumber(data.segmentCount)));
}
function showModel(bytes) {
  clear(); const raw=decode(bytes); model=loadModel(raw); scene.add(model);
  fitBox=new THREE.Box3().setFromObject(model);
  if(fitBox.isEmpty()) throw new Error(t('modelEmpty'));
  restoreView(); status(t('modelStatus')); warning([t('modelWarning')]);
  $('details').textContent=t('modelDetails');
  syncDetails();
}
window.addEventListener('message',event=>{
  try {
    const message=event.data;
    if(message.type==='displaySettings') applyDisplaySettings(message.settings);
    if(message.type==='loading') { clear(); resetStructure(); warning(); status(t('loading')); $('plate').disabled=true; }
    if(message.type==='archive') { $('plate').replaceChildren(); message.plates.forEach((name,index)=>{ const option=document.createElement('option'); option.value=String(index); option.textContent=name; $('plate').append(option); }); $('plate').disabled=message.plates.length<2; selectedPlate=message.index??0; $('plate').value=String(selectedPlate); loadStructure(message.structure,message.plates); status(t('loadingFile',message.filename)); }
    if(message.type==='fileStatus') {
      const messages=message.statuses.map((state,i)=>{
        if(!state) return '';
        const deleted=state==='deleted';
        return comparisonMode?t(deleted?'sideDeleted':'sideChanged',i?'B':'A'):t(deleted?'fileDeleted':'fileChanged');
      }).filter(Boolean);
      $('file-message').textContent=messages.join(' ');
      $('file-notice').hidden=!messages.length;
      $('file-reload').hidden=message.statuses.includes('deleted');
    }
    if(message.type==='toolpath') showToolpath(message);
    if(message.type==='model') showModel(message.bytes);
    if(message.type==='toolpath'||message.type==='model') vscode.postMessage({type:'displayed',generation:message.generation});
    if(message.type==='error') { clear(); status(t('readError')); warning([message.message]); }
  } catch(error) { clear(); status(t('displayError')); warning([error.message]); }
});
for(const id of ['upper','lower']) $(id).addEventListener('input',()=>{ stop(); update(id,true); });
// The rail itself picks the nearest knob. Native thumbs retain keyboard/drag behavior.
let railDrag;
function railValue(event) {
  const rect=document.querySelector('.layer-track').getBoundingClientRect(), fraction=Math.max(0,Math.min(1,(rect.bottom-event.clientY)/Math.max(rect.height,1)));
  return Math.round(1+fraction*(data.layers.length-1));
}
function moveRail(event) { if(!data||!railDrag) return; $(railDrag).value=String(railValue(event)); stop(); update(railDrag,true); }
$('layer-rail').addEventListener('pointerdown',event=>{
  if(!data||event.button!==0||event.target.tagName==='INPUT') return;
  event.preventDefault(); const value=railValue(event), upper=Number($('upper').value), lower=Number($('lower').value);
  railDrag=$('single').checked?'upper':Math.abs(value-upper)<Math.abs(value-lower)?'upper':Math.abs(value-upper)>Math.abs(value-lower)?'lower':event.clientX>document.querySelector('.layer-track').getBoundingClientRect().left?'upper':'lower';
  $(railDrag).focus(); $('layer-rail').setPointerCapture(event.pointerId); moveRail(event);
});
$('layer-rail').addEventListener('pointermove',moveRail);
for(const type of ['pointerup','pointercancel','lostpointercapture']) $('layer-rail').addEventListener(type,()=>{railDrag=undefined;});
for(const side of ['upper','lower']) $(`${side}-number`).addEventListener('change',()=>{ if(!data) return; const value=Number($(`${side}-number`).value); $(side).value=String(Number.isFinite(value)?Math.max(1,Math.min(data.layers.length,Math.round(value))):1); stop(); update(side,true); });
$('single').addEventListener('change',()=>{ stop(); update($('single').checked?'upper':'lower',true); });
for(const id of ['event-section','path-section']) $(id).addEventListener('toggle',()=>{
  const key=id==='event-section'?'markers':'paths';
  if($(id).open!==displaySettings.legendExpanded[key]) saveDisplaySettings();
});
$('color').addEventListener('change',()=>{ recolor(); update(); saveDisplaySettings(); });
$('render-mode').addEventListener('change',()=>{ stop(); recolor(); update(); saveDisplaySettings(); });
$('step').addEventListener('input',()=>{ stop(); update(); });
$('fit').addEventListener('click',()=>fit()); $('top').addEventListener('click',()=>fit(true)); $('iso').addEventListener('click',()=>fit());
$('zoom').addEventListener('input',()=>{ zoomEditing=true; });
$('zoom').addEventListener('change',commitZoom);
$('zoom').addEventListener('keydown',event=>{
  if(event.key==='Enter') { event.preventDefault(); commitZoom(); }
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); zoomEditing=false; syncZoom(); }
});
$('zoom-in').addEventListener('click',()=>setZoom(zoomPercent()*1.25));
$('zoom-out').addEventListener('click',()=>setZoom(zoomPercent()/1.25));
$('file-close').addEventListener('click',()=>{ $('file-notice').hidden=true; });
$('file-reload').addEventListener('click',()=>$('reload').click());
$('reload').addEventListener('click',()=>{
  if(zoomReferenceDistance) reloadView={
    position:camera.position.clone(),target:controls.target.clone(),distance:zoomReferenceDistance,
    far:zoomReferenceFar,isModel:!!model,range:viewer.range()
  };
  vscode.postMessage({type:'reload'});
});
$('details-toggle').addEventListener('click',()=>{
  const opening=$('details-popover').hidden;
  if(opening) syncDetails();
  $('details-popover').hidden=!opening;
  $('details-toggle').setAttribute('aria-expanded',String(opening));
});
$('details-close').addEventListener('click',()=>closeDetails(true));
document.addEventListener('pointerdown',event=>{
  if(!$('details-popover').hidden&&!$('details-popover').contains(event.target)&&!$('details-toggle').contains(event.target)) closeDetails($('details-popover').contains(document.activeElement));
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!$('details-popover').hidden) { event.preventDefault(); closeDetails(true); }
});
$('structure-toggle').addEventListener('click',()=>{ const opening=$('structure-popover').hidden; $('structure-popover').hidden=!opening; $('structure-toggle').setAttribute('aria-expanded',String(opening)); if(opening) document.querySelector('.structure-select[aria-current=true]')?.focus(); });
$('structure-close').addEventListener('click',()=>{ closeStructure(); $('structure-toggle').focus(); });
$('parameters-filter').addEventListener('input',updateParameters);
document.addEventListener('pointerdown',event=>{
  if(!$('structure-popover').hidden&&!$('structure-popover').contains(event.target)&&event.target!==$('structure-toggle')) closeStructure();
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape') return;
  if(!$('structure-popover').hidden) { closeStructure(); $('structure-toggle').focus(); }
});
$('plate').addEventListener('change',()=>{ selectedPlate=Number($('plate').value); clear(); updateStructure(); warning(); status(t('plateParsing')); vscode.postMessage({type:'plate',index:selectedPlate}); });
$('play').addEventListener('click',()=>{
  if(!data) return;
  if(timer) { stop(); return; }
  if(Number($('step').value)>=Number($('step').max)) { $('step').value='0'; update(); }
  const upper=Number($('upper').value), lower=$('single').checked?upper:Number($('lower').value);
  const start=data.layers[lower-1].start, ticksPerLayer=Math.max(6,Math.ceil(200/(upper-lower+1)));
  $('play').textContent='⏸'; $('play').setAttribute('aria-label',t('pause'));
  timer=setInterval(()=>{
    if(animation!==undefined) return;
    const step=Number($('step').value), layer=layerForSegment(start+step);
    const advance=Math.max(1,Math.ceil((layer.end-layer.start)/ticksPerLayer));
    const next=Math.min(step+advance,layer.end-start,Number($('step').max));
    $('step').value=String(next); update(); if(next>=Number($('step').max)) stop();
  },30);
});
try {
  renderer=new THREE.WebGLRenderer({antialias:true}); renderer.setPixelRatio(Math.min(devicePixelRatio,2)); $('viewport').prepend(renderer.domElement);
  controls=new OrbitControls(camera,renderer.domElement); controls.enableDamping=true;
  trackCameraMotion(controls);
  surfacePan=installSurfacePan(controls,(x,y)=>surfacePicker.pick(renderer,scene,camera,x,y,
    [marker,...eventObjects,bed,...pathObjects.filter(object=>object.userData.category==='travel')]),requestRender);
  renderer.domElement.addEventListener('wheel',event=>{
    if(!event.ctrlKey) return;
    // OrbitControls guesses pinch gestures from whether it saw Control keydown.
    // The VS Code host may receive that keydown instead. Normalize Ctrl+wheel
    // before OrbitControls so focus cannot change the acceleration or double it.
    event.preventDefault(); event.stopImmediatePropagation();
    renderer.domElement.dispatchEvent(new WheelEvent('wheel',{
      clientX:event.clientX,clientY:event.clientY,deltaX:event.deltaX,deltaY:event.deltaY*10,deltaZ:event.deltaZ,
      deltaMode:event.deltaMode,ctrlKey:false,shiftKey:event.shiftKey,altKey:event.altKey,metaKey:event.metaKey,
      bubbles:event.bubbles,cancelable:true
    }));
  },{capture:true,passive:false});
  controls.addEventListener('change',()=>{syncZoom();requestRender();});
  controls.addEventListener('start',()=>{zoomEditing=false;syncZoom();});
  const observer=new ResizeObserver(()=>{ const width=$('viewport').clientWidth,height=$('viewport').clientHeight; renderer.setSize(width,height); camera.aspect=width/Math.max(height,1); camera.updateProjectionMatrix(); requestRender(); }); observer.observe($('viewport'));
  requestRender();
  renderer.domElement.addEventListener('webglcontextlost',event=>{ event.preventDefault(); stop(); status(t('webglLost')); });
  window.addEventListener('unload',()=>{ stop(); cancelAnimationFrame(animation); observer.disconnect(); surfacePan.dispose(); surfacePicker.dispose(); controls.dispose(); markerOcclusion.dispose(); renderer.dispose(); });
  if(!comparisonMode) vscode.postMessage({type:'ready'});
} catch(error) { status(t('webglStartError')); warning([t('webglRequired',error.message)]); }

// Both entry points use the same controls, bead renderer and camera behavior.
export const viewer={vscode,decode,load:showToolpath,structure:loadStructure,clear,
  range() {
    if(!data) return;
    const upper=Number($('upper').value),lower=Number($('lower').value),single=$('single').checked;
    return {upperZ:data.layers[upper-1].z,lowerZ:data.layers[lower-1].z,single,all:!single&&lower===1&&upper===data.layers.length};
  },
  filter(predicate,refresh=true) { comparisonFilter=predicate; visibilityVersion++; if(refresh) { recolor(); update(); } },
  pick(event) {
    if(!data||!renderer) return;
    const rect=renderer.domElement.getBoundingClientRect(), ray=new THREE.Raycaster();
    ray.params.Line.threshold=camera.position.distanceTo(controls.target)/Math.max(rect.height,1)*5;
    ray.setFromCamera(new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2),camera);
    const hits=[];
    for(const object of pathObjects) {
      if(!object.visible) continue;
      const {indices,bead,drawStart,drawEnd}=object.userData;
      if(!bead) { for(const hit of ray.intersectObject(object,false)) hits.push({distance:hit.distance,index:indices[Math.floor(hit.index/2)]}); continue; }
      const positions=new Float32Array((drawEnd-drawStart)*6);
      for(let i=drawStart;i<drawEnd;i++) positions.set(data.positions.subarray(indices[i]*6,indices[i]*6+6),(i-drawStart)*6);
      const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(positions,3));
      const proxy=new THREE.LineSegments(geometry);
      for(const hit of ray.intersectObject(proxy,false)) hits.push({distance:hit.distance,index:indices[drawStart+Math.floor(hit.index/2)]});
      geometry.dispose(); proxy.material.dispose();
    }
    hits.sort((a,b)=>a.distance-b.distance);
    if(hits.length) {const index=hits[0].index;return {side:data.sides[index],line:data.lines[index],index,data};}
  }
};
