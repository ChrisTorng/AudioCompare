const assert=require('node:assert/strict');const path=require('node:path');const files=require('node:fs');const manifest=JSON.parse(files.readFileSync(path.join(__dirname,'..','demo','manifest.json'),'utf8'));const count=manifest.tracks.length,duration=manifest.markers.at(-1).end;
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge',args:['--mute-audio']});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:820}});
  const failures=[];page.on('pageerror',e=>failures.push(e.message));
  await page.goto(process.env.AUDIOCOMPARE_URL||'http://127.0.0.1:8767/');
  await page.waitForFunction(n=>document.querySelectorAll('.track').length===n&&document.querySelector('#status').textContent.includes('Demo ready'),count,{timeout:120000});
  assert.equal(await page.locator('.track').count(),count);
  assert.equal(await page.locator('#loop-enabled').isChecked(),true);
  assert.equal(Number(await page.locator('#loop-to').inputValue()),duration);
  assert.equal(await page.locator('#spec-grid .spec-card').count(),1);
  await page.waitForFunction(()=>document.querySelector('#spec-status').textContent.includes('Magma'));
  assert(await page.locator('#spec-grid canvas').evaluate(c=>new Set(c.getContext('2d').getImageData(0,0,c.width,c.height).data).size>30));
  await page.click('#play');await page.waitForTimeout(450);
  const before=Number(await page.locator('#seek').inputValue());
  await page.locator('.track').nth(2).locator('.listen').click();await page.waitForTimeout(300);
  assert(Number(await page.locator('#seek').inputValue())>before);
  assert((await page.locator('#now').textContent()).includes('FFT'));
  await page.locator('.track').nth(4).locator('.left').click();
  assert((await page.locator('#now').textContent()).includes('R: FFT'));
  await page.locator('.track').nth(5).locator('.right').click();
  assert((await page.locator('#now').textContent()).includes('L: Wiener'));
  assert((await page.locator('#now').textContent()).includes('R: Demucs'));
  await page.click('#swap');
  assert((await page.locator('#now').textContent()).includes('L: Demucs'));
  assert(Number(await page.locator('#seek').inputValue())>before);
  await page.waitForFunction(()=>document.querySelector('#spec-status').textContent.includes('Magma'));
  assert.equal(await page.locator('#spec-grid .spec-card').count(),3);
  assert(await page.locator('[data-kind=difference] canvas').evaluate(c=>new Set(c.getContext('2d').getImageData(0,0,c.width,c.height).data).size>30));
  await page.click('#play');await page.locator('#markers button').nth(1).click();
  assert.equal(Number(await page.locator('#seek').inputValue()),10);
  assert.equal(Number(await page.locator('#loop-to').inputValue()),20);
  assert((await page.locator('#markers button').nth(1).textContent()).includes('Strongest'));
  assert((await page.locator('#detail-range').textContent()).includes('0:10.00'));
  assert((await page.locator('#detail-range').textContent()).includes('0:20.00'));
  assert.equal(await page.locator('#loop-dividers i').count(),manifest.markers.length-1);
  assert(await page.locator('#loop-wave').evaluate(c=>new Set(c.getContext('2d').getImageData(0,0,c.width,c.height).data).size>12));
  await page.locator('.track').nth(2).locator('.exclude').click();
  assert.equal(await page.locator('.track:visible').count(),count-1);
  await page.click('#show-hidden');assert.equal(await page.locator('.track:visible').count(),count);
  await page.locator('.track').nth(2).locator('.exclude').click();assert.equal(await page.locator('.track:visible').count(),count);
  await page.locator('.track').nth(3).locator('.winner').click();assert((await page.locator('#winner-label').textContent()).includes('Wavelet'));
  await page.locator('.track').nth(3).locator('.listen').click();await page.check('#difference');
  await page.waitForFunction(()=>document.querySelector('#spec-grid .spec-card[data-kind=difference]'));
  await page.selectOption('#difference-part','added');await page.waitForFunction(()=>document.querySelector('#difference-state').textContent.includes('Approx. added'),{},{timeout:60000});
  await page.selectOption('#difference-part','reduced');await page.waitForFunction(()=>document.querySelector('#difference-state').textContent.includes('Approx. removed'));
  await page.uncheck('#difference');
  assert.equal(await page.locator('#difference-part').isDisabled(),true);
  // Set a short, custom range and verify repeated wrap without transport stopping.
  await page.click('#loop-full');await page.locator('#loop-from').fill('2');await page.locator('#loop-from').press('Enter');await page.locator('#loop-to').fill('2.30');await page.locator('#loop-to').press('Enter');await page.locator('#loop-to').blur();
  assert.equal(Number(await page.locator('#loop-from').inputValue()),2);assert.equal(Number(await page.locator('#loop-to').inputValue()),2.3);
  await page.click('#play');await page.waitForTimeout(750);let loopPos=Number(await page.locator('#seek').inputValue());assert(loopPos>=2&&loopPos<=2.3,'loop position '+loopPos);assert((await page.locator('#play').textContent()).includes('Pause'));
  await page.click('#play');await page.click('#loop-full');
  const strip=await page.locator('#loop-strip').boundingBox();await page.mouse.move(strip.x+strip.width*5/duration,strip.y+strip.height/2);await page.mouse.down();await page.mouse.move(strip.x+strip.width*12/duration,strip.y+strip.height/2,{steps:12});await page.mouse.up();assert(Math.abs(Number(await page.locator('#loop-from').inputValue())-5)<.12);assert(Math.abs(Number(await page.locator('#loop-to').inputValue())-12)<.12);await page.click('#loop-full');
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
  const diff=await page.evaluate(async()=>{
   const {CompareEngine}=await import('./engine.js');const c=new OfflineAudioContext(2,48000,48000),e=new CompareEngine(c),a=c.createBuffer(2,48000,48000),b=c.createBuffer(2,48000,48000);
   a.getChannelData(0).fill(.1);a.getChannelData(1).fill(.3);b.getChannelData(0).fill(.5);b.getChannelData(1).fill(.7);
   e.add('a',a);e.add('b',b);e.master.gain.value=1;e.select('stereo','b');e.setDifference('a');e.start();
   const out=await c.startRendering();return [out.getChannelData(0)[10000],out.getChannelData(1)[10000]];
  });assert(diff.every(v=>Math.abs(v-.4)<1e-5),JSON.stringify(diff));
  const monitor=await page.evaluate(async()=>{
    const {CompareEngine}=await import('./engine.js');const c=new OfflineAudioContext(2,48000,48000),e=new CompareEngine(c),a=c.createBuffer(2,48000,48000),m=c.createBuffer(2,48000,48000);
    a.getChannelData(0).fill(.2);a.getChannelData(1).fill(.7);m.getChannelData(0).fill(.12);m.getChannelData(1).fill(-.14);
    e.add('a',a);e.master.gain.value=1;e.setMonitor(m,0);e.start();const out=await c.startRendering();return [out.getChannelData(0)[10000],out.getChannelData(1)[10000]];
  });assert(Math.abs(monitor[0]-.12)<1e-5&&Math.abs(monitor[1]+.14)<1e-5,JSON.stringify(monitor));
  for(let i=0;i<want.length;i++)for(let ch=0;ch<2;ch++)assert(Math.abs(values[i][ch]-want[i][ch])<.0001,JSON.stringify(values));
  const loopValues=await page.evaluate(async()=>{
    const {CompareEngine}=await import('./engine.js');const c=new OfflineAudioContext(2,48000,48000),e=new CompareEngine(c);
    const a=c.createBuffer(1,48000,48000),b=c.createBuffer(1,14400,48000);
    for(let i=0;i<a.length;i++)a.getChannelData(0)[i]=i/48000;
    b.getChannelData(0).fill(.4);
    e.add('a',a);e.add('b',b);e.master.gain.value=1;e.setMode('split');e.select('right','b');e.setLoop(true,.2,.5,true);e.start();
    const out=await c.startRendering();e.pause();
    return [.10,.20,.36,.41,.64,.71].map(t=>[out.getChannelData(0)[Math.floor(t*48000)],out.getChannelData(1)[Math.floor(t*48000)]]);
  });
  const loopWant=[[.26,.4],[.36,0],[.22,.4],[.27,.4],[.20,.4],[.27,.4]];
  for(let i=0;i<loopWant.length;i++)for(let ch=0;ch<2;ch++)assert(Math.abs(loopValues[i][ch]-loopWant[i][ch])<.002,JSON.stringify(loopValues));
  if(process.env.VIDEO_TEST_PATH){
    await page.locator('#files').setInputFiles(process.env.VIDEO_TEST_PATH);
    await page.waitForFunction(n=>document.querySelectorAll('.track').length===n,count+1,{timeout:90000});
    assert.equal(await page.locator('.track').count(),count+1);
  }
  await page.locator('#folder').setInputFiles(path.join(__dirname,'..','demo'));
  await page.waitForFunction(n=>document.querySelectorAll('.track').length===n&&document.querySelector('#status').textContent.includes('Folder ready:'),count,{timeout:120000});
  assert.equal(await page.locator('.track').count(),count);assert.equal(await page.locator('#markers button').count(),manifest.markers.length);
  assert.equal(await page.locator('.track').first().locator('b').textContent(),'Original');
  assert.equal(await page.locator('#reference option:checked').textContent(),'Original');
  const last=manifest.markers.at(-1);await page.locator('#markers button').last().click();assert.equal(Number(await page.locator('#loop-from').inputValue()),last.time);assert.equal(Number(await page.locator('#loop-to').inputValue()),last.end);await page.click('#play');await page.waitForTimeout(200);assert(Number(await page.locator('#seek').inputValue())>=last.time);await page.click('#play');
  if(process.env.SCREENSHOT_PATH){await page.setViewportSize({width:1200,height:1020});await page.locator('#markers button').last().click();await page.locator('.track').nth(15).locator('.right').click();await page.waitForFunction(()=>document.querySelector('#spec-status').textContent.includes('Magma'));await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:process.env.SCREENSHOT_PATH,fullPage:false});}
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.click('#clear');assert.equal(await page.locator('.track').count(),0);assert.equal(await page.locator('#demo').isEnabled(),true);assert.deepEqual(failures,[]);
  console.log('PASS: real demo decodes, folder import, exclusions and winner, cropped range, exact and STFT residual, live switching, split and swap, seek, offline sample-accurate stereo routing, loop boundaries including partial track silence, custom range, reference waveform, spectrum diff, optional video import, mobile fit',JSON.stringify({values,loopValues}));
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
