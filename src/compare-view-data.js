// Adapt comparison paths to the normal viewer without changing source G-code.
const arrays={positions:[Float32Array,6],types:[Uint8Array,1],sourceTypes:[Uint32Array,1],speeds:[Float32Array,1],tools:[Uint16Array,1],lines:[Uint32Array,1],widths:[Float32Array,1],displayWidths:[Float32Array,1],heights:[Float32Array,1],dimensionSources:[Uint8Array,1],classes:[Uint8Array,1]};
const eventArrays={eventPositions:[Float32Array,3],eventKinds:[Uint8Array,1],eventIndices:[Uint32Array,1],eventLayers:[Uint32Array,1]};
function decodePath(p,decode) {
  const result={...p};
  for(const [key,[Type]] of Object.entries({...arrays,...eventArrays})) result[key]=decode(p[key],Type);
  return result;
}
function comparisonPath(paths,view='overlay') {
  if(view!=='overlay') {
    const side=view==='a'?0:1,p=paths[side];
    return {...p,sides:new Uint8Array(p.segmentCount).fill(side)};
  }
  const levels=new Map();
  paths.forEach((p,side)=>p.layers.forEach((layer,layerIndex)=>{
    const z=Math.round(layer.z*100000)/100000;
    if(!levels.has(z)) levels.set(z,[]);
    levels.get(z).push({side,layer,layerIndex});
  }));
  const entries=[...levels].sort(([a],[b])=>a-b), selected=[];
  const motionEnds=paths.map(p=>new Uint32Array(p.segmentCount));
  const layerStarts=paths.map(p=>new Uint32Array(p.layers.length));
  const layerMaps=paths.map(p=>new Int32Array(p.layers.length).fill(-1));
  const layers=entries.map(([z,parts],li)=>{
    const start=selected.length;
    for(const {side,layer,layerIndex} of parts) {
      layerMaps[side][layerIndex]=li;
      layerStarts[side][layerIndex]=selected.length;
      for(let i=layer.start;i<layer.end;i++) {
        if(!(side===1&&paths[side].classes[i]===0)) {
          selected.push([side,i]);
        }
        motionEnds[side][i]=selected.length;
      }
    }
    const metadata={...parts[0].layer,number:li+1,z,start,end:selected.length,extrusion:0,travel:0};
    for(const key of ['pathZRange','widthRange','displayWidthRange','heightRange']) {
      const ranges=parts.map(p=>p.layer[key]).filter(Boolean);
      if(ranges.length) metadata[key]=[Math.min(...ranges.map(r=>r[0])),Math.max(...ranges.map(r=>r[1]))];
    }
    for(const [key,op] of [['bottomZ',Math.min],['topZ',Math.max]]) {
      const values=parts.map(p=>p.layer[key]).filter(Number.isFinite);
      if(values.length) metadata[key]=op(...values);
    }
    metadata.estimatedWidth=parts.some(p=>p.layer.estimatedWidth); metadata.estimatedHeight=parts.some(p=>p.layer.estimatedHeight);
    for(let i=start;i<selected.length;i++) { const [side,index]=selected[i]; metadata[paths[side].types[index]===9?'travel':'extrusion']++; }
    return metadata;
  });
  const result={...paths[0],layers,segmentCount:selected.length,sides:new Uint8Array(selected.length),sourceSegments:new Uint32Array(selected.length),beadSources:paths,sourceFeatures:paths.flatMap(p=>p.sourceFeatures),modelTime:null,totalTime:null,warnings:paths.flatMap((p,i)=>p.warnings.map(w=>`${i?'B':'A'}: ${w}`))};
  for(const [key,[Type,size]] of Object.entries(arrays)) {
    result[key]=new Type(selected.length*size);
    selected.forEach(([side,index],i)=>result[key].set(paths[side][key].subarray(index*size,(index+1)*size),i*size));
  }
  selected.forEach(([side,sourceIndex],i)=>{result.sides[i]=side;result.sourceSegments[i]=sourceIndex;if(side) result.sourceTypes[i]+=paths[0].sourceFeatures.length;});
  const events=[];
  const commonEvents=new Map();
  paths.forEach((p,side)=>{
    for(let i=0;i<p.eventCount;i++) {
      const sourceLayer=p.eventLayers[i],layer=p.layers[sourceLayer],kind=p.eventKinds[i];
      const original=Math.max(layer.start,Math.min(p.eventIndices[i],layer.end));
      const segment=Math.max(layer.start,Math.min(original-1,layer.end-1));
      const height=p.heights[segment]||layer.heightRange?.[1]||layer.pitch||0.2;
      const motion=p.positions.subarray(segment*6,segment*6+6);
      // Events are independent of path equality: an E-only command can create
      // a unique marker even when every neighboring motion is common.
      const key=JSON.stringify([kind,Math.round(layer.z*100000),...p.eventPositions.subarray(i*3,i*3+3),height,...(kind===2?motion:[])]);
      const remaining=commonEvents.get(key)||0;
      if(side===0) commonEvents.set(key,remaining+1);
      else if(remaining) {commonEvents.set(key,remaining-1);continue;}
      const mapped=original>layer.start?motionEnds[side][original-1]:layerStarts[side][sourceLayer];
      events.push({p,i,index:mapped,layer:layerMaps[side][sourceLayer],motion,height});
    }
  });
  events.sort((a,b)=>a.index-b.index);
  result.eventCount=events.length;
  // A referenced source motion may have been omitted from the overlay. Keep
  // its actual section separately instead of borrowing an unrelated neighbor.
  result.eventPathPositions=new Float32Array(events.length*6);
  result.eventPathHeights=new Float32Array(events.length);
  events.forEach(({motion,height},i)=>{result.eventPathPositions.set(motion,i*6);result.eventPathHeights[i]=height;});
  for(const [key,[Type,size]] of Object.entries(eventArrays)) {
    result[key]=new Type(events.length*size);
    events.forEach(({p,i,index,layer},j)=>{
      if(key==='eventIndices') result[key][j]=index;
      else if(key==='eventLayers') result[key][j]=layer;
      else result[key].set(p[key].subarray(i*size,(i+1)*size),j*size);
    });
  }
  return result;
}
module.exports={decodePath,comparisonPath};
