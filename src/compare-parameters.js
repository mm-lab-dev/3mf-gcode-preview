import { matchesNode, parameterPath, parameterSource, parseParameters } from './parameters';
import { matchModelResources, parseStructure } from './structure';
import { compareInheritedSettings, inheritanceScope } from './compare-inheritance';

function groupBy(items, keyFor) {
  const groups = new Map();
  for (const item of items) {
    const key = keyFor(item);
    if (key == null || key === '') continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

function pairSiblings(left, right, identifiers) {
  const pairs = new Map(), used = new Set();
  for (const identify of identifiers) {
    const a = groupBy(left.filter(node => !pairs.has(node)), identify);
    const b = groupBy(right.filter(node => !used.has(node)), identify);
    for (const [id, nodes] of a) {
      const matches = b.get(id);
      if (nodes.length !== 1 || matches?.length !== 1) continue;
      pairs.set(nodes[0], matches[0]);
      used.add(matches[0]);
    }
  }
  return left.map(node => [node, pairs.get(node)])
    .concat(right.filter(node => !used.has(node)).map(node => [undefined, node]));
}

function presetType(file) {
  const type = /(?:^|\/)(print_setting|process_settings|machine_settings|filament_settings)_\d+\.config$/i
    .exec(file)?.[1].toLowerCase();
  return type === 'print_setting' ? 'process_settings' : type;
}
const presetIdentity = node => JSON.stringify([presetType(node.file), node.name]);
const scopeKey = ({kind, objectId, partId}) => JSON.stringify([kind, objectId ?? null, partId ?? null]);

function metadataScopes(source, plate, t, resourceIds) {
  const {rows, filaments, presets, unreadable, truncated} = parseParameters(source, t, {perSourceLimit:true});
  const incomplete = new Set([...unreadable, ...truncated]);
  const byScope = groupBy(rows.filter(row => !unreadable.has(row.file)), row => scopeKey(row.target));
  function scope(node, parent) {
    const items = (byScope.get(scopeKey(node)) ?? []).filter(row => matchesNode(row, node))
      .map(row => ({...row, source: t(parameterSource[row.file])}));
    return {
      ...node,
      rows: () => items,
      ...(node.kind === 'plate' ? {} : {
        inheritance:inheritanceScope(node.kind,items,incomplete,parent?.inheritance,node.subtype)
      })
    };
  }
  const project = source && scope({kind:'project', name:t('projectLabel')});
  const plateScope = plate && scope({
    kind: 'plate', name: plate.name, plateId: plate.parameterId ?? plate.id,
    objects: [...new Map(plate.objects.map(object => [object.id, object])).values()].map(object => {
      const node = scope({...object, kind:'object', plateId:plate.parameterId ?? plate.id, objectId:object.id,
        resourceId:object.fromModel ? undefined : resourceIds?.get(object.id)},project);
      node.parts = object.parts.map(part => scope({...part, kind:'part', objectId:object.id, partId:part.id},node));
      return node;
    })
  });
  return {
    project, plate: plateScope,
    filaments: unreadable.has('projectSettings') ? [] : filaments, presets,
    unreadable, truncated, incomplete,
    unreadablePresetTypes: new Set([...unreadable].map(presetType).filter(Boolean))
  };
}

export function sumCounts(scopes) {
  const totals = {value:0, source:0};
  for (const {counts} of scopes) {
    totals.value += counts.value;
    totals.source += counts.source;
  }
  return totals;
}

const changeKinds = {valueChanged:'value', onlyA:'value', onlyB:'value', sourceOnly:'source'};

function subtractValues(rows, other) {
  const counts = new Map();
  for (const {value} of other) counts.set(value, (counts.get(value) ?? 0) + 1);
  return rows.filter(({value}) => {
    const count = counts.get(value) ?? 0;
    if (count) counts.set(value, count - 1);
    return !count;
  });
}

function compareRows(left, right, singleSource, cannotCompare) {
  // A paired preset can have a different ZIP entry name on each side.
  const identity = row => JSON.stringify([singleSource ? null : row.file, row.key, row.instance]);
  const a = groupBy(left, identity), b = groupBy(right, identity);
  const result = [];
  function add(first, second) {
    const row = first ?? second;
    const paths = [...new Set([first, second].filter(Boolean).map(parameterPath))];
    const values = [first, second].map((item, side) => item ? item.value : cannotCompare(row, side) ? null : undefined);
    const uncertainPair = first && second && first.value !== second.value &&
      (cannotCompare(first, 0) || cannotCompare(second, 1));
    const status = values.includes(null) || uncertainPair ? 'parameterUncomparable' :
      !first ? 'onlyB' : !second ? 'onlyA' : first.value !== second.value ? 'valueChanged' : '';
    result.push({key: row.key, instance: row.instance, source: row.source, paths, values, status});
  }
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const first = a.get(key) ?? [], second = b.get(key) ?? [];
    const onlyA = subtractValues(first, second), onlyB = subtractValues(second, first);
    const secondByValue = new Map(second.map(row => [row.value, row]));
    for (const row of subtractValues(first, onlyA)) add(row, secondByValue.get(row.value));
    // Only pair changed values when there is a single unmatched row on each side.
    if (onlyA.length === 1 && onlyB.length === 1) add(onlyA[0], onlyB[0]);
    else {
      onlyA.forEach(row => add(row, undefined));
      onlyB.forEach(row => add(undefined, row));
    }
  }
  return result;
}

export function compareParameters(result, locale, t, compareText) {
  const [sourceA, sourceB] = result.structures;
  const sameSettings = sourceA?.settings && sourceA.settings === sourceB?.settings;
  const uuid = node => node.uuid?.toLowerCase();
  const names = [node => node.label];
  if (sourceA?.model && sourceA.model === sourceB?.model) names.push(node =>
    node.fromModel && !node.uuid && !node.label ? node.id : undefined);
  const localId = node => node.fromModel ? undefined : node.id;
  const objectIdentity = sameSettings ? [localId,uuid,...names] : [uuid,node => node.resourceId,...names];
  const resourceIds = !sameSettings && sourceA?.settings && sourceB?.settings
    ? matchModelResources(sourceA.model,sourceB.model) : [];
  const sides = result.structures.map((source, i) => {
    const plates = source && (result.structurePlates?.[i] ?? parseStructure(source, result.plateNames[i], locale, true));
    return metadataScopes(source, plates?.[result.selectedPlates[i]], t, resourceIds[i]);
  });
  const [left, right] = sides, scopes = [], roots = [];
  function append([a, b], kind, parent, singleSource = false, group) {
    if (!a && !b) return;
    const names = a && b && a.name !== b.name ? a.name + ' ↔ ' + b.name : (a ?? b).name;
    const name = names === kind ? kind : compareText('parameterScope', kind, names);
    const nodes = [a, b];
    const cannotCompare = (row, side) => {
      const metadata = sides[side];
      if (singleSource) return nodes[side] ? metadata.truncated.has(nodes[side].file) :
        metadata.unreadablePresetTypes.has(presetType(row.file));
      if (metadata.incomplete.has(row.file)) return true;
      if (nodes[side]) return false;
      return ['object', 'part'].includes((a ?? b).kind) &&
        (metadata.unreadable.has('settings') || metadata.unreadable.has('model'));
    };
    const inherited = a && b && (a.kind === 'object' || a.kind === 'part')
      ? compareInheritedSettings(a.inheritance,b.inheritance,compareText('effectiveSetting')) : [];
    const inheritedKeys = new Set(inherited.map(row => row.key));
    const storedRows = node => (node?.rows() ?? [])
      .filter(row => row.file !== 'settings' || row.instance || !inheritedKeys.has(row.key));
    const rows = compareRows(storedRows(a),storedRows(b),singleSource,cannotCompare).concat(inherited);
    const counts = {value:0, source:0};
    for (const row of rows) {
      row.changeKind = changeKinds[row.status];
      if (row.changeKind) counts[row.changeKind]++;
    }
    const missing = a && b ? '' :
      rows.some(row => row.status === 'parameterUncomparable') ? 'parameterUncomparable' : !a ? 'onlyB' : 'onlyA';
    const scope = {
      name: names, missing, rows, counts,
      path: parent ? parent.path + ' › ' + name : name,
      key: JSON.stringify([parent?.key ?? group?.key, kind,
        nodes.map(node => node && (node.uuid || node.file || node.key || node.id || node.plateId || node.name))]),
      children: []
    };
    scopes.push(scope);
    ((parent ?? group)?.children ?? roots).push(scope);
    return scope;
  }

  if (result.gcodeSettings) {
    const gcodeName = compareText('gcodeParameters');
    const gcodeSides = result.gcodeSettings.map((entries, i) => ({
      name: result.plateNames[i][result.selectedPlates[i]],
      rows: () => entries.map(([key, value]) => ({file: gcodeName, source: gcodeName, key, value}))
    }));
    append(gcodeSides, gcodeName).name = gcodeName;
  }
  append([left.project, right.project], t('projectLabel'));
  const plate = append([left.plate, right.plate], compareText('plate'));
  for (const pair of pairSiblings(left.plate?.objects ?? [], right.plate?.objects ?? [], objectIdentity)) {
    const object = append(pair, compareText('parameterObject'), plate);
    const [a,b] = pair;
    const sameResource = a?.resourceId && a.resourceId === b?.resourceId;
    const partIdentity = sameSettings ? [localId,uuid,...names] : sameResource ?
      [uuid,localId,...names] : [uuid,...names];
    for (const parts of pairSiblings(a?.parts ?? [], b?.parts ?? [], partIdentity)) {
      append(parts, compareText('parameterPart'), object);
    }
  }
  const filaments = {key:'filaments', name:t('filamentLabel'), children:[]};
  for (const pair of pairSiblings(left.filaments, right.filaments, [node => node.key])) {
    append(pair, t('filamentLabel'), undefined, false, filaments);
  }
  const presets = {key:'presets', name:t('embeddedPresets'), children:[]};
  for (const pair of pairSiblings(left.presets, right.presets, [presetIdentity])) {
    append(pair, t('embeddedPresets'), undefined, true, presets);
  }
  for (const group of [filaments, presets]) {
    if (!group.children.length) continue;
    group.counts = sumCounts(group.children);
    roots.push(group);
  }
  const unreadable = sides.map(side => [...side.unreadable].map(file => parameterPath({file})));
  const truncated = sides.map(side => [...side.truncated].map(file => parameterPath({file})));
  return {scopes, roots, unreadable, truncated};
}
