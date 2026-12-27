import fields from './compare-inheritable-fields.json';
import { parameterPath } from './parameters';

// Scope and format snapshot from 3mf-slicer's settings catalog. Values and
// origins are resolved independently on each side from the archived settings.
export function inheritanceScope(kind, rows, unreadable, parent, subtype) {
  const file = kind === 'project' ? 'projectSettings' : 'settings';
  const local = new Map();
  for (const row of rows) {
    if (row.file !== file || row.instance || !Object.hasOwn(fields, row.key)) continue;
    local.set(row.key, local.has(row.key) ? null : row.value);
  }
  return {kind, file, local, unreadable:unreadable.has(file), parent, subtype, resolved:new Map()};
}

function allows(scope, key) {
  if (key === 'part_layer_height' || key === 'part_layer_height_fit') {
    return scope.kind === 'part' && (!scope.subtype || scope.subtype === 'normal_part');
  }
  return fields[key].scopes.includes(scope.kind);
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function normalized(value, format) {
  if (format === 'text') return value;
  const text = String(value).trim();
  if (format === 'switch') {
    if (/^(?:true|1)$/i.test(text)) return true;
    if (/^(?:false|0)$/i.test(text)) return false;
    return null;
  }
  const percent = text.endsWith('%');
  const number = percent ? text.slice(0,-1) : text;
  if (!decimal.test(number) || !Number.isFinite(Number(number)) || (percent && format === 'number')) return null;
  return percent && format === 'numberOrPercent' ? Number(number) + '%' : Number(number);
}

function scalarCell(scope, value, format) {
  const comparable = normalized(value, format);
  return comparable === null ? null : {value, comparable, kind:scope.kind, file:scope.file};
}

function cell(scope, value, field, parent) {
  if (value === null) return null;
  if (!field.vector) return scalarCell(scope,value,field.format);
  let items;
  try {
    items = scope.kind === 'project' && value.startsWith('[')
      ? JSON.parse(value) : value ? value.split(',') : [];
  } catch {
    return null;
  }
  if (!Array.isArray(items) || items.some(item => !['string','number','boolean'].includes(typeof item))) return null;
  const inherits = item => field.format !== 'text' && typeof item === 'string' && item.trim() === 'nil';
  const inherited = items.some(inherits) ? parent()?.items : undefined;
  const slots = items.map((item,index) => {
    if (!inherits(item)) return scalarCell(scope,item,field.format);
    // Slot positions are comparable when the two stored vectors have the same layout.
    return inherited?.length === items.length ? inherited[index] : null;
  });
  if (slots.includes(null)) return null;
  return {
    value:slots.map(slot => slot.value).join(', '),
    comparable:JSON.stringify(slots.map(slot => slot.comparable)),
    kind:scope.kind, file:scope.file, items:slots
  };
}

function resolve(scope, key) {
  if (!scope) return null;
  if (scope.resolved.has(key)) return scope.resolved.get(key);
  const field = fields[key];
  let result = null;
  if (scope.kind === 'project' && !field.project) return null;
  if (scope.kind !== 'project' && !allows(scope,key)) return resolve(scope.parent,key);
  if (!scope.unreadable) {
    const local = scope.local.get(key);
    const inherits = local === undefined ||
      ((key === 'extruder' || key === 'part_layer_height') && local !== null && normalized(local,'number') === 0);
    result = inherits
      ? resolve(scope.parent,key === 'part_layer_height' ? 'layer_height' : key)
      : cell(scope,local,field,() => resolve(scope.parent,key));
  }
  scope.resolved.set(key,result);
  return result;
}

export function compareInheritedSettings(left, right, source) {
  const keys = new Set();
  for (const root of [left, right]) {
    for (let parent = root; parent; parent = parent.parent) {
      for (const key of parent.local.keys()) {
        if (parent.kind === 'project' && !fields[key].project) continue;
        if (allows(left,key) && allows(right,key)) keys.add(key);
      }
    }
  }
  return [...keys].map(key => {
    const a = resolve(left,key), b = resolve(right,key);
    const contributors = [a,b].map(cell => cell?.items?.length ? cell.items : cell ? [cell] : []);
    const [originsA,originsB] = contributors;
    const status = !a || !b ? 'parameterUncomparable' : a.comparable !== b.comparable ? 'valueChanged' :
      originsA.some((origin,i) => origin.kind !== originsB[i].kind) ? 'sourceOnly' : '';
    return {
      key, source, status, values:[a?.value ?? null, b?.value ?? null],
      origins:contributors.map(items =>
        [...new Map(items.map(item => [item.kind,item])).values()].map(item => ({
          kind:item.kind === left.kind ? 'effectiveLocal' :
            item.kind === 'project' ? 'effectiveProject' : 'effectiveObject',
          path:parameterPath(item)
        }))),
      paths:[...new Set(contributors.flat().map(parameterPath))]
    };
  });
}
