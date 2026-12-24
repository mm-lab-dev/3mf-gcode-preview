const { unzipSync, strFromU8 } = require('fflate');
const { checkInputSize, previewFilter } = require('./size-limits');
const presetPath = /^Metadata\/(?:print_setting|process_settings|machine_settings|filament_settings)_\d+\.config$/i;
function inspectArchive(bytes) {
  checkInputSize(bytes.length);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('This file is not a ZIP-based 3MF.');
  const files = unzipSync(bytes, { filter: previewFilter(name =>
    /\.gcode$/i.test(name) || presetPath.test(name) || /^(?:Metadata\/(?:model_settings|project_settings|slice_info)\.config|3D\/3dmodel\.model)$/i.test(name)
  ) });
  const names=Object.keys(files);
  const plates = names.filter(name=>/\.gcode$/i.test(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(name => ({ name, gcode: strFromU8(files[name]) }));
  const source=pattern=>{ const name=names.find(value=>pattern.test(value)); return name?strFromU8(files[name]):null; };
  const structure={
    presets:names.filter(name=>presetPath.test(name)).map(name=>({name,content:strFromU8(files[name])})),
    settings:source(/^Metadata\/model_settings\.config$/i),
    projectSettings:source(/^Metadata\/project_settings\.config$/i),
    sliceInfo:source(/^Metadata\/slice_info\.config$/i),
    model:source(/^3D\/3dmodel\.model$/i)
  };
  return { plates, structure };
}
module.exports = { inspectArchive };
