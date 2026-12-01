const {chromium}=require('playwright');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {getHtml}=require('../src/html');
const {parseGcode}=require('../src/gcode');
const {sliced}=require('./fixtures');

async function main() {
  const output=path.resolve('test-results/details');
  fs.mkdirSync(output,{recursive:true});
  const server=http.createServer((req,res)=>{
    if(req.url==='/'||req.url==='/en') {
      res.setHeader('Content-Type','text/html');
      res.end(getHtml({scriptUri:'/webview.js',styleUri:'/webview.css',cspSource:"'self'",nonce:'details',language:req.url==='/en'?'en':'ja'}));
    } else if(['/webview.js','/webview.css'].includes(req.url)) {
      res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/css');
      res.end(fs.readFileSync(path.join('dist',req.url.slice(1))));
    } else { res.statusCode=404; res.end(); }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launchPersistentContext(path.join(output,'profile'),{headless:true,viewport:{width:1200,height:850},args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    const page=await browser.newPage(), errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{ window.acquireVsCodeApi=()=>({postMessage(){},getState(){},setState(){}}); });
    const send=data=>page.evaluate(data=>window.dispatchEvent(new MessageEvent('message',{data})),data);
    const load=async()=>{
      const data=parseGcode(sliced);
      for(const [key,value] of Object.entries(data)) if(ArrayBuffer.isView(value)) data[key]=Buffer.from(value.buffer).toString('base64');
      await send({type:'toolpath',index:0,data});
    };
    const geometry=()=>page.evaluate(()=>{
      const rect=id=>{const r=document.querySelector(id).getBoundingClientRect();return {y:r.y,height:r.height};};
      return {footer:rect('footer'),viewport:rect('#viewport'),play:rect('#play')};
    });
    for(const language of ['ja','en']) {
      await page.goto(`http://127.0.0.1:${server.address().port}/${language==='en'?'en':''}`);
      await page.waitForSelector('canvas');
      for(const width of [1200,600,420]) {
        await page.setViewportSize({width,height:850});
        const initial=await geometry();
        await load();
        const before=await geometry();
        assert.deepEqual(before.footer,initial.footer,'loading longer details keeps footer height');
        assert.deepEqual(before.play,initial.play,'loading longer details keeps playback position');
        if(width<=600) assert.ok(await page.locator('#details').evaluate(el=>el.scrollWidth>el.clientWidth),'long text is clipped');
        const toggle=page.locator('#details-toggle');
        await toggle.focus(); await page.keyboard.press('Enter');
        assert.equal(await toggle.getAttribute('aria-expanded'),'true');
        assert.equal(await page.locator('#details-popover').isVisible(),true);
        assert.equal(await page.locator('#details-content').textContent(),await page.locator('#details').textContent());
        assert.deepEqual(await geometry(),before,'opening popover does not move layout');
        await page.keyboard.press('Tab');
        assert.equal(await page.locator('#details-close').evaluate(el=>el===document.activeElement),true);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#details-popover').isVisible(),false);
        assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
        await toggle.click();
        await page.locator('#step').evaluate(el=>{el.value='1';el.dispatchEvent(new Event('input'));});
        assert.equal(await page.locator('#details-content').textContent(),await page.locator('#details').textContent(),'open details follow path selection');
        await page.screenshot({path:path.join(output,`${language}-${width}.png`)});
        await page.locator('#details-close').click();
        assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
        await toggle.click(); await page.locator('#details-content').focus();
        await page.locator('#top').click();
        assert.equal(await page.locator('#details-popover').isVisible(),false,'outside click closes details');
        await toggle.click(); await page.locator('#play').evaluate(el=>el.click());
        await page.waitForFunction(()=>document.querySelector('#play').textContent==='▶');
        assert.equal(await page.locator('#details-popover').isVisible(),true);
        assert.equal(await page.locator('#details-content').textContent(),await page.locator('#details').textContent(),'open details follow playback');
        assert.deepEqual(await geometry(),before,'playback keeps layout stable');
        await page.keyboard.press('Escape');
        await page.locator('#details').evaluate(el=>el.textContent='X'.repeat(10000));
        await toggle.click();
        assert.ok(await page.locator('#details-content').evaluate(el=>el.scrollHeight>el.clientHeight),'very long details scroll vertically');
        assert.ok(await page.locator('#details-popover').evaluate(el=>{const r=el.getBoundingClientRect();return r.x>=0&&r.right<=innerWidth&&r.y>=0;}),'popover stays inside viewport');
        assert.deepEqual(await geometry(),before);
        await page.keyboard.press('Escape');
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Details UI passed: Japanese/English, 1200/600/420px, stable layout, playback, scrolling and keyboard controls.');
  } finally { if(browser) await browser.close(); await new Promise(resolve=>server.close(resolve)); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
