const {test}=require('node:test');
const assert=require('node:assert/strict');
const {zipSync,strToU8}=require('fflate');
const {inspectArchive}=require('../src/archive');
const {checkInputSize,previewFilter}=require('../src/size-limits');
const {modelArchive,slicedArchive}=require('./fixtures');
test('only numbered process, printer and filament presets enter the structure tree',()=>{
  const names=['print_setting_1','process_settings_2','machine_settings_3','filament_settings_4'];
  const files=Object.fromEntries([...names,'other_settings_1','filament_settings_backup'].map(name=>
    ['Metadata/'+name+'.config',strToU8(JSON.stringify({name}))]));
  const {structure}=inspectArchive(zipSync(files));
  assert.deepEqual(structure.presets.map(p=>JSON.parse(p.content).name),names);
});
test('extract multiple plates and structure metadata without changing source bytes',()=>{ const bytes=slicedArchive(),before=bytes.slice(); const result=inspectArchive(bytes); assert.equal(result.plates.length,2); assert.equal(result.plates[0].name,'Metadata/plate_1.gcode'); assert.match(result.structure.settings,/body_text/); assert.equal(result.structure.model,null); assert.deepEqual(bytes,before); });
test('shape-only 3MF is distinguishable from sliced 3MF and keeps its model tree source',()=>{ const result=inspectArchive(modelArchive()); assert.equal(result.plates.length,0); assert.match(result.structure.model,/<build>/); });
test('project and slice settings are extracted for parameter display',()=>{
  const result=inspectArchive(zipSync({
    'Metadata/project_settings.config':strToU8('{"layer_height":"0.2"}'),
    'Metadata/slice_info.config':strToU8('<config><plate><metadata key="nozzle_diameters" value="0.4"/></plate></config>')
  }));
  assert.equal(JSON.parse(result.structure.projectSettings).layer_height,'0.2');
  assert.match(result.structure.sliceInfo,/nozzle_diameters/);
});
test('plate order is numeric and case-insensitive G-code extension is accepted',()=>{ const bytes=zipSync({'Metadata/plate_10.gcode':strToU8('ten'),'Metadata/plate_2.GCODE':strToU8('two')}); assert.deepEqual(inspectArchive(bytes).plates.map(p=>p.gcode),['two','ten']); });
test('invalid archives fail',()=>{ assert.throws(()=>inspectArchive(strToU8('not a zip')),/not a ZIP/); assert.throws(()=>inspectArchive(Uint8Array.from([80,75,0,0]))); });
test('large unused object meshes do not block sliced plates',()=>{
  const bytes=zipSync({'3D/Objects/object_1.model':strToU8('unused'),'Metadata/plate_1.gcode':strToU8('G1 X10 E1')});
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  // The first central-directory entry is the skipped mesh.
  const offset=view.getUint32(bytes.length-6,true);
  view.setUint32(offset+24,266590064,true);
  assert.equal(inspectArchive(bytes).plates[0].gcode,'G1 X10 E1');
});
test('input limits distinguish the archive from standalone G-code',()=>{
  const MiB=1024*1024;
  checkInputSize(256*MiB,'print.gcode.3mf');
  assert.throws(()=>checkInputSize(256*MiB+1,'print.gcode.3mf'),/256 MiB/);
  checkInputSize(128*MiB,'print.GCODE');
  assert.throws(()=>checkInputSize(128*MiB+1,'print.GCODE'),/128 MiB/);
});
test('only selected entries count toward expansion limits, all count toward entry count',()=>{
  const select=previewFilter(name=>name.endsWith('.model'));
  const part={name:'mesh.model',originalSize:128*1024*1024};
  assert.equal(select({name:'other.png',originalSize:1e9}),false);
  assert.equal(select(part),true);
  assert.equal(select(part),true);
  assert.throws(()=>select({...part,originalSize:1}),/256 MiB total/);
  assert.throws(()=>previewFilter(()=>true)({...part,originalSize:1,compression:0,size:1e9}),/128 MiB entry limit: mesh.model/);
  const skip=previewFilter(()=>false);
  for(let i=0;i<10000;i++)skip(part);
  assert.throws(()=>skip(part),/Too many entries/);
});
test('excessive declared uncompressed size rejected before decompression',()=>{ const bytes=zipSync({'Metadata/plate_1.gcode':strToU8('G1')}); const copy=bytes.slice(); for(let i=0;i<copy.length-4;i++) if(copy[i]===80&&copy[i+1]===75&&copy[i+2]===1&&copy[i+3]===2) new DataView(copy.buffer).setUint32(i+24,129*1024*1024,true); assert.throws(()=>inspectArchive(copy),/expanded size/); });
