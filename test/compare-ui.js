const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Worker } = require('node:worker_threads');
const { EventEmitter, once } = require('node:events');
const { getCompareHtml } = require('../src/compare-html');
const { strToU8, zipSync } = require('fflate');
const {PNG}=require('pngjs');
function orangePixels(buffer) {const png=PNG.sync.read(buffer);let count=0;for(let i=0;i<png.data.length;i+=4) {const [r,g,b]=png.data.subarray(i,i+3);if(r>100&&g>60&&r>g*1.1&&g>b*1.5) count++;}return count;}

async function main(locale) {
  const japanese=locale==='ja';
  const worker = new Worker(require.resolve('../dist/compare-worker.js'));
  const fixture = '; name = one\nG389\nG380\nM221 S100\nG28\nT1000\nG90\nM83\n;LAYER:0\nG1 Z0.2\nG1 X10 E1 F1200\nG1 Y10 E1\n;LAYER:1\nG1 Z0.4\nG1 X0 E1\nG1 Y0 E1\n';
  let lastResult;
  let reloaded = false, pair = 'mixed';
  let modelRevision = 0;
  const messages = [];
  const displayEvents = new EventEmitter();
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
    const rightText = () => fixture.replace('name = one', 'name = ' + (reloaded ? 'reloaded' : 'two')).replace('X10 E1', 'X10 E2').replace('Z0.4', 'Z0.6').replace('G1 Y10 E1',';WIPE_START\nG1 Y10 E1\n;WIPE_END');
    const modelSettings = (side, offset) => '<config>' +
      '<object id="' + (1 + offset) + '" uuid="shared"><metadata key="name" value="Model '+side+'"/>' +
      (side==='A'?'<metadata key="wall_loops" value="2"/><metadata key="outer_wall_speed" value="50,60"/><metadata key="line_width" value="0.42"/><metadata key="review_local_note" value="A"/>':
        '<metadata key="review_other_note" value="B"/>') +
      '<part id="' + (2 + offset) + '"><metadata key="name" value="Part"/><metadata key="wall_loops" value="' + (2 + offset) + '"/>' +
      (side==='A'?'<metadata key="part_layer_height" value="0"/>':'') + '</part></object>' +
      [3,4].map(id => '<object id="' + (id + offset) + '"><metadata key="name" value="Duplicate"/><metadata key="wall_loops" value="' + id + '"/></object>').join('') +
      [3,2,1].map(plate => (plate === 3 ? '<plate index="3">' : '<plate><metadata key="plater_id" value="' + plate + '"/>') +
        (side === 'A' && plate !== 3 ? '<metadata key="gcode_file" value="Metadata/plate_' + plate + '.gcode"/>' : '') +
        '<metadata key="plate_temperature" value="' + (60 + plate + offset) + '"/>' +
        (plate === 1 ? (side === 'A' ? ['','shared','old'] : ['new','','shared'])
          .map(value => '<metadata key="repeated" value="' + value + '"/>').join('') : '') +
        (plate === 1 ? [3,4].map(id => '<model_instance><metadata key="object_id" value="' + (id + offset) + '"/></model_instance>').join('') +
          (side === 'A' ? [0,1] : [1,0]).map(id => '<model_instance><metadata key="object_id" value="' + (1 + offset) + '"/>' +
          '<metadata key="identify_id" value="' + (10 + id) + '"/>' +
          '<metadata key="swapped_test" value="' + (side === 'A' ? id : 1 - id) + '"/>' +
          '<metadata key="stable_test" value="' + id + '"/></model_instance>').join('') : '') + '</plate>').join('') +
      '</config>';
    const archive = side => {
      const left = side === 'A';
      return {name:side+'.3mf',bytes:zipSync({
        'Metadata/plate_1.gcode':strToU8(fixture),
        'Metadata/plate_2.gcode':strToU8(fixture.replace('name = one','name = plate-two')),
        'Metadata/plate_3.gcode':strToU8(fixture),
        'Metadata/model_settings.config':strToU8(modelSettings(side,left?0:10)),
        'Metadata/project_settings.config':strToU8(left?'{"sample_temperature":"210"}':'{invalid'),
        'Metadata/slice_info.config':strToU8(left?'<config><plate index="1"><nozzle id="1" selected_temperature="211"/></plate></config>':'<config>'),
        ['Metadata/machine_settings_'+(left?1:2)+'.config']:strToU8(left?'{"name":"Machine","sample_speed":"200"}':'{invalid'),
        ['Metadata/process_settings_'+(left?1:2)+'.config']:strToU8(JSON.stringify({name:'Process',wall_loops:left?2:3}))
      })};
    };
    const unsliced = side => ({
      name: 'model-'+side+'.3mf',
      bytes: zipSync({
        'Metadata/project_settings.config': strToU8(JSON.stringify({
          layer_height: side==='B'?'0.25':modelRevision?'0.22':'0.20',
          wall_loops: side==='B'?'2.0':'2',
          outer_wall_speed: ['50','60'],
          sparse_infill_density: side==='B'?'25%':'20%',
          filament_type: [side==='B'?'PETG':'PLA'],
          filament_settings_id: [side==='B'?'Generic PETG':'Generic PLA'],
          nozzle_temperature: [side==='B'?'245':'210']
        })),
        'Metadata/model_settings.config': strToU8(modelSettings(side,side==='A'?0:10))
      })
    });
    const mixed = () => [
          { name: 'left.gcode.3mf', bytes: zipSync({
            'Metadata/plate_1.gcode':strToU8(fixture + '; same = same\n; optional =\n'),
            'Metadata/project_settings.config':strToU8(JSON.stringify({
              filament_type:['PLA','PETG'],filament_settings_id:['White PLA','Blue PETG'],
              filament_colour:['#FFFFFF','#0088FF'],nozzle_temperature:['210','245'],nozzle_diameter:['0.4','0.6']
            })),
            'Metadata/filament_settings_1.config':strToU8('{"name":"My preset","nozzle_temperature":["250"]}'),
            'Metadata/process_settings_1.config':strToU8('{invalid')
          }) },
          { name: 'right.gcode', bytes: strToU8(rightText() + '; same = same\n') }
        ];
    const repeatedObjects = (edited, removeObject=false) => ['A','B'].map(side=>{
      const changed = edited && side==='B';
      const removed = changed && removeObject;
      const objectIds = removed ? [3] : [3,9];
      const resourceId = id => removed && id===3 ? 8 : id;
      const metadata = (key,value) => '<metadata key="'+key+'" value="'+value+'"/>';
      const settings='<config>'+objectIds.map(id=>'<object id="'+resourceId(id)+'">'+metadata('name',changed&&id===3?'Renamed Cube':'Cube')+
        metadata('extruder',id===3&&!changed?1:2)+(edited && id===3?metadata('outer_wall_speed','100,nil'):'')+
        [id+1,id+2].map(partId=>'<part id="'+partId+'" subtype="'+
          (edited&&partId===4?(changed?'negative_part':'modifier_part'):'normal_part')+'">'+
          metadata('name',changed&&partId===4?'Renamed Body':'Body')+metadata('wall_loops',partId)+
          (edited && partId===4?metadata('outer_wall_speed','80,nil'):'')+
          (edited && partId===5?metadata('outer_wall_speed',changed?'nil,80':'100,80'):'')+'</part>').join('')+
        '</object>').join('')+'<plate>'+metadata('plater_id',1)+
        objectIds.map(id=>'<model_instance>'+metadata('object_id',resourceId(id))+metadata('instance_id',0)+'</model_instance>').join('')+
        '</plate></config>';
      const model='<model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" '+
        'xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">'+
        '<metadata name="ModificationDate">'+(changed?'2026-01-02':'2026-01-01')+'</metadata>'+
        '<resources>'+objectIds.map(id=>'<object id="'+resourceId(id)+'" p:UUID="12345678-1234-1234-1234-'+
          String(id).padStart(12,'0')+'"><mesh><vertices>'+
          '<vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/>'+
          '</vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>').join('')+
        '</resources><build><item objectid="'+resourceId(3)+'" transform="1 0 0 0 1 0 0 0 1 '+(changed?5:0)+' 0 0"/>'+
        (removed?'':'<item objectid="9"/>')+'</build></model>';
      return {
        name:'repeated-model-'+side+'.3mf',
        bytes:zipSync({
          'Metadata/model_settings.config':strToU8(settings),
          ...(edited?{
            '3D/3dmodel.model':strToU8(model),
            'Metadata/project_settings.config':strToU8(JSON.stringify({outer_wall_speed:['200',changed?'220':'200']}))
          }:{})
        })
      };
    });
    const initialize=async()=>{
      const fixtures={
        mixed,
        archives:()=>[archive('A'),archive('B')],
        models:()=>[unsliced('A'),unsliced('B')],
        'model-sliced':()=>[unsliced('A'),archive('B')],
        'raw-model':()=>[mixed()[1],unsliced('B')],
        'sliced-with-slice-info':()=>['A','B'].map(side=>({
          name:'slice-'+side+'.3mf',
          bytes:zipSync({
            'Metadata/plate_3.gcode':strToU8(fixture),
            'Metadata/slice_info.config':strToU8('<config><plate index="3"><metadata key="plate_temperature" value="'+
              (side==='A'?'61':'71')+'"/></plate></config>'),
            '3D/3dmodel.model':strToU8('<model xmlns:prod="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">'+
              '<resources><object id="1" prod:UUID="12345678-1234-1234-1234-123456789abc">'+
              '<metadata name="stable_object_value">same</metadata><metadata name="changed_object_value">'+side+
              '</metadata></object></resources><build><item objectid="1"/></build></model>')
          })
        })),
        'large-project':()=>{
          const settings=Object.fromEntries(Array.from({length:9999},(_,i)=>['setting_'+i,i]));
          return ['A','B'].map(side=>({
            name:'large-'+side+'.3mf',
            bytes:zipSync({
              'Metadata/project_settings.config':strToU8(JSON.stringify(side==='A' ?
                {...settings, after_limit:'A'} : {...settings, extra_setting:'extra', after_limit:'B'})),
              'Metadata/model_settings.config':strToU8('<config><object id="1"><metadata key="name" value="Box"/>'+
                '<metadata key="wall_loops" value="'+(side==='A'?'2':'3')+'"/></object><plate index="1">'+
                '<model_instance><metadata key="object_id" value="1"/></model_instance></plate></config>')
            })
          }));
        },
        'anonymous-models':()=>['A','B'].map(side=>({
          name:'anonymous-'+side+'.3mf',
          bytes:zipSync({'3D/3dmodel.model':strToU8('<model><resources><object id="1">'+
            '<metadata name="stable_object_value">same</metadata></object></resources>'+
            '<build><item objectid="1"/></build></model>')})
        })),
        'same-model-settings':()=>repeatedObjects(false),
        'edited-model-settings':()=>repeatedObjects(true),
        'deleted-model-object':()=>repeatedObjects(true,true),
        'slice-metadata':()=>['A','B'].map(side=>({
          name:'slice-'+side+'.3mf',
          bytes:zipSync({'Metadata/slice_info.config':strToU8(
            '<config><plate index="3"><metadata key="plate_temperature" value="'+(side==='A'?'61':'71')+'"/></plate></config>'
          )})
        })),
        'empty-models':()=>['A','B'].map(side=>({
          name:'empty-'+side+'.3mf', bytes:zipSync({'3D/3dmodel.model':strToU8('<model/>')})
        }))
      };
      const files=fixtures[pair]?.()??['A','B'].map(side=>({
          name:side+'.gcode',
          bytes:strToU8(fixture.replace('; name = one\n',pair==='raw'? '':'\n; temperature = '+(side==='A'?'200':'205')+'\n'))
        }));
      await deliver({type:'files',names:files.map(file=>file.name),uris:files.map(file=>'/'+file.name)});
      worker.postMessage({type:'init',files});
    };
    await page.exposeFunction('hostMessage', async message => {
      messages.push(message);
      if (message.type === 'displayed') displayEvents.emit('displayed');
      if (message.type === 'ready') {
        await initialize();
      } else if(message.type==='reload') {
        reloaded=true;
        await deliver({type:'loading'}); await initialize();
      } else if (message.type === 'compare') worker.postMessage({ ...message, id: 1 });
    });
    await page.addInitScript(() => { window.acquireVsCodeApi = () => ({ postMessage: message => window.hostMessage(message),getState:()=>window.previewState,setState:state=>{window.previewState=state;} }); });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => !document.getElementById('text-diff').disabled,{},{timeout:15000}).catch(async error=>{console.error('UI errors:',errors,'status:',await page.locator('#status').innerText());throw error;});
    assert.ok(await page.locator('#viewport').isVisible());
    assert.ok(await page.locator('#structure-popover').isHidden());
    await page.locator('#comparison-info > summary').click();
    assert.match(await page.locator('#summary').innerText(), japanese?/ファイルのバイト列: 不一致/:/File bytes: Different/);
    assert.ok(Number(await page.locator('#count-3').innerText()) > 0);
    assert.equal(await page.locator('#settings tr').count(), 2);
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
    const diffToggle = page.locator('#parameter-diff-toggle');
    const diffTree = page.locator('#parameter-diff-tree');
    const allScopes = diffTree.getByRole('button',{name:japanese?/^すべての階層/:/^All scopes/});
    const diffSearch = page.locator('#parameter-diff-search');
    const diffOnly = page.locator('#parameter-diff-only');
    const diffRows = page.locator('#parameter-diff-rows');
    const rowFor = key => diffRows.locator('tr[data-key="'+key+'"]');
    const cells = key => rowFor(key).locator('td').evaluateAll(nodes =>
      nodes.map(node => (node.querySelector('.parameter-value')??node).textContent));
    assert.ok(await page.locator('#parameter-diff').isHidden());
    await diffToggle.click();
    assert.equal(await diffToggle.getAttribute('aria-pressed'),'true');
    assert.equal(await allScopes.getAttribute('aria-current'),'true');
    assert.equal(await page.locator('#parameter-diff-scope').count(),0);
    assert.ok(await page.locator('#structure-side').isHidden());
    assert.equal(await page.locator('#parameter-diff-b').innerText(),'B · right.gcode');
    assert.deepEqual((await cells('name')).slice(1,3),['one','two']);
    assert.deepEqual((await cells('optional')).slice(1),japanese?['（空欄）','項目なし']:['(Empty)','Absent']);
    assert.ok((await cells('nozzle_diameter')).includes('["0.4","0.6"]'));
    assert.equal((await cells('same')).length,0);
    await diffOnly.uncheck();
    assert.deepEqual((await cells('same')).slice(1),['same','same']);
    await diffSearch.fill('two name');
    assert.equal(await diffRows.locator('tr[data-key]').count(),1);
    await diffSearch.fill('missing_keyword');
    assert.equal(await page.locator('#parameter-diff-status').innerText(),japanese?'一致するパラメータがありません':'No matching parameters');
    await diffSearch.fill('');
    await diffOnly.check();
    await diffToggle.click();
    assert.equal(await page.locator('#structure-side').inputValue(),'1');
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
    await page.locator('#structure-toggle').click();
    await diffToggle.click();
    assert.deepEqual((await cells('name')).slice(1,3),['one','reloaded']);
    await diffToggle.click();
    await page.locator('#structure-close').click();
    await deliver({type:'fileStatus',statuses:[null,null]});
    await page.locator('#file-notice').waitFor({state:'hidden'});
    await deliver({...lastResult,paths:lastResult.paths.map((p,i)=>i===0?{...p,warnings:[...p.warnings,'Invalid arc omitted near motion 12.']}:p)});
    await page.waitForFunction(()=>!document.getElementById('warning').hidden);
    assert.match(await page.locator('#warning').innerText(),japanese?/A: .*円弧/:/A: Invalid arc omitted/,'real geometry warnings retain their side label and localization');
    assert.doesNotMatch(await page.locator('#warning').innerText(),/unsupported G command|firmware behavior|Special tool selection/);
    pair='archives';
    await page.locator('#reload').click();
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    await page.locator('#structure-toggle').click();
    await diffToggle.click();
    assert.deepEqual((await cells('plate_temperature')).slice(1),['61','71']);
    assert.deepEqual((await cells('repeated')).slice(1),['old','new']);
    await diffOnly.uncheck();
    assert.equal(await diffRows.locator('tr[data-key="repeated"]').count(),3);
    await diffOnly.check();
    assert.equal(await diffTree.getByRole('button',{name:japanese?/^Duplicate · Aのみ/:/^Duplicate · A only/}).count(),2);
    assert.equal(await diffTree.getByRole('button',{name:japanese?/^Duplicate · Bのみ/:/^Duplicate · B only/}).count(),2);
    const uncomparable = japanese?'比較不可':'Cannot compare';
    assert.deepEqual((await cells('sample_temperature')).slice(1),['210',uncomparable]);
    assert.deepEqual((await cells('sample_speed')).slice(1),['200',uncomparable]);
    const sliceRow = diffRows.locator('tr[data-key$="selected_temperature"]');
    assert.deepEqual((await sliceRow.locator('td').allTextContents()).slice(1),['211',uncomparable]);
    for (const key of ['sample_temperature','sample_speed']) {
      assert.equal(await diffRows.locator('tr[data-key="'+key+'"]').getAttribute('data-status'),'parameterUncomparable');
    }
    const warnings = await page.locator('#parameter-diff-unreadable li').allTextContents();
    assert.deepEqual(warnings,[
      'Metadata/project_settings.config','Metadata/slice_info.config','Metadata/machine_settings_2.config'
    ].map(file => (japanese?'読み取れない設定 · B · ':'Could not read B · ') + file));
    const swapped = diffRows.locator('tr[data-key$="swapped_test"]');
    assert.deepEqual(await swapped.locator('td:nth-child(2), td:nth-child(3)').allTextContents(),['0','1','1','0']);
    assert.deepEqual(await swapped.evaluateAll(rows=>rows.map(row=>row.dataset.status)),['valueChanged','valueChanged']);
    assert.match(await swapped.first().innerText(),/10/);
    assert.equal(await diffRows.locator('tr[data-key$="stable_test"]').count(),0);
    const modelScope=diffTree.getByRole('button',{name:/^Model A ↔ Model B/});
    const modelBranch=modelScope.locator('xpath=../..');
    const expandModel=modelBranch.locator(':scope > .structure-row > .structure-expand');
    const partScope=modelBranch.locator(':scope > ul').getByRole('button',{name:/^Part/});
    await expandModel.press('Space');
    assert.equal(await expandModel.getAttribute('aria-expanded'),'false');
    assert.ok(await modelBranch.locator(':scope > ul').isHidden());
    await expandModel.press('Enter');
    assert.equal(await expandModel.getAttribute('aria-expanded'),'true');
    assert.equal(await partScope.locator('[data-count-kind="value"]').innerText(),'1');
    await partScope.press('Enter');
    assert.equal(await partScope.getAttribute('aria-current'),'true');
    assert.deepEqual((await cells('wall_loops')).slice(1),['2','12']);
    await diffSearch.fill('12 wall');
    assert.equal(await diffRows.locator('tr[data-key]').count(),1);
    await diffSearch.fill('');
    const presetGroup=diffTree.getByRole('button',{name:japanese?/^同梱プリセット ·/:/^Embedded presets ·/});
    await presetGroup.click();
    assert.equal(await presetGroup.locator('[data-count-kind="value"]').innerText(),'1');
    assert.equal((await cells('sample_speed')).includes(uncomparable),true);
    const presetScope=diffTree.getByRole('button',{name:/^Process/});
    await expandModel.click();
    await presetScope.click();
    assert.deepEqual((await cells('wall_loops')).slice(1),['2','3']);
    await diffToggle.click();
    await page.locator('#structure-side').selectOption('0');
    await diffToggle.click();
    assert.equal(await presetScope.getAttribute('aria-current'),'true');
    await page.locator('#reload').click();
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    await page.locator('#structure-toggle').click();
    assert.equal(await presetScope.getAttribute('aria-current'),'true');
    assert.equal(await expandModel.getAttribute('aria-expanded'),'false');
    assert.deepEqual((await cells('wall_loops')).slice(1),['2','3']);
    await page.locator('#structure-close').click();
    await page.locator('#plate-a').selectOption('1');
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    await page.locator('#structure-toggle').click();
    await allScopes.click();
    assert.deepEqual((await cells('plate_temperature')).slice(1),['62','71']);
    assert.deepEqual((await cells('name')).slice(1,3),['plate-two','one']);
    await page.locator('#structure-close').click();
    await page.locator('#plate-a').selectOption('2');
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    await page.locator('#plate-b').selectOption('2');
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    await page.locator('#structure-toggle').click();
    assert.deepEqual((await cells('plate_temperature')).slice(1),['63','73']);
    await page.locator('#structure-close').click();

    pair='raw';
    await page.locator('#reload').click();
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    await page.locator('#structure-toggle').click();
    assert.equal(await page.locator('#parameter-diff-status').innerText(),japanese?'この階層にパラメータがありません':'No parameters in this scope');
    assert.ok(await page.locator('#parameter-diff-unreadable').isHidden());
    await page.locator('#structure-close').click();
    pair='raw-with-settings';
    await page.locator('#reload').click();
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    await page.locator('#structure-toggle').click();
    assert.deepEqual((await cells('temperature')).slice(1),['200','205']);
    await page.locator('#structure-close').click();

    const shownCount=()=>messages.filter(message=>message.type==='displayed').length;
    const reason=japanese?/両方のファイルにG-code/:/G-code in both files/;
    async function openStructureManually(fresh=false) {
      await page.locator('body[data-structure-only] #status').filter({hasText:reason}).waitFor();
      assert.match(await page.locator('#status').innerText(),japanese?/パラメータ差分/:/Parameter differences/);
      assert.ok(await page.locator('#structure-popover').isHidden());
      assert.equal(await page.locator('#structure-toggle').getAttribute('aria-expanded'),'false');
      assert.ok(await page.locator('#text-diff').isDisabled());
      assert.ok(await page.locator('#viewport').isHidden());
      await page.locator('#structure-toggle').click();
      if (fresh) assert.ok(await page.locator('#parameter-diff').isHidden());
      if (await page.locator('#parameter-diff').isHidden()) await diffToggle.click();
      await diffTree.waitFor();
      assert.match(await page.locator('#structure-only-note').innerText(),reason);
    }
    async function reloadForStructure(next) {
      pair=next;
      const shown=shownCount();
      const comparisons=messages.filter(message=>message.type==='compare').length;
      const updated=once(displayEvents,'displayed',{signal:AbortSignal.timeout(15000)});
      await page.locator('#reload').click();
      await updated;
      await openStructureManually();
      assert.equal(shownCount(),shown+1);
      assert.equal(messages.filter(message=>message.type==='compare').length,comparisons);
    }
    await reloadForStructure('models');
    assert.deepEqual((await cells('layer_height')).slice(1),['0.20','0.25']);
    const modelPlateA=page.locator('#structure-plate-a'), modelPlateB=page.locator('#structure-plate-b');
    assert.equal(await modelPlateA.locator('option').count(),3);
    assert.equal(await modelPlateB.locator('option').count(),3);
    assert.equal(await modelPlateA.locator('option').first().innerText(),japanese?'プレート 3':'Plate 3');
    await modelPlateA.selectOption('1');
    await modelPlateB.selectOption('1');
    assert.deepEqual((await cells('plate_temperature')).slice(1),['61','71']);
    assert.ok(await diffTree.getByRole('button',{name:/^Model A ↔ Model B/}).isVisible());
    await modelScope.click();
    assert.deepEqual((await cells('wall_loops')).slice(1),['2','2.0']);
    assert.deepEqual(await rowFor('wall_loops').locator('.parameter-origin').allTextContents(),
      japanese?['個別指定','プロジェクトから継承']:['Local override','Inherited from project']);
    assert.equal(await rowFor('wall_loops').getAttribute('data-status'),'sourceOnly');
    assert.equal(await rowFor('outer_wall_speed').getAttribute('data-status'),'sourceOnly');
    assert.deepEqual((await cells('sparse_infill_density')).slice(1),['20%','25%']);
    assert.equal(await rowFor('sparse_infill_density').getAttribute('data-status'),'valueChanged');
    assert.equal(await rowFor('review_local_note').getAttribute('data-status'),'onlyA');
    assert.equal(await rowFor('review_other_note').getAttribute('data-status'),'onlyB');
    assert.equal(await rowFor('line_width').getAttribute('data-status'),'parameterUncomparable');
    assert.deepEqual((await cells('line_width')).slice(1),['0.42',uncomparable]);
    const displayedStatuses=await diffRows.locator('tr[data-status]').evaluateAll(rows=>rows.map(row=>row.dataset.status));
    const countKinds = {
      value: displayedStatuses.filter(status=>['valueChanged','onlyA','onlyB'].includes(status)).length,
      source: displayedStatuses.filter(status=>status==='sourceOnly').length
    };
    const badgeColors={};
    const background = locator => locator.evaluate(node=>getComputedStyle(node).backgroundColor);
    for (const [kind,count] of Object.entries(countKinds)) {
      const badge=modelScope.locator('[data-count-kind="'+kind+'"]');
      assert.equal(await badge.innerText(),String(count));
      badgeColors[kind]=await background(badge);
    }
    assert.equal(badgeColors.source,'rgb(43, 125, 155)');
    const sourceBadge=modelScope.locator('[data-count-kind="source"]');
    const sourceLabel=rowFor('wall_loops').locator('.parameter-row-status');
    for (const badge of [sourceBadge,sourceLabel]) {
      assert.equal(await badge.evaluate(node=>getComputedStyle(node).color),'rgb(255, 255, 255)');
    }
    assert.notEqual(badgeColors.value,badgeColors.source);
    assert.equal(await diffTree.locator('.parameter-count-legend small').count(),2);
    assert.equal(await diffTree.locator('[data-count-kind="missing"]').count(),0);
    for (const key of ['wall_loops','sparse_infill_density','review_local_note','review_other_note']) {
      const kind=key==='wall_loops'?'source':'value';
      const row=rowFor(key);
      const badge=row.locator('.parameter-row-status');
      if (key==='sparse_infill_density') assert.equal(await badge.count(),0);
      else assert.equal(await background(badge),badgeColors[kind]);
      assert.equal(await row.locator('td').first().evaluate(cell=>getComputedStyle(cell).borderLeftColor),badgeColors[kind]);
    }
    assert.equal(await rowFor('line_width').locator('.parameter-count-badge').count(),0);
    if (await expandModel.getAttribute('aria-expanded')==='false') await expandModel.click();
    await partScope.click();
    assert.deepEqual((await cells('part_layer_height')).slice(1),['0.20','0.25']);
    assert.equal(await rowFor('part_layer_height').getAttribute('data-status'),'valueChanged');
    assert.deepEqual(await rowFor('outer_wall_speed').locator('.parameter-origin').allTextContents(),
      japanese?['オブジェクトから継承','プロジェクトから継承']:['Inherited from object','Inherited from project']);
    await page.screenshot({path:path.join(__dirname,'..','test-results','compare-inheritance-'+locale+'.png')});
    await allScopes.click();
    const desktopTree=await diffTree.boundingBox();
    const desktopDetail=await page.locator('#parameter-diff-detail').boundingBox();
    assert.ok(desktopDetail.x>=desktopTree.x+desktopTree.width,'the tree sits to the left of the table');
    const filament=diffTree.getByRole('button',{name:/^1 · Generic PLA ↔ 1 · Generic PETG/});
    await filament.click();
    assert.deepEqual((await cells('filament_type')).slice(1),['PLA','PETG']);
    assert.deepEqual((await cells('nozzle_temperature')).slice(1),['210','245']);
    assert.equal((await cells('plate_temperature')).length,0);
    await page.screenshot({ path: path.join(__dirname, '..', 'test-results', 'compare-ui-'+locale+'.png') });
    await page.setViewportSize({width:500,height:650});
    const treeBox=await diffTree.boundingBox();
    const detailBox=await page.locator('#parameter-diff-detail').boundingBox();
    assert.ok(detailBox.y>=treeBox.y+treeBox.height,'the narrow view stacks the table under the tree');
    assert.ok(detailBox.x+detailBox.width<=500,'the comparison fits within the narrow view');
    await allScopes.click();
    assert.deepEqual((await cells('plate_temperature')).slice(1),['61','71']);
    await page.setViewportSize({width:1200,height:850});
    modelRevision++;
    await reloadForStructure('models');
    assert.equal(await modelPlateA.inputValue(),'1');
    assert.equal(await modelPlateB.inputValue(),'1');
    const projectScope=diffTree.getByRole('button',{name:japanese?/^プロジェクト ·/:/^Project ·/});
    await projectScope.click();
    assert.deepEqual((await cells('layer_height')).slice(1),['0.22','0.25']);
    await allScopes.click();

    await reloadForStructure('model-sliced');
    assert.deepEqual((await cells('plate_temperature')).slice(1),['61','71']);
    assert.equal((await cells('name')).includes('one'),false);
    await reloadForStructure('raw-model');
    assert.deepEqual((await cells('layer_height')).slice(1),[japanese?'項目なし':'Absent','0.25']);
    assert.ok(await modelPlateA.isHidden());
    assert.ok(await modelPlateB.isEnabled());
    await reloadForStructure('slice-metadata');
    assert.deepEqual((await cells('plate_temperature')).slice(1),['61','71']);
    await reloadForStructure('empty-models');
    assert.equal(await page.locator('#parameter-diff-status').innerText(),japanese?'この階層にパラメータがありません':'No parameters in this scope');
    assert.ok(await page.locator('#structure-plate-controls').isHidden());

    pair='archives';
    await page.locator('#reload').click();
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    assert.ok(await page.locator('#viewport').isVisible());
    await page.locator('#structure-toggle').click();
    assert.ok(await page.locator('#parameter-diff').isHidden());
    await page.locator('#structure-close').click();
    pair='models';
    await page.reload();
    await openStructureManually(true);
    assert.deepEqual((await cells('layer_height')).slice(1),['0.22','0.25']);
    await page.locator('#structure-close').click();

    pair='sliced-with-slice-info';
    await page.locator('#reload').click();
    await page.waitForFunction(()=>!document.getElementById('text-diff').disabled);
    await page.locator('#structure-toggle').click();
    await diffToggle.click();
    await allScopes.click();
    assert.deepEqual((await cells('plate_temperature')).slice(1),['61','71']);
    assert.deepEqual((await cells('changed_object_value')).slice(1),['A','B']);
    assert.equal(await rowFor('changed_object_value').getAttribute('data-status'),'valueChanged');
    assert.equal(await rowFor('stable_object_value').count(),0);
    await page.locator('#structure-close').click();

    await reloadForStructure('large-project');
    assert.deepEqual((await cells('wall_loops')).slice(1),['2','3']);
    assert.deepEqual((await cells('after_limit')).slice(1),['A',uncomparable]);
    assert.equal(await rowFor('after_limit').getAttribute('data-status'),'parameterUncomparable');
    assert.deepEqual(await page.locator('#parameter-diff-unreadable li').allTextContents(),[
      japanese?'一部の項目のみ比較 · B · Metadata/project_settings.config · 項目数の上限を超えました':
        'Partial comparison for B · Metadata/project_settings.config · Parameter limit exceeded'
    ]);
    await page.locator('#structure-close').click();
    await reloadForStructure('anonymous-models');
    assert.equal(await rowFor('stable_object_value').count(),0);
    await diffOnly.uncheck();
    assert.deepEqual((await cells('stable_object_value')).slice(1),['same','same']);
    await diffOnly.check();
    await page.locator('#structure-close').click();
    await reloadForStructure('same-model-settings');
    assert.equal(await diffRows.locator('tr[data-key]').count(),0);
    assert.equal(await diffTree.getByRole('button',{name:/^Cube ·/}).count(),2);
    assert.equal(await diffTree.getByRole('button',{name:/^Body ·/}).count(),4);
    await diffOnly.uncheck();
    const valuesFor=key=>rowFor(key).locator('td:nth-child(2) .parameter-value, td:nth-child(3) .parameter-value').allTextContents();
    assert.deepEqual(await valuesFor('extruder'),['1','1','1','1','1','1','2','2','2','2','2','2']);
    assert.deepEqual(await valuesFor('wall_loops'),['4','4','5','5','10','10','11','11']);
    await diffOnly.check();
    await page.locator('#structure-close').click();
    await reloadForStructure('edited-model-settings');
    assert.equal(await diffRows.locator('tr[data-status="onlyA"], tr[data-status="onlyB"]').count(),0);
    assert.ok(await diffTree.getByRole('button',{name:/^Cube ↔ Renamed Cube ·/}).isVisible());
    assert.ok(await diffTree.getByRole('button',{name:/^Body ↔ Renamed Body ·/}).isVisible());
    assert.deepEqual(await valuesFor('name'),['Cube','Renamed Cube','Body','Renamed Body']);
    assert.deepEqual(await valuesFor('subtype'),['modifier_part','negative_part']);
    assert.equal(await rowFor('subtype').getAttribute('data-status'),'valueChanged');
    assert.deepEqual(await valuesFor('extruder'),['1','2','1','2','1','2']);
    const partSpeed = rowFor('outer_wall_speed').filter({hasText:'80, 220'});
    assert.deepEqual(await partSpeed.locator('.parameter-value').allTextContents(),['80, 200','80, 220']);
    assert.equal(await partSpeed.getAttribute('data-status'),'valueChanged');
    assert.deepEqual(await partSpeed.locator('td:nth-child(2) .parameter-origin').allTextContents(),
      japanese?['個別指定','プロジェクトから継承']:['Local override','Inherited from project']);
    const speedOrigin = rowFor('outer_wall_speed').and(diffRows.locator('tr[data-status="sourceOnly"]'));
    assert.deepEqual(await speedOrigin.locator('.parameter-value').allTextContents(),['100, 80','100, 80']);
    assert.deepEqual(await speedOrigin.locator('td:nth-child(3) .parameter-origin').allTextContents(),
      japanese?['オブジェクトから継承','個別指定']:['Inherited from object','Local override']);
    await page.locator('#structure-close').click();
    await reloadForStructure('deleted-model-object');
    assert.equal(await diffRows.locator('tr[data-status="onlyB"]').count(),0);
    assert.equal(await diffTree.getByRole('button',{name:japanese?/^Cube · Aのみ/:/^Cube · A only/}).count(),1);
    assert.equal(await diffTree.getByRole('button',{name:japanese?/^Body · Aのみ/:/^Body · A only/}).count(),2);
    assert.ok(await diffTree.getByRole('button',{name:/^Cube ↔ Renamed Cube ·/}).isVisible());
    const changedExtruder = rowFor('extruder').and(diffRows.locator('tr[data-status="valueChanged"]'));
    assert.deepEqual(await changedExtruder.locator('.parameter-value').allTextContents(),['1','2','1','2','1','2']);
    await page.locator('#structure-close').click();
    if(!japanese) assert.doesNotMatch(await page.locator('body').innerText(),/[\u3040-\u30ff\u3400-\u9fff]/,'English comparison UI has no Japanese labels or diagnostics');
    assert.deepEqual(errors, []);
    console.log('PASS comparison UI ('+locale+'): paths, manual structure comparison, scope tree, parameter differences, plate selection, reload and source click.');
  } finally {
    await browser?.close();
    await worker.terminate();
    await new Promise(resolve => server.close(resolve));
  }
}
(async()=>{for(const locale of ['ja','en']) await main(locale);})().catch(error => { console.error(error); process.exitCode = 1; });
