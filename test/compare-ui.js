const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Worker } = require('node:worker_threads');
const { once } = require('node:events');
const { getCompareHtml } = require('../src/compare-html');
const { strToU8, zipSync } = require('fflate');
const {PNG}=require('pngjs');
function orangePixels(buffer) {const png=PNG.sync.read(buffer);let count=0;for(let i=0;i<png.data.length;i+=4) {const [r,g,b]=png.data.subarray(i,i+3);if(r>100&&g>60&&r>g*1.1&&g>b*1.5) count++;}return count;}

async function main(locale) {
  const japanese=locale==='ja';
  const worker = new Worker(require.resolve('../dist/compare-worker.js'));
  const fixture = '; name = one\nG389\nG380\nM221 S100\nG28\nT1000\nG90\nM83\n;LAYER:0\nG1 Z0.2\nG1 X10 E1 F1200\nG1 Y10 E1\n;LAYER:1\nG1 Z0.4\nG1 X0 E1\nG1 Y0 E1\n';
  let lastResult;
  const messages = [];
  const errors = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(getCompareHtml({ scriptUri: '/compare-webview.js', styleUri: '/webview.css', comparisonStyleUri:'/compare.css', cspSource: "'self'", nonce: 'compare-test', language: locale }));
    } else if (['/compare-webview.js', '/compare.css','/webview.css'].includes(req.url)) {
      res.setHeader('Content-Type', req.url.endsWith('.js') ? 'text/javascript' : 'text/css');
      res.end(fs.readFileSync(path.join(__dirname, '..', 'dist', req.url.slice(1))));
    } else { res.statusCode = 404; res.end(); }
  });
  let browser;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-webgl'] });
    const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console',m=>{if(m.type()==='error') console.error(m.text());});
    const deliver = message => page.evaluate(value => window.postMessage(value, '*'), message);
    worker.on('message', async message => {
      const { texts, ...visible } = message;
      if(message.type==='result') lastResult=visible;
      await deliver(visible);
    });
    const initialize=()=>worker.postMessage({ type: 'init', files: [
          { name: 'left.gcode.3mf', bytes: zipSync({
            'Metadata/plate_1.gcode':strToU8(fixture),
            'Metadata/project_settings.config':strToU8(JSON.stringify({
              filament_type:['PLA','PETG'],filament_settings_id:['White PLA','Blue PETG'],
              filament_colour:['#FFFFFF','#0088FF'],nozzle_temperature:['210','245'],nozzle_diameter:['0.4','0.6']
            })),
            'Metadata/filament_settings_1.config':strToU8('{"name":"My preset","nozzle_temperature":["250"]}'),
            'Metadata/process_settings_1.config':strToU8('{invalid')
          }) },
          { name: 'right.gcode', bytes: strToU8(fixture.replace('name = one', 'name = two').replace('X10 E1', 'X10 E2').replace('Z0.4', 'Z0.6').replace('G1 Y10 E1',';WIPE_START\nG1 Y10 E1\n;WIPE_END')) }
        ] });
    await page.exposeFunction('hostMessage', async message => {
      messages.push(message);
      if (message.type === 'ready') {
        await deliver({ type: 'files', names: ['left.gcode.3mf', 'right.gcode'], uris: ['/left.gcode.3mf', '/right.gcode'] });
        initialize();
      } else if(message.type==='reload') {
        await deliver({type:'loading'}); initialize();
      } else if (message.type === 'compare') worker.postMessage({ ...message, id: 1 });
    });
    await page.addInitScript(() => { window.acquireVsCodeApi = () => ({ postMessage: message => window.hostMessage(message),getState:()=>window.previewState,setState:state=>{window.previewState=state;} }); });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => !document.getElementById('text-diff').disabled,{},{timeout:15000}).catch(async error=>{console.error('UI errors:',errors,'status:',await page.locator('#status').innerText());throw error;});
    await page.locator('#comparison-info > summary').click();
    assert.match(await page.locator('#summary').innerText(), japanese?/ファイルのバイト列: 不一致/:/File bytes: Different/);
    assert.ok(Number(await page.locator('#count-3').innerText()) > 0);
    assert.equal(await page.locator('#settings tr').count(), 1);
    await page.locator('#comparison-info > summary').click();
    assert.equal(await page.locator('#render-mode').inputValue(),'bead');
    assert.equal(await page.locator('#compare').count(),0);
    assert.equal(await page.locator('#comparison-bar #structure-side').count(),0);
    assert.equal(await page.locator('#structure-popover #structure-side').count(),1);
    const comparisonsBeforeStructure=messages.filter(m=>m.type==='compare').length;
    await page.locator('#structure-toggle').click();
    const sourceHeading=page.locator('#parameters-rows .parameter-source td').first();
    assert.equal(await sourceHeading.innerText(),japanese?'プロジェクト設定':'Project settings');
    assert.equal(await sourceHeading.getAttribute('title'),'Metadata/project_settings.config');
    assert.deepEqual(await page.locator('.structure-group').allTextContents(),japanese?['フィラメント','同梱プリセット']:['Filament','Embedded presets']);
    assert.equal(await page.locator('.structure-swatch').count(),2);
    await page.locator('[data-key="filaments"]').click();
    assert.ok(await page.locator('[data-key="filament:1"]').isHidden());
    await page.locator('[data-key="filaments"]').click();
    assert.equal(await page.locator('[data-key="filament:1"]').innerText(),'2 · Blue PETG');
    await page.locator('[data-key="filament:1"]').click();
    assert.equal(await sourceHeading.innerText(),japanese?'フィラメント設定':'Filament settings');
    assert.equal(await sourceHeading.getAttribute('title'),'Metadata/project_settings.config');
    assert.match(await page.locator('#parameters-rows').innerText(),/nozzle_temperature\s+245/);
    assert.doesNotMatch(await page.locator('#parameters-rows').innerText(),/nozzle_diameter|210/);
    assert.equal(await page.locator('[data-key^="preset:"]').count(),1);
    await page.locator('[data-key="preset:0"]').click();
    assert.equal(await sourceHeading.innerText(),japanese?'プリセット設定':'Preset settings');
    assert.equal(await sourceHeading.getAttribute('title'),'Metadata/filament_settings_1.config');
    await page.locator('#parameters-filter').fill('filament_settings_1.config');
    assert.match(await page.locator('#parameters-rows').innerText(),/nozzle_temperature[\s\S]*250/);
    await page.locator('#structure-side').selectOption('1');
    assert.equal(await page.locator('.structure-group').count(),0);
    assert.equal(messages.filter(m=>m.type==='compare').length,comparisonsBeforeStructure,'structure source does not recalculate or change compared paths');
    await page.locator('#structure-close').click();
    assert.equal(await page.locator('#warning').isVisible(),false,'routine notices stay hidden in the overlay');
    assert.equal(await page.locator('#legend [data-category]:not([data-category="travel"])').count(),0);
    assert.equal(await page.locator('#legend [data-category="travel"]').count(),1);
    assert.ok(await page.locator('#iso').isVisible());
    assert.ok(await page.locator('#zoom').isEnabled());
    assert.ok(await page.locator('#play').isEnabled());
    assert.ok(await page.locator('#lower-number').isVisible());
    await page.locator('#top').click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#event-section').isVisible(),false);
    assert.equal(await page.locator('#event-legend button').count(),0);
    await page.locator('#single').check();
    await page.locator('#upper-number').fill('2');
    await page.locator('#upper-number').dispatchEvent('change');
    assert.match(await page.locator('#missing-z').innerText(), japanese?/片側/:/one side/);
    await page.locator('#single').uncheck();
    for (const input of await page.locator('[data-class]').all()) await input.uncheck();
    await page.locator('[data-class="3"]').check();
    await page.locator('#fit').click();
    await page.locator('#top').click();
    await page.locator('#text-diff').click();
    assert.ok(messages.some(message => message.type === 'textDiff'));
    await page.locator('#precision').selectOption('0.001');
    await page.waitForFunction(() => !document.getElementById('text-diff').disabled);
    assert.equal(messages.filter(m=>m.type==='compare').at(-1).precision, 0.001);
    await page.locator('#comparison-view').selectOption('a');
    assert.match(await page.locator('#comparison-order').innerText(),japanese?/Aの元/:/Original A/);
    assert.equal(await page.locator('#warning').isVisible(),false);
    assert.equal(await page.locator('#event-section').isVisible(),false);
    await page.locator('#comparison-view').selectOption('b');
    assert.equal(await page.locator('#warning').isVisible(),false);
    assert.equal(await page.locator('#event-section').isVisible(),false);
    assert.equal(await page.locator('#event-legend button').count(),0);
    await page.locator('#comparison-view').selectOption('overlay');
    await page.locator('#top').click();
    await page.waitForTimeout(300);
    await page.locator('#render-mode').selectOption('line');
    const linePixels=orangePixels(await page.locator('canvas').screenshot());
    await page.locator('#render-mode').selectOption('bead');
    const beadPixels=orangePixels(await page.locator('canvas').screenshot());
    assert.ok(beadPixels>linePixels*1.5,`bead renders filled width, not only lines: ${beadPixels} > ${linePixels}`);
    await page.locator('#color').selectOption('speed');
    assert.ok(await page.locator('#legend [data-category]:not([data-category="travel"])').count()>0);
    await page.locator('#color').selectOption('difference');
    assert.equal(await page.locator('#legend [data-category]:not([data-category="travel"])').count(),0);
    assert.ok(await page.locator('[data-class="3"]').isChecked());
    await page.locator('#zoom-in').click();
    assert.ok(Number(await page.locator('#zoom').inputValue())>100);
    await page.locator('#top').click();
    // The changed first extrusion lies horizontally in the fitted top view.
    const canvas = page.locator('canvas');
    const box = await canvas.boundingBox();
    await page.waitForTimeout(500);
    // Fit includes the complete plate, not only the filtered changed segment.
    for(let y=8;y<box.height&&!messages.some(m=>m.type==='source');y+=8) {
      await page.mouse.click(box.x+box.width/2,box.y+y);
      await page.waitForTimeout(10);
    }
    assert.ok(messages.some(message => message.type === 'source'), 'clicking highlighted geometry opens its source');
    const afterReload=new Promise(resolve=>{const listener=message=>{if(message.type==='result'){worker.off('message',listener);resolve();}};worker.on('message',listener);});
    await deliver({type:'fileStatus',statuses:[null,'changed']});
    await page.locator('#file-notice').waitFor();
    assert.match(await page.locator('#file-message').innerText(),japanese?/Bのファイルが更新/:/File B has changed/);
    assert.ok(!messages.some(m=>m.type==='reload'));
    await page.locator('#file-reload').click();
    await afterReload;
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    assert.equal(await page.locator('#precision').inputValue(),'0.001');
    assert.ok(messages.some(m=>m.type==='reload'));
    await deliver({type:'fileStatus',statuses:[null,null]});
    await page.locator('#file-notice').waitFor({state:'hidden'});
    await deliver({...lastResult,paths:lastResult.paths.map((p,i)=>i===0?{...p,warnings:[...p.warnings,'Invalid arc omitted near motion 12.']}:p)});
    await page.waitForFunction(()=>!document.getElementById('warning').hidden);
    assert.match(await page.locator('#warning').innerText(),japanese?/A: .*円弧/:/A: Invalid arc omitted/,'real geometry warnings retain their side label and localization');
    assert.doesNotMatch(await page.locator('#warning').innerText(),/unsupported G command|firmware behavior|Special tool selection/);
    if(!japanese) assert.doesNotMatch(await page.locator('body').innerText(),/[\u3040-\u30ff\u3400-\u9fff]/,'English comparison UI has no Japanese labels or diagnostics');
    assert.deepEqual(errors, []);
    await page.screenshot({ path: path.join(__dirname, '..', 'test-results', 'compare-ui-'+locale+'.png') });
    console.log('PASS comparison UI ('+locale+'): worker handshake, changed paths, settings, Z sync, visibility, precision, text diff, source click.');
  } finally {
    await browser?.close();
    await worker.terminate();
    await new Promise(resolve => server.close(resolve));
  }
}
(async()=>{for(const locale of ['ja','en']) await main(locale);})().catch(error => { console.error(error); process.exitCode = 1; });
