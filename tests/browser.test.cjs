const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge',args:['--mute-audio']});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:820}});
  const failures=[];page.on('pageerror',e=>failures.push(e.message));
  await page.goto(process.env.AUDIOCOMPARE_URL||'http://127.0.0.1:8767/');
  await page.waitForFunction(()=>document.querySelectorAll('.track').length===9&&document.querySelector('#status').textContent.includes('Demo ready'),{},{timeout:60000});
  assert.equal(await page.locator('.track').count(),9);
  await page.click('#play');await page.waitForTimeout(450);
  const before=Number(await page.locator('#seek').inputValue());
  await page.locator('.track').nth(2).locator('.listen').click();await page.waitForTimeout(300);
  assert(Number(await page.locator('#seek').inputValue())>before);
  assert((await page.locator('#now').textContent()).includes('FFT'));
  await page.locator('.track').nth(4).locator('.left').click();await page.locator('.track').nth(5).locator('.right').click();
  assert((await page.locator('#now').textContent()).includes('L: Wiener'));
  assert((await page.locator('#now').textContent()).includes('R: Demucs'));
  await page.click('#swap');
  assert((await page.locator('#now').textContent()).includes('L: Demucs'));
  assert(Number(await page.locator('#seek').inputValue())>before);
  await page.click('#play');await page.locator('#markers button').nth(1).click();
  assert.equal(Number(await page.locator('#seek').inputValue()),10);
  // Test actual sample mixing in the browser's offline audio renderer.
  const values=await page.evaluate(async()=>{
    const {CompareEngine}=await import('./engine.js');
    const c=new OfflineAudioContext(2,48000*2,48000);const e=new CompareEngine(c);
    const a=c.createBuffer(2,48000*2,48000),b=c.createBuffer(2,48000*2,48000);
    a.getChannelData(0).fill(.1);a.getChannelData(1).fill(.3);b.getChannelData(0).fill(.5);b.getChannelData(1).fill(.7);
    e.add('a',a);e.add('b',b);e.master.gain.value=1;e.start(0);
    // Switch to B in the middle without changing shared playback timeline.
    const switchB=c.suspend(.40).then(()=>{e.select('stereo','b');return c.resume()});
    const split=c.suspend(.80).then(()=>{e.setMode('split');e.select('left','a');e.select('right','b');return c.resume()});
    const swapped=c.suspend(1.20).then(()=>{e.swap();return c.resume()});
    const out=await c.startRendering();await Promise.all([switchB,split,swapped]);
    return [.20,.60,1.0,1.40].map(t=>[out.getChannelData(0)[Math.floor(t*48000)],out.getChannelData(1)[Math.floor(t*48000)]]);
  });
  const want=[[.1,.3],[.5,.7],[.2,.6],[.6,.2]];
  for(let i=0;i<want.length;i++)for(let ch=0;ch<2;ch++)assert(Math.abs(values[i][ch]-want[i][ch])<.0001,JSON.stringify(values));
  if(process.env.VIDEO_TEST_PATH){
    await page.locator('#files').setInputFiles(process.env.VIDEO_TEST_PATH);
    await page.waitForFunction(()=>document.querySelectorAll('.track').length===10,{},{timeout:90000});
    assert.equal(await page.locator('.track').count(),10);
  }
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.click('#clear');assert.equal(await page.locator('.track').count(),0);assert.equal(await page.locator('#demo').isEnabled(),true);assert.deepEqual(failures,[]);
  console.log('PASS: nine real demo decodes, live switching, split and swap, seek, offline sample-accurate stereo routing, optional video import, mobile fit',JSON.stringify(values));
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
