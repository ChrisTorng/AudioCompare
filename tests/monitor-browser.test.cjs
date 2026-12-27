const assert=require('node:assert/strict'),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=process.env.AUDIOCOMPARE_STREAM_URL||'http://127.0.0.1:8769/';
const browserOptions={headless:true,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']};
if(process.env.BROWSER_EXECUTABLE)browserOptions.executablePath=process.env.BROWSER_EXECUTABLE;
else browserOptions.channel=process.env.BROWSER_CHANNEL||'msedge';
function wav(value,seconds=2){const rate=48000,frames=rate*seconds,b=Buffer.alloc(44+frames*4);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*4,40);for(let i=0;i<frames;i++){b.writeInt16LE(value,44+4*i);b.writeInt16LE(value,46+4*i)}return b}
(async()=>{const b=await chromium.launch(browserOptions);try{
 const page=await b.newPage({viewport:{width:1200,height:820}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url+'?collection=1');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('full recordings'));
 await page.locator('.track').nth(1).locator('.listen').click();
 await page.locator('#wave-difference').check();
 await page.waitForFunction(()=>document.querySelector('#spec-status').textContent.includes('Magma'));
 // 9k mark on screenshot was near 77% of mel height from bottom.
 const rect=await page.locator('.spec-wrap').first().boundingBox();
 await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height*.23);
 const frequency=Number((await page.locator('.spec-tooltip').first().textContent()).replace(/[^0-9]/g,''));
 assert(frequency>8500&&frequency<10000,frequency);
 await page.locator('#difference').check();await page.locator('#difference-normalize').click();
 await page.waitForFunction(()=>document.querySelector('#difference-gain-state').textContent.includes('normalized'),null,{timeout:60000});
 const normText=await page.locator('#difference-gain-state').textContent();
 assert.match(normText,/\+17\.3 dB/);
 await page.locator('#markers button').nth(1).click();
 await page.waitForFunction(()=>document.querySelector('#difference-gain-state').textContent.includes('normalized'));
 await page.locator('#difference-part').selectOption('added');
 await page.waitForFunction(()=>document.querySelector('#difference-state').textContent.includes('Approx.'));
 await page.waitForFunction(()=>document.querySelector('#difference-gain-state').textContent.includes('normalized'));
 await page.locator('#difference').uncheck();
 assert.equal(await page.locator('#difference-gain-state').textContent(),'0 dB');
 // Prove actual normalized stereo output using real OfflineAudioContext and streaming cache.
 const measured=await page.evaluate(async()=>{
  const {StreamCompareEngine}=await import('./stream-engine.js'),{normalizedGain}=await import('./engine.js'),{collectionManifest,remoteTrack}=await import('./collection.js');
  const m=await collectionManifest(),c=new OfflineAudioContext(2,48000,48000),e=new StreamCompareEngine(c);
  e.addRemote('a',m.tracks[0],remoteTrack(0));e.addRemote('b',m.tracks[1],remoteTrack(1));e.master.gain.value=1;e.select('stereo','b');e.setDifference('a');e.setLoop(true,0,1);e.setDifferenceGain(normalizedGain(4000/32768));await e.start(0);
  const out=await c.startRendering();return [out.getChannelData(0)[24000],out.getChannelData(1)[24000]];
 });
 assert(measured.every(v=>Math.abs(v-10**(-1/20))<.0001),JSON.stringify(measured));
 await page.locator('#clear').click();const files=Array.from({length:19},(_,i)=>({name:String(i).padStart(2,'0')+'.wav',mimeType:'audio/wav',buffer:wav(i===0?16000:i%2?8000:22000)}));
 await page.locator('#files').setInputFiles(files);
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('19 tracks loaded'));
 await page.locator('#wave-difference').check();
 // Compare pixel colors away from cursor: no common color, blue below, amber above.
 const pix=await page.evaluate(()=>[1,2].map(i=>{const c=document.querySelectorAll('.track .wave')[i],g=c.getContext('2d'),x=[...g.getImageData(5,0,1,c.height).data];return {blue:x.some((n,j)=>j%4===0&&n===114&&x[j+1]===185&&x[j+2]===255),orange:x.some((n,j)=>j%4===0&&n===240&&x[j+1]===163&&x[j+2]===70),white:x.some((n,j)=>j%4===0&&n===227&&x[j+1]===232&&x[j+2]===237)}}));
 assert.deepEqual(pix,[{blue:true,orange:false,white:false},{blue:false,orange:true,white:false}]);
 await page.locator('.track').last().locator('.listen').scrollIntoViewIfNeeded();
 await page.locator('.track').last().locator('.listen').click();
 await page.waitForFunction(()=>document.querySelector('#spec-status').textContent.includes('Magma'));
 const sticky=await page.evaluate(()=>({y:document.querySelector('.monitor-dock').getBoundingClientRect().top,scroll:scrollY,detailBottom:document.querySelector('#detail').getBoundingClientRect().bottom,height:innerHeight}));
 assert(sticky.scroll>500&&sticky.y===0&&sticky.detailBottom<sticky.height-100,JSON.stringify(sticky));
 await page.setViewportSize({width:390,height:780});
 await page.locator('.track').last().locator('.listen').scrollIntoViewIfNeeded();
 const mobile=await page.evaluate(()=>({y:document.querySelector('#detail').getBoundingClientRect().top,detailBottom:document.querySelector('#detail').getBoundingClientRect().bottom,width:document.documentElement.scrollWidth,viewport:innerWidth,scroll:scrollY}));
 assert(mobile.scroll>500&&mobile.y>=-1&&mobile.detailBottom<390&&mobile.width===mobile.viewport,JSON.stringify(mobile));
 assert.deepEqual(errors,[]);
 console.log('PASS: signed waves, mel Hz pointer, measured exact and STFT gain, normalized streaming samples, sticky desktop/mobile',JSON.stringify({normText,measured,frequency,sticky,mobile,pix}));
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
