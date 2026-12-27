import filamentFields from './filament-fields.json';
const MAX_ROWS = 10000;

// Snapshot of the slicer's per-slot vector fields. Array length alone would
// also match printer settings when the nozzle and filament counts coincide.
const slotFields = new Set(filamentFields);
const slotKeys = ['filament_settings_id','filament_type','filament_colour','filament_ids','filament_self_index'];
const displayValue = value => typeof value === 'string' ? value : JSON.stringify(value);
export const parameterSource = {
  projectSettings:'projectSettingsSource', settings:'settingsSource', sliceInfo:'sliceInfoSource', model:'modelSource'
};
const parameterPaths = {
  projectSettings:'Metadata/project_settings.config', settings:'Metadata/model_settings.config',
  sliceInfo:'Metadata/slice_info.config', model:'3D/3dmodel.model'
};
export const parameterPath = row => parameterPaths[row.file] ?? row.file;
export function matchesNode(row,node) {
  const target=row.target;
  if(target.kind!==node.kind) return false;
  if(node.kind==='project') return true;
  if(node.kind==='plate') return String(target.plateId)===String(node.plateId);
  if(String(target.objectId)!==String(node.objectId)) return false;
  if(node.kind==='part') return String(target.partId)===String(node.partId);
  return !target.plateId||String(target.plateId)===String(node.plateId);
}
function filamentNodes(project,t,truncated) {
  const count = Math.max(...slotKeys.map(key=>Array.isArray(project[key])?project[key].length:0));
  if (!count) return [];
  if (count > MAX_ROWS) truncated.add('projectSettings');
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

function presetNodes(entries,t,unreadable,truncated) {
  const nodes=[];
  for (const {name,content} of entries??[]) {
    let values;
    try { values=JSON.parse(content.replace(/^\uFEFF/,'')); } catch { unreadable.add(name); continue; }
    if (!values || typeof values!=='object' || Array.isArray(values)) {
      unreadable.add(name);
      continue;
    }
    const keys = Object.keys(values);
    if (keys.length > MAX_ROWS) truncated.add(name);
    nodes.push({
      key:'preset:'+nodes.length,kind:'preset',children:[],file:name,
      name:typeof values.name==='string' && values.name.trim()?values.name:name.split('/').pop(),
      rows:()=>keys.slice(0,MAX_ROWS).map(key=>({file:name,source:t('presetSettingsSource'),key,value:displayValue(values[key])}))
    });
  }
  return nodes;
}

function parseParameters(source, t, {perSourceLimit = false} = {}) {
  const rows = [];
  const unreadable = new Set();
  const truncated = new Set();
  const counts = new Map();
  let filaments = [];
  const add = (file, target, key, value, instance) => {
    if (!key) return true;
    const count = counts.get(file) ?? 0;
    if ((perSourceLimit ? count : rows.length) >= MAX_ROWS) {
      truncated.add(file);
      return false;
    }
    rows.push({ file, target, key, value: String(value ?? ''), instance });
    counts.set(file,count+1);
    return true;
  };

  if (source?.projectSettings != null) {
    try {
      const project = JSON.parse(source.projectSettings.replace(/^\uFEFF/,''));
      if(project) filaments=filamentNodes(project,t,truncated);
      const visit = (value, key) => {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          for (const [name, child] of Object.entries(value)) {
            if (!visit(child, key ? `${key}.${name}` : name)) return false;
          }
          return true;
        }
        return add('projectSettings', {kind:'project'}, key || 'value', displayValue(value));
      };
      visit(project, '');
    } catch {
      unreadable.add('projectSettings');
    }
  }

  function xml(value, file) {
    if (value == null) return;
    if (/<!DOCTYPE|<!ENTITY/i.test(value)) {
      unreadable.add(file);
      return;
    }
    const document = new DOMParser().parseFromString(value, 'application/xml');
    if (document.getElementsByTagName('parsererror').length) {
      unreadable.add(file);
      return;
    }
    const ancestor = (node, name) => { for(let parent=node.parentElement; parent; parent=parent.parentElement) if(parent.localName===name) return parent; return null; };
    const meta = (node, key) => [...node.children].find(child=>child.localName==='metadata'&&child.getAttribute('key')===key)?.getAttribute('value');
    const instances = new WeakMap(), instanceCounts = new WeakMap();
    function instanceIdentity(node) {
      if (!instances.has(node)) {
        const parent = node.parentElement ?? node, object = meta(node,'object_id');
        if (!instanceCounts.has(parent)) instanceCounts.set(parent,new Map());
        const counts = instanceCounts.get(parent), position = (counts.get(object) ?? 0) + 1;
        counts.set(object,position);
        const local = meta(node,'instance_id'), identify = meta(node,'identify_id');
        instances.set(node,local ? {type:'instance',id:local} :
          identify ? {type:'identify',id:identify} : {type:'position',id:position});
      }
      return instances.get(node);
    }
    const plateId = plate => plate?.getAttribute('index') ?? (plate && (meta(plate,'plater_id') ?? meta(plate,'index')));
    const targetFor = node => {
      const plate=ancestor(node,'plate'), object=ancestor(node,'object'), instance=ancestor(node,'model_instance');
      const part=node.localName==='part' ? node : ancestor(node,'part');
      const objectId=object?.getAttribute('id') ?? (instance && meta(instance,'object_id'));
      if(part) return {kind:'part',objectId,partId:part.getAttribute('id')};
      if(objectId) return {kind:'object',objectId,plateId:instance?plateId(plate):null};
      if(plate) return {kind:'plate',plateId:plateId(plate)};
      return {kind:'project'};
    };
    for (const node of document.getElementsByTagName('*')) {
      if (!perSourceLimit && rows.length >= MAX_ROWS) break;
      if (['metadata', 'header_item'].includes(node.localName)) {
        const instance=ancestor(node,'model_instance');
        const key=node.getAttribute('key') ?? node.getAttribute('name');
        if(!key) continue;
        if (!add(file, targetFor(node), instance?`${t('modelInstanceLabel')} / ${key}`:key,
          node.getAttribute('value') ?? node.textContent?.trim(), instance && instanceIdentity(instance))) break;
      } else if (file === 'settings' && node.localName === 'part' && node.hasAttribute('subtype')) {
        if (!add(file,targetFor(node),'subtype',node.getAttribute('subtype'))) break;
      } else if (file === 'sliceInfo' && ['filament', 'nozzle'].includes(node.localName)) {
        const label=`${t(node.localName === 'filament' ? 'filamentLabel' : 'nozzleLabel')}${node.getAttribute('id') ? ` ${node.getAttribute('id')}` : ''}`;
        for (const attribute of node.attributes) {
          if (attribute.name !== 'id' && !add(file, targetFor(node), `${label} / ${attribute.name}`, attribute.value)) break;
        }
        if (truncated.has(file)) break;
      }
    }
  }
  xml(source?.settings, 'settings');
  xml(source?.sliceInfo, 'sliceInfo');
  xml(source?.model, 'model');
  const presets = presetNodes(source?.presets,t,unreadable,truncated);
  return {rows,filaments,presets,unreadable,truncated};
}

export { parseParameters };
