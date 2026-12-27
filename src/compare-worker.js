const { parentPort } = require('node:worker_threads');
const { createHash } = require('node:crypto');
const { inspectArchive } = require('./archive');
const { checkInputSize } = require('./size-limits');
const { parseComparison } = require('./compare');
let archives;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
parentPort.on('message', message => {
  try {
    if (message.type === 'init') {
      archives = undefined;
      if (!Array.isArray(message.files) || message.files.length !== 2) throw Error('Invalid comparison.');
      archives = message.files.map(file => {
        const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
        checkInputSize(bytes.length, file.name);
        const archive = /\.gcode$/i.test(file.name)
          ? { plates: [{ name: file.name, gcode: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }] }
          : inspectArchive(bytes);
        if (archive.plates.some(p => p.gcode.includes('\0'))) throw Error('Binary G-code is not supported.');
        return { ...archive, hash: digest(bytes) };
      });
      if (archives.every(archive => archive.plates.length)) {
        parentPort.postMessage({ type: 'plates', id: message.id, plates: archives.map(a => a.plates.map(p => p.name)) });
      } else {
        parentPort.postMessage({ type: 'structureResult', id: message.id, structures: archives.map(a => a.structure) });
      }
    } else if (message.type === 'compare') {
      if (!archives || !Array.isArray(message.plates) || message.plates.length !== 2) throw Error('Invalid comparison.');
      const texts = archives.map((a, i) => {
        const index = message.plates[i];
        if (!Number.isInteger(index) || !a.plates[index]) throw Error('Unknown plate.');
        return a.plates[index].gcode;
      });
      const { paths, summary, comparison, gcodeSettings } = parseComparison(...texts, message.precision);
      // Only render buffers cross into the webview; raw text stays in the extension host.
      const packed = paths.map((p, side) => ({
        ...p, eValues: undefined,
        ...Object.fromEntries(Object.entries(p).filter(([,array])=>ArrayBuffer.isView(array)).map(([key,array]) => {
          return [key, Buffer.from(array.buffer, array.byteOffset, array.byteLength).toString('base64')];
        })),
        classes: Buffer.from(comparison.classes[side]).toString('base64')
      }));
      parentPort.postMessage({
        type: 'result', id: message.id, paths: packed, texts, summary, gcodeSettings, selectedPlates: message.plates,
        structures: archives.map(a=>a.structure), plateNames: archives.map(a=>a.plates.map(p=>p.name)),
        counts: comparison.counts, precision: message.precision,
        fileHashes: archives.map(a => a.hash),
        gcodeHashes: texts.map(text => digest(Buffer.from(text, 'utf8')))
      });
    }
  } catch (error) {
    parentPort.postMessage({ type: 'error', id: message.id, message: error.message });
  }
});
