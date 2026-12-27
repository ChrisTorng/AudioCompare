const assert=require('node:assert/strict'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=process.env.AUDIOCOMPARE_STREAM_URL||'http://127.0.0.1:8769/';
(async()=>{const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
try{
 const page=await browser.newPage({viewport:{width:1200,height:820}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url+'?collection=1');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('full recordings'),null,{timeout:60000});
 assert.equal(await page.locator('.track').count(),2);assert.equal(Number(await page.locator('#loop-to').inputValue()),25);
 await page.waitForFunction(()=>document.querySelector('#spec-status').textContent.includes('Magma'));
 assert.equal(await page.locator('#markers button').count(),3);
 const data=await page.evaluate(async()=>{
  const {StreamCompareEngine}=await import('./stream-engine.js'),{remoteTrack,collectionManifest}=await import('./collection.js');
  const meta=await collectionManifest();const r=remoteTrack(0);const raw=await r.read(12345,123);
  const denied=await fetch('/api/collection/chunk?track=0&start=0&frames=5');
  const bad=await fetch('/api/collection/chunk?track=-1&start=0&frames=5',{headers:{'X-AudioCompare':'1'}});
  return {len:raw.length,l:raw[0],r:raw[1],denied:denied.status,bad:bad.status,frames:meta.tracks[0].frames};
 });assert.equal(data.len,246);assert.equal(data.l,1000/32768);assert.equal(data.r,3000/32768);assert.equal(data.denied,403);assert.equal(data.bad,400);assert.equal(data.frames,1200000);
 await page.locator('#markers button').nth(1).click();assert.equal(Number(await page.locator('#loop-from').inputValue()),12);assert.equal(Number(await page.locator('#loop-to').inputValue()),14);
 await page.click('#play');await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('Pause'),null,{timeout:30000});await page.waitForTimeout(300);
 await page.locator('.track').nth(1).locator('.right').click();await page.selectOption('#channel-focus','right');
 assert((await page.locator('#now').textContent()).includes('R: Variant'));assert(Number(await page.locator('#seek').inputValue())>=12);
 await page.click('#play');await page.selectOption('#channel-focus','stereo');
 const rendered=await page.evaluate(async()=>{
  const {StreamCompareEngine}=await import('./stream-engine.js'),{remoteTrack,collectionManifest}=await import('./collection.js');
  const m=await collectionManifest(),c=new OfflineAudioContext(2,48000*2,48000),e=new StreamCompareEngine(c);
  e.addRemote('a',m.tracks[0],remoteTrack(0));e.addRemote('b',m.tracks[1],remoteTrack(1));e.master.gain.value=1;
  e.setLoop(true,12,13,true);await e.start(12);
  const f1=c.suspend(.4).then(()=>{e.select('stereo','b');return c.resume()});
  const f2=c.suspend(.8).then(()=>{e.setMode('split');e.select('left','a');e.select('right','b');return c.resume()});
  const f3=c.suspend(1.2).then(()=>{e.setChannelFocus('right');return c.resume()});
  const b=await c.startRendering();await Promise.all([f1,f2,f3]);
  return [.2,.6,1,1.5].map(t=>[b.getChannelData(0)[Math.round(t*48000)],b.getChannelData(1)[Math.round(t*48000)]]);
 });
 const expected=[[1000,3000],[5000,7000],[2000,6000],[3000,7000]].map(x=>x.map(v=>v/32768));
 for(let i=0;i<expected.length;i++)for(let c=0;c<2;c++)assert(Math.abs(rendered[i][c]-expected[i][c])<1e-5,JSON.stringify(rendered));
 // Exact sample mixing also works across the longer stream block boundary.
 const boundary=await page.evaluate(async()=>{
  const {StreamCompareEngine}=await import('./stream-engine.js'),{remoteTrack,collectionManifest}=await import('./collection.js');
  const m=await collectionManifest(),c=new AudioContext({sampleRate:48000});await c.resume();const e=new StreamCompareEngine(c);
  e.addRemote('a',m.tracks[0],remoteTrack(0));e.addRemote('b',m.tracks[1],remoteTrack(1));e.master.gain.value=1;
  const analyser=c.createAnalyser();analyser.fftSize=1024;e.master.connect(analyser);
  e.setLoop(true,0,null);e.setMode('split');e.select('right','b');e.setChannelFocus('right');await e.start(0);
  const values=[];const start=performance.now();
  while(e.time<10.5&&performance.now()-start<18000){await new Promise(r=>setTimeout(r,25));if(e.time<9.5)continue;const data=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(data);values.push({time:e.time,mean:data.reduce((s,v)=>s+v,0)/data.length});}
  const p=e.time;e.pause();await c.close();return {values,position:p};
 });
 assert(boundary.position>=10.5,JSON.stringify(boundary));assert(boundary.values.length>15);
 // The analyser downmixes output channels 3000 and 7000 to a constant 5000.
 assert(boundary.values.every(x=>Math.abs(x.mean-5000/32768)<.002),JSON.stringify(boundary));
 assert.deepEqual(errors,[]);
 console.log('PASS: collection metadata, sample-accurate PCM range, native loop, stereo and source-right focus, exact stream boundary',JSON.stringify({rendered,boundary:boundary.values.length}));
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
