import { compareParameters, sumCounts } from './compare-parameters';

const $ = id => document.getElementById(id);
const countLabels = {value:'valueDifferences', source:'sourceOnly'};
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

export function parameterDiffView(locale, t, metadataText, formatNumber) {
  const toggle = $('parameter-diff-toggle'), panel = $('parameter-diff');
  const tree = $('parameter-diff-tree'), search = $('parameter-diff-search');
  const only = $('parameter-diff-only'), body = $('parameter-diff-rows');
  const status = $('parameter-diff-status'), controls = $('parameter-diff-controls'), table = $('parameter-diff-table');
  const warnings = $('parameter-diff-unreadable');
  const structure = document.querySelector('#structure-popover .structure-content');
  const collapsed = new Set();
  let current, scopes, selected, busy = true;

  const format = value => value === null ? t('parameterUncomparable') :
    value === undefined ? t('parameterMissing') : value === '' ? t('parameterBlank') : value;
  const instanceLabel = instance => instance ? t(instance.type === 'position' ?
    'parameterInstancePosition' : 'parameterInstance', instance.id) : '';
  const label = scope => scope.path + (scope.missing ? ' · ' + t(scope.missing) : '');
  function updateToggle() {
    toggle.disabled = panel.hidden && (busy || !current);
  }
  function badge(kind, text) {
    const node = element('small', text);
    node.className = 'parameter-count-badge';
    node.dataset.countKind = kind;
    return node;
  }
  function renderTree(roots) {
    const all = {key:'all', name:t('allParameterScopes'), counts:sumCounts(scopes), children:[]};
    const prior = selected?.scope.key;
    const previousScroll = tree.scrollTop;
    const entries = new Map();
    function select(entry) {
      selected?.button.setAttribute('aria-current', 'false');
      selected = entry;
      selected.button.setAttribute('aria-current', 'true');
    }
    function item(scope) {
      const li = document.createElement('li'), row = element('div', '');
      row.className = 'structure-row';
      const button = element('button', '');
      button.type = 'button';
      button.className = 'structure-select';
      button.setAttribute('aria-current', 'false');
      const title = scope.name + (scope.missing ? ' · ' + t(scope.missing) : '');
      const labels = [], counts = element('span','');
      counts.className = 'parameter-counts';
      counts.setAttribute('aria-hidden','true');
      for (const [kind, count] of Object.entries(scope.counts)) {
        if (!count) continue;
        const number = formatNumber(count);
        const countLabel = t('parameterKindCount',t(countLabels[kind]),number);
        const mark = badge(kind,number);
        mark.title = countLabel;
        labels.push(countLabel);
        counts.append(mark);
      }
      if (!labels.length) {
        const zero = formatNumber(0);
        labels.push(t('parameterCount',zero));
        counts.append(badge('none',zero));
      }
      button.title = scope.path ? label(scope) : title;
      button.setAttribute('aria-label', [title,...labels].join(' · '));
      const itemName = element('span',title);
      itemName.className = 'parameter-scope-name';
      button.append(itemName,counts);
      const entry = {scope, button};
      entries.set(scope.key, entries.has(scope.key) ? undefined : entry);
      button.addEventListener('click', () => {
        select(entry);
        render();
        table.scrollTop = 0;
      });
      if (scope.children.length) {
        const expand = element('button', ''), children = document.createElement('ul');
        expand.type = 'button';
        expand.className = 'structure-expand';
        function updateExpansion() {
          const open = !collapsed.has(scope.key);
          children.hidden = !open;
          expand.textContent = open ? '▾' : '▸';
          expand.setAttribute('aria-expanded', String(open));
          expand.setAttribute('aria-label', metadataText(open ? 'hide' : 'show') + ' · ' + title);
        }
        expand.addEventListener('click', () => {
          if (collapsed.has(scope.key)) collapsed.delete(scope.key);
          else collapsed.add(scope.key);
          updateExpansion();
        });
        updateExpansion();
        children.append(...scope.children.map(item));
        row.append(expand, button);
        li.append(row, children);
      } else {
        const spacer = document.createElement('span');
        spacer.className = 'structure-expand';
        row.append(spacer, button);
        li.append(row);
      }
      return li;
    }
    const legend = element('div','');
    legend.className = 'parameter-count-legend';
    for (const [kind, key] of Object.entries(countLabels)) legend.append(badge(kind,t(key)));
    const list = document.createElement('ul');
    list.append(...[all, ...roots].map(item));
    tree.replaceChildren(legend,list);
    select(entries.get(prior) ?? entries.get(all.key));
    tree.scrollTop = previousScroll;
  }
  function render() {
    if (panel.hidden) return;
    tree.hidden = controls.hidden = table.hidden = busy || !current;
    status.textContent = busy ? t('loading') : !current ? t('parameterUnavailable') : '';
    status.hidden = !status.textContent;
    if (busy || !current) {
      body.replaceChildren();
      warnings.hidden = true;
      $('parameter-diff-count').textContent = '';
      return;
    }

    if (!scopes) {
      try {
        const comparison = compareParameters(current, locale, metadataText, t);
        scopes = comparison.scopes;
        const items = [
          ['parameterSourceUnreadable', comparison.unreadable],
          ['parameterSourceTruncated', comparison.truncated]
        ].flatMap(([key, sources]) => sources.flatMap((paths, side) =>
          paths.map(path => element('li', t(key, side === 0 ? 'A' : 'B', path)))));
        warnings.replaceChildren(...items);
        warnings.hidden = !items.length;
        renderTree(comparison.roots);
      } catch (error) {
        tree.hidden = controls.hidden = table.hidden = true;
        scopes = undefined;
        warnings.hidden = true;
        status.textContent = t('parameterUnavailable');
        status.hidden = false;
        console.error(error);
        return;
      }
    }

    const scope = selected.scope;
    const selection = scope.key === 'all' ? scopes : scope.rows ? [scope] : scope.children;
    const words = search.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const fragment = document.createDocumentFragment();
    let visible = 0, candidates = 0, available = 0;
    for (const scope of selection) {
      available += scope.rows.length;
      const rows = scope.rows.filter(row => !only.checked || row.status);
      candidates += rows.length;
      const matching = !words.length ? rows : rows.filter(row => {
        const origins = row.origins?.flat().map(origin => t(origin.kind)) ?? [];
        const text = [label(scope), row.key, instanceLabel(row.instance), row.source, ...row.paths, ...row.values.map(format), ...origins,
          row.status ? t(row.status) : ''].join(' ').toLocaleLowerCase();
        return words.every(word => text.includes(word));
      });
      if (!matching.length) continue;
      visible += matching.length;
      const heading = document.createElement('tr'), group = element('td', label(scope));
      heading.className = 'parameter-source';
      group.colSpan = 3;
      heading.append(group);
      fragment.append(heading);
      for (const row of matching) {
        const tr = document.createElement('tr'), key = element('td', row.key);
        tr.dataset.key = row.key;
        tr.dataset.status = row.status;
        if (row.changeKind) tr.dataset.countKind = row.changeKind;
        if (row.instance) key.append(element('small', instanceLabel(row.instance)));
        const source = element('small', row.source);
        source.title = row.paths.join('\n');
        key.append(source);
        if (row.status && row.status !== 'valueChanged') {
          const mark = row.changeKind ? badge(row.changeKind, t(row.status)) : element('small', t(row.status));
          mark.classList.add('parameter-row-status');
          key.append(mark);
        }
        tr.append(key, ...row.values.map((value, side) => {
          const cell = document.createElement('td'), display = element('span',format(value));
          display.className = 'parameter-value';
          cell.append(display);
          for (const origin of row.origins?.[side] ?? []) {
            const description = element('small', t(origin.kind));
            description.title = origin.path;
            description.className = 'parameter-origin';
            cell.append(description);
          }
          if (value == null || value === '') cell.className = 'parameter-placeholder';
          return cell;
        }));
        fragment.append(tr);
      }
    }
    body.replaceChildren(fragment);
    $('parameter-diff-count').textContent = t('parameterMatches', formatNumber(visible), formatNumber(candidates));
    status.hidden = visible > 0 || (!candidates && !warnings.hidden);
    status.textContent = t(!available ? 'noParameterRows' : !candidates ? 'noSettings' : 'noParameterMatches');
  }

  function setOpen(opening) {
    panel.hidden = !opening;
    structure.hidden = $('structure-source').hidden = opening;
    toggle.setAttribute('aria-pressed', String(opening));
    updateToggle();
    render();
  }
  toggle.addEventListener('click', () => setOpen(panel.hidden));
  $('structure-toggle').addEventListener('click', () => {
    if (!panel.hidden && !$('structure-popover').hidden) toggle.focus();
  });
  only.addEventListener('change', render);
  search.addEventListener('input', render);
  return {
    setOpen,
    setBusy(value) {
      busy = value;
      updateToggle();
      if (busy) render();
    },
    setResult(result) {
      current = result;
      scopes = undefined;
      updateToggle();
      render();
    },
    setFiles(names, uris) {
      for (const [i, side] of ['A', 'B'].entries()) {
        const cell = $('parameter-diff-' + side.toLowerCase());
        cell.textContent = side + ' · ' + names[i];
        cell.title = uris[i];
      }
    }
  };
}
