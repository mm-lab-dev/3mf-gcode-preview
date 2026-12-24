const MiB = 1024 * 1024;
const ARCHIVE = 256;
const ENTRY = 128;
const TOTAL = 256;

function checkInputSize(size, filename = '') {
  if (/\.gcode$/i.test(filename)) {
    if (size > ENTRY * MiB) throw Error(`File exceeds the ${ENTRY} MiB input limit.`);
  } else if (size > ARCHIVE * MiB) {
    throw Error(`3MF exceeds the ${ARCHIVE} MiB input limit.`);
  }
}

// fflate calls the filter before allocating the entry's output buffer.
function previewFilter(select) {
  let count = 0, expanded = 0;
  return entry => {
    if (++count > 10000) throw Error('Too many entries in this 3MF.');
    if (!select(entry.name)) return false;
    const size = entry.compression === 0 ? Math.max(entry.size, entry.originalSize) : entry.originalSize;
    if (size > ENTRY * MiB) throw Error(`3MF expanded size exceeds the ${ENTRY} MiB entry limit: ${entry.name}`);
    expanded += size;
    if (expanded > TOTAL * MiB) throw Error(`3MF expanded size exceeds the ${TOTAL} MiB total limit.`);
    return true;
  };
}

module.exports = { checkInputSize, previewFilter };
