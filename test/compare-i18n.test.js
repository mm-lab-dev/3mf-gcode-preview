const {test}=require('node:test');
const assert=require('node:assert/strict');
const {words,comparisonTranslator}=require('../src/compare-i18n');
const {getCompareHtml}=require('../src/compare-html');
const {localizeDiagnostic,translator}=require('../src/i18n');

test('all comparison labels and placeholders exist in Japanese and English',()=>{
  assert.deepEqual(Object.keys(words.ja).sort(),Object.keys(words.en).sort());
  for(const key of Object.keys(words.en)) {
    const placeholders=text=>[...(text.match(/\{\d+\}/g)||[])].sort();
    assert.deepEqual(placeholders(words.ja[key]),placeholders(words.en[key]),key);
    for(const locale of ['ja','en']) {
      assert.ok(words[locale][key].trim());
      assert.ok(comparisonTranslator(locale)(key,'A','12').trim());
    }
  }
  assert.equal(comparisonTranslator('ja-JP')('title'),words.ja.title);
  assert.equal(comparisonTranslator('de')('title'),words.en.title);
  assert.throws(()=>comparisonTranslator('en')('missing-key'),/Missing comparison translation/);
  for(const locale of ['ja','en']) {
    const html=getCompareHtml({scriptUri:'script.js',styleUri:'style.css',comparisonStyleUri:'compare.css',nonce:'test',cspSource:"'self'",language:locale});
    assert.ok(html.includes(words[locale].structureSource));
    assert.ok(html.includes(words[locale].changedHelp));
    assert.doesNotMatch(html,/undefined|\{\d+\}/);
    if(locale==='en') assert.doesNotMatch(html,/[\u3040-\u30ff\u3400-\u9fff]/);
  }
});

test('comparison errors and raw parser notices have Japanese translations and preserve English originals',()=>{
  const errors=[
    'Binary G-code is not supported.', 'Invalid comparison.', 'Invalid coordinate rounding.',
    'Unknown plate.', 'File exceeds the 128 MiB input limit.',
    '3MF exceeds the 256 MiB input limit.',
    '3MF expanded size exceeds the 128 MiB entry limit: Metadata/plate_1.gcode',
    '3MF expanded size exceeds the 256 MiB total limit.',
    'sample.3mf: No sliced G-code. Model-only 3MF cannot be compared.',
    'Comparison worker exited: 1', 'Special tool selection commands are not simulated.',
    'G389: unsupported G command omitted.',
    'M221: firmware behavior is not simulated; preview may differ from printer execution.'
  ];
  for(const error of errors) for(const prefix of ['', 'A: ', 'B: ']) {
    const value=prefix+error,ja=localizeDiagnostic(value,translator('ja'),'ja');
    assert.notEqual(ja,value,value);
    assert.match(ja,/[\u3040-\u30ff\u3400-\u9fff]/);
    assert.ok(ja.startsWith(prefix));
    assert.equal(localizeDiagnostic(value,translator('en'),'en'),value);
  }
  const manifest=require('../package.json');
  const en=require('../package.nls.json'),ja=require('../package.nls.ja.json');
  assert.deepEqual(Object.keys(en).sort(),Object.keys(ja).sort());
  for(const match of JSON.stringify(manifest).matchAll(/%([^%]+)%/g)) {
    assert.ok(en[match[1]]&&ja[match[1]],match[1]);
  }
});
