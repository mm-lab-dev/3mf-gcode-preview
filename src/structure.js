import { translator } from './i18n';
const productionNamespace = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06';
function children(node,name) { return [...node.children].filter(child=>child.localName===name); }
function first(node,name) { return children(node,name)[0]; }
function metadata(node,key) { return children(node,'metadata').find(item=>item.getAttribute('key')===key)?.getAttribute('value')??null; }
function modelUuid(node) {
  return node?.getAttributeNS(productionNamespace,'UUID')||node?.getAttribute('uuid')||node?.getAttribute('UUID');
}
function partOrObject(node,id,name,fallback) {
  return {id,name:name||fallback,label:name,uuid:modelUuid(node),
    subtype:node?.getAttribute('subtype')};
}
function documentRoot(source) {
  if(!source||/<!DOCTYPE|<!ENTITY/i.test(source)) return null;
  const document=new DOMParser().parseFromString(source,'application/xml');
  return document.getElementsByTagName('parsererror').length?null:document.documentElement;
}
function uniqueResources(objects, identify) {
  const entries = new Map();
  for (const object of objects) {
    const key = identify(object);
    if (key) entries.set(key,entries.has(key) ? null : object);
  }
  return entries;
}
function sameRenumberedResource(a,b) {
  // The UUID is stable across saves, while the resource ID can be reassigned.
  const header = a.cloneNode(false);
  header.setAttribute('id',b.getAttribute('id'));
  return header.isEqualNode(b.cloneNode(false)) && a.childNodes.length === b.childNodes.length &&
    [...a.childNodes].every((child,i) => child.isEqualNode(b.childNodes[i]));
}
export function matchModelResources(left, right) {
  const matches = [new Map(),new Map()];
  if (!left || !right) return matches;
  const a = documentRoot(left), b = left === right ? a : documentRoot(right);
  if (a?.localName !== 'model' || b?.localName !== 'model' || a.getAttribute('unit') !== b.getAttribute('unit')) return matches;
  // Placement belongs to the build section. Resource IDs belong to the model definitions.
  const objects = model => {
    const resources = first(model,'resources');
    return resources ? children(resources,'object') : [];
  };
  const [leftObjects,rightObjects] = [a,b].map(objects);
  const idOf = object => object.getAttribute('id');
  const [leftIds,rightIds] = [leftObjects,rightObjects].map(list => uniqueResources(list,idOf));
  const [leftUuids,rightUuids] = [leftObjects,rightObjects].map(list => uniqueResources(list,modelUuid));
  for (const [id,object] of leftIds) {
    if (!object) continue;
    let match = rightIds.get(id);
    if (!match || !object.isEqualNode(match)) {
      const uuid = modelUuid(object);
      match = leftUuids.get(uuid) === object ? rightUuids.get(uuid) : undefined;
      if (!match || !sameRenumberedResource(object,match)) continue;
    }
    const rightId = idOf(match);
    if (rightIds.get(rightId) !== match || matches[1].has(rightId)) continue;
    matches[0].set(id,id);
    matches[1].set(rightId,id);
  }
  return matches;
}
function bambuStructure(root,t) {
  if(!root) return [];
  const objects=new Map(children(root,'object').map(object=>{
    const id=object.getAttribute('id');
    const parts=children(object,'part').map(part=>{
      const partId=part.getAttribute('id');
      return partOrObject(part,partId,metadata(part,'name'),t('partLabel',partId));
    });
    return [id,{...partOrObject(object,id,metadata(object,'name'),t('objectLabel',id)),parts}];
  }));
  return children(root,'plate').map((plate,index)=>{
    const platerId = metadata(plate,'plater_id');
    const plateIndex = plate.getAttribute('index') ?? metadata(plate,'index');
    const fileNumber = platerId||plateIndex||String(index+1), label = metadata(plate,'plater_name');
    return {
      id:platerId||String(index+1),
      parameterId:plate.getAttribute('index')??platerId??plateIndex,
      fileNumber,
      name:label||t('plateLabel',platerId||index+1),
      comparisonName:label||t('plateLabel',fileNumber),
      filename:metadata(plate,'gcode_file'),
      objects:children(plate,'model_instance').map(instance=>objects.get(metadata(instance,'object_id'))).filter(Boolean)
    };
  });
}
function modelStructure(root,t) {
  if(!root) return [];
  const resources=first(root,'resources'), build=first(root,'build'); if(!resources||!build) return [];
  const objects=new Map(children(resources,'object').map(node=>[node.getAttribute('id'),node]));
  return children(build,'item').filter(item=>item.getAttribute('printable')!=='0').map(item=>{
    const id=item.getAttribute('objectid'), object=objects.get(id), components=object&&first(object,'components');
    const parts=components?children(components,'component').map(component=>{
      const childId=component.getAttribute('objectid'), child=objects.get(childId);
      return {...partOrObject(child,childId,child?.getAttribute('name'),t('partLabel',childId)),fromModel:true};
    }):[];
    return {...partOrObject(object,id,object?.getAttribute('name'),t('objectLabel',id)),parts,fromModel:true};
  });
}
function matchPlateFiles(configured, plateNames) {
  const path = value => value.replace(/\\/g,'/').replace(/^\/+/,'').toLowerCase();
  return plateNames.map((name,index)=>{
    const entry = path(name);
    const plateNumber = entry.match(/(?:^|\/)plate_(\d+)\.gcode$/)?.[1];
    const exact = configured.filter(plate=>plate.filename && path(plate.filename)===entry);
    if(exact.length===1) return exact[0];
    if(!exact.length) {
      const numbered = plateNumber === undefined ? [] : configured.filter(plate=>
        !plate.filename && /^\d+$/.test(plate.fileNumber) && Number(plate.fileNumber) === Number(plateNumber));
      if(numbered.length===1) return numbered[0];
      if(!plateNumber && configured.length===plateNames.length && !configured[index].filename) return configured[index];
    }
    return {name,objects:[]};
  });
}
export function parseStructure(source,plateNames=[],language='ja',matchByFilename=false) {
  const t=translator(language), configured=bambuStructure(documentRoot(source?.settings),t);
  if(configured.length) {
    if(!plateNames.length) return matchByFilename ?
      configured.map(plate=>({...plate,name:plate.comparisonName})) : configured;
    if(matchByFilename) return matchPlateFiles(configured,plateNames);
    return plateNames.map((name,index)=>configured.find(plate=>plate.filename?.toLowerCase()===name.toLowerCase())||configured[index]||{id:String(index+1),name:t('plateLabel',index+1),objects:[]});
  }
  const objects=modelStructure(documentRoot(source?.model),t);
  if (matchByFilename) {
    const slicePlates=bambuStructure(documentRoot(source?.sliceInfo),t);
    if (slicePlates.length) {
      const plates = slicePlates.map(plate=>({
        ...plate,name:plate.comparisonName,objects:slicePlates.length===1?objects:[]
      }));
      return plateNames.length ? matchPlateFiles(plates,plateNames) : plates;
    }
  }
  if(!objects.length && !plateNames.length) return [];
  if(!plateNames.length) return [{id:'1',name:t('plateLabel',1),objects}];
  return plateNames.map((_,index)=>({id:String(index+1),name:t('plateLabel',index+1),objects:plateNames.length===1?objects:[]}));
}
