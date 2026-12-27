const { parseGcode } = require('./gcode');

function executionLines(text) {
  return text.split(/\r?\n/).map(line => line.split(';')[0].trim()).filter(Boolean);
}

function settings(text) {
  const values = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^;\s*([a-z][a-z0-9_]*)\s*=\s*(.*)$/i);
    if (match) values.set(match[1], match[2]);
  }
  return values;
}

function summarize(a, b, [configA, configB] = [settings(a), settings(b)]) {
  const commandsA = executionLines(a), commandsB = executionLines(b);
  const keys = [...new Set([...configA.keys(), ...configB.keys()])].sort();
  let firstCommand = -1;
  for (let i = 0; i < Math.max(commandsA.length, commandsB.length); i++) {
    if (commandsA[i] !== commandsB[i]) { firstCommand = i; break; }
  }
  return {
    textIdentical: a === b,
    commandsIdentical: firstCommand === -1,
    commandCounts: [commandsA.length, commandsB.length],
    firstCommand: firstCommand === -1 ? null : {
      number: firstCommand + 1, a: commandsA[firstCommand] ?? '', b: commandsB[firstCommand] ?? ''
    },
    settings: keys.filter(key => configA.get(key) !== configB.get(key))
      .map(key => ({ key, a: configA.get(key) ?? '', b: configB.get(key) ?? '' }))
  };
}

// Matching consumes occurrences, not just keys: repeated/overlapping paths must not disappear.
function comparePaths(a, b, precision = 0) {
  if (![0, 0.001, 0.01, 0.1].includes(precision)) throw Error('Invalid coordinate rounding.');
  const classes = [new Uint8Array(a.types.length).fill(1), new Uint8Array(b.types.length).fill(2)];
  const keyFor = (data, index) => {
    const p = Array.from(data.positions.subarray(index * 6, index * 6 + 6),
      value => precision ? Math.round(value / precision) : value);
    const start = p.slice(0, 3).join(','), end = p.slice(3).join(',');
    return start < end ? start + '/' + end : end + '/' + start;
  };
  const signature = (data, i) => [
    data.types[i], data.tools[i], data.speeds[i], data.widths[i], data.heights[i], data.eValues?.[i] ?? '',
    ...Array.from(data.positions.subarray(i * 6, i * 6 + 6),
      value => precision ? Math.round(value / precision) : value)
  ].join(',');
  const buckets = new Map();
  for (let j = 0; j < b.types.length; j++) {
    const key = keyFor(b, j);
    if (!buckets.has(key)) buckets.set(key, { indices: [], signatures: new Map() });
    const bucket = buckets.get(key), attributes = signature(b, j);
    if (!bucket.signatures.has(attributes)) bucket.signatures.set(attributes, { indices: [], head: 0 });
    bucket.signatures.get(attributes).indices.push(j);
    bucket.indices.push(j);
  }
  // Group A too, so unchanged duplicate attributes are paired before changed duplicates.
  const groups = new Map();
  for (let i = 0; i < a.types.length; i++) {
    const key = keyFor(a, i);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  for (const [key, left] of groups) {
    const bucket = buckets.get(key);
    if (!bucket) continue;
    const remaining = [];
    for (const i of left) {
      const match = bucket.signatures.get(signature(a, i));
      if (!match || match.head >= match.indices.length) { remaining.push(i); continue; }
      const j = match.indices[match.head++];
      classes[0][i] = classes[1][j] = 0;
    }
    const right = bucket.indices.filter(j => classes[1][j] === 2);
    for (let k = 0; k < Math.min(remaining.length, right.length); k++) {
      const i = remaining[k], j = right[k];
      classes[0][i] = classes[1][j] = 3;
    }
  }
  const counts = [0, 0, 0, 0];
  for (const value of classes[0]) counts[value]++;
  for (const value of classes[1]) if (value === 2) counts[2]++;
  return { classes, counts };
}

function parseComparison(a, b, precision) {
  const paths = [parseGcode(a), parseGcode(b)];
  [a, b].forEach((text, side) => {
    const values = text.split(/\r?\n/).map(line => {
      const match = line.split(';')[0].match(/(?:^|\s)E([+-]?(?:\d+\.?\d*|\.\d+))/i);
      return match ? Number(match[1]) : null;
    });
    paths[side].eValues = Array.from(paths[side].lines, line => values[line - 1]);
  });
  const comparison = a === b
    ? { classes: paths.map(p => new Uint8Array(p.types.length)), counts: [paths[0].types.length, 0, 0, 0] }
    : comparePaths(...paths, precision);
  const configs = [settings(a), settings(b)];
  return { paths, summary: summarize(a, b, configs), comparison, gcodeSettings: configs.map(config => [...config]) };
}

module.exports = { comparePaths, summarize, parseComparison };
