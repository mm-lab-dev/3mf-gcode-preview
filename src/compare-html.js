const {comparisonTranslator}=require('./compare-i18n');
function getCompareHtml(options) {
  const {getHtml}=require('./html');
  const t=comparisonTranslator(options.language);
  const extra=`<section id="comparison-bar" aria-label="${t('title')}">
<button id="text-diff" disabled>${t('textDiff')}</button>
<label>${t('view')}<select id="comparison-view"><option value="overlay">${t('overlay')}</option><option value="a">A</option><option value="b">B</option></select></label>
<label>${t('rounding')}<select id="precision"><option value="0">${t('exact')}</option><option value="0.001">0.001 mm</option><option value="0.01">0.01 mm</option><option value="0.1">0.1 mm</option></select></label>
<details id="comparison-info"><summary>${t('results')}</summary><div class="comparison-content"><div id="summary"></div>
<details><summary>${t('settings')} <output id="settings-count"></output></summary><table><thead><tr><th>${t('key')}</th><th>A</th><th>B</th></tr></thead><tbody id="settings"></tbody></table></details>
<details><summary>${t('hashes')}</summary><pre id="hashes"></pre></details><details><summary>${t('warnings')}</summary><pre id="warnings"></pre></details><p>${t('limitations')}</p><p>${t('order')}</p></div></details>
<div class="comparison-files"><label>A <span id="file-a"></span><select id="plate-a" aria-label="A ${t('plate')}" disabled></select></label><label>B <span id="file-b"></span><select id="plate-b" aria-label="B ${t('plate')}" disabled></select></label></div></section>`;
  const filters=`<section id="comparison-filters"><strong>${t('title')}</strong><fieldset id="visibility"><legend>${t('count')}</legend>${['common','onlyA','onlyB','changed'].map((key,i)=>`<label><input type="checkbox" data-class="${i}" checked><span class="swatch c${i}"></span>${t(key)} <output id="count-${i}">—</output></label>`).join('')}</fieldset><details id="comparison-help"><summary>${t('help')}</summary><p>${t('changedHelp')}</p></details><p id="missing-z"></p><small id="comparison-order"></small><small>${t('source')}</small><pre id="picked"></pre></section>`;
  return getHtml(options).replace('<body>','<body data-comparison="true">')
    .replace('</head>',`<link rel="stylesheet" href="${options.comparisonStyleUri??options.styleUri}"></head>`)
    .replace('<select id="plate"','<select hidden id="plate"')
    .replace('<div class="structure-content">',`<label id="structure-source">${t('structureSource')}<select id="structure-side"><option value="0">A</option><option value="1">B</option></select></label><div class="structure-content">`)
    .replace('</header>',`</header>${extra}`)
    .replace('<details id="event-section"',`${filters}<details id="event-section"`)
    .replace('<option value="feature">',`<option value="difference">${t('difference')}</option><option value="feature">`);
}
module.exports={getCompareHtml};
