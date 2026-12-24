import filamentFields from './filament-fields.json';
const MAX_ROWS = 10000;

// Snapshot of the slicer's per-slot vector fields. Array length alone would
// also match printer settings when the nozzle and filament counts coincide.
const slotFields = new Set(filamentFields);
const slotKeys = ['filament_settings_id','filament_type','filament_colour','filament_ids','filament_self_index'];
const displayValue = value => typeof value === 'string' ? value : JSON.stringify(value);
function filamentNodes(project,t) {
  const count = Math.max(...slotKeys.map(key=>Array.isArray(project[key])?project[key].length:0));
  if (!count) return [];
  const fields = Object.entries(project).filter(([key,value])=>
    slotFields.has(key) && Array.isArray(value) && value.length===count);
  const at = (key,i) => Array.isArray(project[key]) && typeof project[key][i]==='string' ? project[key][i] : '';
  return Array.from({length:Math.min(count,MAX_ROWS)},(_,i)=>({
    key:'filament:'+i, kind:'filament', children:[],
    name:(i+1)+' · '+(at('filament_settings_id',i)||at('filament_type',i)||t('filamentLabel')),
    color:at('filament_colour',i),
    rows:()=>fields.map(([key,values])=>({file:'projectSettings',source:t('filamentSettingsSource'),key,value:displayValue(values[i])}))
  }));
}

function presetNodes(entries,t) {
  const nodes=[];
  for (const {name,content} of entries??[]) {
    let values;
    try { values=JSON.parse(content.replace(/^\uFEFF/,'')); } catch { continue; }
    if (!values || typeof values!=='object' || Array.isArray(values)) continue;
    nodes.push({
      key:'preset:'+nodes.length,kind:'preset',children:[],
      name:typeof values.name==='string' && values.name.trim()?values.name:name.split('/').pop(),
      rows:()=>Object.keys(values).slice(0,MAX_ROWS).map(key=>({file:name,source:t('presetSettingsSource'),key,value:displayValue(values[key])}))
    });
  }
  return nodes;
}

function parseParameters(source, t) {
  const rows = [];
  let filaments = [];
  const add = (file, target, key, value) => {
    if (key && rows.length < MAX_ROWS) rows.push({ file, target, key, value: String(value ?? '') });
  };

  if (source?.projectSettings) {
    try {
      const project = JSON.parse(source.projectSettings.replace(/^\uFEFF/,''));
      if(project) filaments=filamentNodes(project,t);
      const visit = (value, key) => {
        if (rows.length >= MAX_ROWS) return;
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          for (const [name, child] of Object.entries(value)) visit(child, key ? `${key}.${name}` : name);
        } else add('projectSettings', {kind:'project'}, key || 'value', displayValue(value));
      };
      visit(project, '');
    } catch { /* A malformed optional settings file must not hide the preview. */ }
  }

  function xml(value, file) {
    if (!value || /<!DOCTYPE|<!ENTITY/i.test(value)) return;
    const document = new DOMParser().parseFromString(value, 'application/xml');
    if (document.getElementsByTagName('parsererror').length) return;
    const ancestor = (node, name) => { for(let parent=node.parentElement; parent; parent=parent.parentElement) if(parent.localName===name) return parent; return null; };
    const meta = (node, key) => [...node.children].find(child=>child.localName==='metadata'&&child.getAttribute('key')===key)?.getAttribute('value');
    const plateId = plate => plate?.getAttribute('index') ?? (plate && (meta(plate,'plater_id') ?? meta(plate,'index')));
    const targetFor = node => {
      const plate=ancestor(node,'plate'), object=ancestor(node,'object'), part=ancestor(node,'part'), instance=ancestor(node,'model_instance');
      const objectId=object?.getAttribute('id') ?? (instance && meta(instance,'object_id'));
      if(part) return {kind:'part',objectId,partId:part.getAttribute('id')};
      if(objectId) return {kind:'object',objectId,plateId:instance?plateId(plate):null};
      if(plate) return {kind:'plate',plateId:plateId(plate)};
      return {kind:'project'};
    };
    for (const node of document.getElementsByTagName('*')) {
      if (rows.length >= MAX_ROWS) break;
      if (['metadata', 'header_item'].includes(node.localName)) {
        const instance=ancestor(node,'model_instance');
        const key=node.getAttribute('key') ?? node.getAttribute('name');
        if(!key) continue;
        add(file, targetFor(node), instance?`${t('modelInstanceLabel')} / ${key}`:key, node.getAttribute('value') ?? node.textContent?.trim());
      } else if (file === 'sliceInfo' && ['filament', 'nozzle'].includes(node.localName)) {
        const label=`${t(node.localName === 'filament' ? 'filamentLabel' : 'nozzleLabel')}${node.getAttribute('id') ? ` ${node.getAttribute('id')}` : ''}`;
        for (const attribute of node.attributes) if (attribute.name !== 'id') add(file, targetFor(node), `${label} / ${attribute.name}`, attribute.value);
      }
    }
  }
  xml(source?.settings, 'settings');
  xml(source?.sliceInfo, 'sliceInfo');
  xml(source?.model, 'model');
  return {rows,filaments,presets:presetNodes(source?.presets,t)};
}

export { parseParameters };
