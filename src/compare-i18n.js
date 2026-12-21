const {localeFor}=require('./i18n');
const words = {
  en: {
    view: "View",
    overlay: "Overlay",
    structureSource: "Structure / settings source",
    results: "Results / settings differences",
    difference: "Difference",
    selectFiles: "Select two files to compare",
    invalidFiles: "Select exactly two different G-code or 3MF files.",
    overlayOrder: "Within each Z: A then B (display order, not execution order)",
    originalOrder: "Original {0} path order",
    sourceLine: "{0}: G-code line {1}",
    title: 'G-code comparison', textDiff: 'Text diff', loading: 'Comparing…',
    plate: 'Plate', rounding: 'Coordinate rounding', exact: 'None', fit: 'Fit', top: 'Top', single: 'Single Z',
    z: 'Z position', common: 'Common', onlyA: 'A only', onlyB: 'B only', changed: 'Conditions / direction',
    help: 'How to read differences',
    changedHelp: 'Conditions / direction: the endpoints match (after rounding when selected), but speed, tool, width, height, feature, source-command E or path direction differs. Turn this off to focus on path positions; turn it on to inspect printing conditions. Width and height differences can change the bead shape. Small numerical differences are included; this is not a judgment of print quality.',
    travel: 'Travel', identical: 'Identical', different: 'Different', bytes: 'File bytes',
    gcode: 'Selected G-code', commands: 'Command text', settings: 'Settings differences',
    first: 'First differing command', source: 'Click a path to open its source line.',
    limitations: 'Paths are matched by segment endpoints in absolute coordinates. Rounding affects the overlay only. Different segmentation is highlighted; partial overlaps are not merged. Changed attributes: speed, tool, line width, height, type, direction or source-command E value (not modal extrusion simulation).',
    warnings: 'Parser warnings', noSettings: 'No settings differences', key: 'Setting',
    hashes: 'SHA-256 (file / selected G-code)', order: 'Overlay does not compare execution order.',
    missingZ: 'No matching layer on one side at this Z.', count: 'Segments (whole plate)'
  },
  ja: {
    view: "表示",
    overlay: "重ね合わせ",
    structureSource: "構成・設定の参照元",
    results: "比較結果・設定差",
    difference: "差分",
    selectFiles: "比較する2ファイルを選択",
    invalidFiles: "G-codeまたは3MFの異なる2ファイルを選択してください。",
    overlayOrder: "層内はA→Bの表示順（実行順の再現ではありません）",
    originalOrder: "{0}の元の経路順",
    sourceLine: "{0}: G-code行 {1}",
    title: 'G-code比較', textDiff: 'テキスト差分', loading: '比較中…',
    plate: 'プレート', rounding: '座標の丸め', exact: 'なし', fit: '全体表示', top: '上面', single: '単一Z',
    z: 'Z位置', common: '共通', onlyA: 'Aのみ', onlyB: 'Bのみ', changed: '条件・方向の差',
    help: '差分の見方',
    changedHelp: '条件・方向の差：両端点が対応し（丸め指定時は丸め後）、速度・ツール・線幅・厚さ・線種・元命令のE値・進行方向のいずれかが異なる区間です。経路の位置に注目するときはOFF、印刷条件を調べるときはONにします。線幅・厚さの違いはフィラメントの形にも影響します。微小な数値差も含み、印刷品質の良否を示すものではありません。',
    travel: '移動経路', identical: '一致', different: '不一致', bytes: 'ファイルのバイト列',
    gcode: '選択G-code', commands: '実行命令テキスト', settings: '設定の差',
    first: '最初に異なる命令', source: '経路をクリックすると元の行を開きます。',
    limitations: '絶対座標の区間端点で対応付けます。丸めは重ね合わせ表示だけに適用します。区間分割が異なる場合は差分として表示し、部分的な重なりは統合しません。属性差は速度・ツール・線幅・高さ・線種・方向・元命令のE値です（押出のモーダル状態の同値判定ではありません）。',
    warnings: 'パーサーの警告', noSettings: '設定の差なし', key: '設定',
    hashes: 'SHA-256（ファイル／選択G-code）', order: '重ね合わせは実行順序を比較しません。',
    missingZ: 'このZに対応するレイヤーが片側にありません。', count: '区間数（プレート全体）'
  }
};
function comparisonTranslator(language) {
  const locale=localeFor(language);
  return (key,...args)=>{
    const value=words[locale][key];
    if(value===undefined) throw new Error('Missing comparison translation: '+locale+'.'+key);
    return value.replace(/\{(\d+)\}/g,(_,index)=>String(args[Number(index)]??''));
  };
}
module.exports={words,comparisonTranslator};
