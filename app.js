import {CompareEngine,clamp} from './engine.js';
const $=id=>document.getElementById(id);
const Context=window.AudioContext||window.webkitAudioContext;
const ctx=new Context(), engine=new CompareEngine(ctx);
const tracks=$('tracks'), seek=$('seek'); let counter=0,busy=false,markers=[],dragging=false;
let memory=0;const MEMORY_LIMIT=900*1024*1024;
const labels=['Original','High-pass filter','FFT denoise','Wavelet denoise','Wiener denoise','Demucs 6-stem piano','Demucs hybrid 70% piano','Demucs vocal reduction','Noise-profile Wiener'];
const fmt=t=>{const cs=Math.round(Math.max(0,t)*100);return Math.floor(cs/6000)+':'+Math.floor(cs%6000/100).toString().padStart(2,'0')+'.'+(cs%100).toString().padStart(2,'0')};
function status(s){$('status').textContent=s}
function getMeta(id){return engine.tracks.find(t=>t.id===id)}
function activeNames(){const a=engine.selection;const name=id=>getMeta(id)?.label??'None';return engine.mode==='stereo'?'Listening: '+name(a.stereo):'L: '+name(a.left)+'  |  R: '+name(a.right)}
function note(){ $('now').textContent=engine.tracks.length?activeNames():'Add recordings to compare.' }
function makePeaks(buffer,bins=480){
 const c=buffer.getChannelData(0), d=buffer.numberOfChannels>1?buffer.getChannelData(1):c,a=new Float32Array(bins);
 for(let i=0;i<bins;i++){let peak=0;const start=Math.floor(i*c.length/bins),end=Math.floor((i+1)*c.length/bins),stride=Math.max(1,Math.floor((end-start)/160));for(let k=start;k<end;k+=stride)peak=Math.max(peak,Math.abs(c[k]),Math.abs(d[k]));a[i]=peak}
 return a;
}
function draw(t){
 const canvas=t.canvas;if(!canvas)return;
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
 const dpr=window.devicePixelRatio||1;
 const key=[w,h,dpr,engine.duration,t.offset,Math.round(engine.time*100)].join('|');if(t.lastPaint===key)return;t.lastPaint=key;
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
 const g=canvas.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
 const dur=engine.duration||1;g.strokeStyle='#41576a';g.beginPath();g.moveTo(0,h/2);g.lineTo(w,h/2);g.stroke();
 g.fillStyle='#80a6b5';const n=t.peaks.length;
 for(let i=0;i<n;i++){const at=t.buffer.duration*i/n-t.offset;const x=at/dur*w;if(x<0||x>w)continue;const p=t.peaks[i],height=Math.max(1,p*(h-2));g.fillRect(x,(h-height)/2,Math.max(1,w*t.buffer.duration/dur/n),height)}
 const x=engine.time/dur*w;g.fillStyle='#8feee0';g.fillRect(x-0.5,0,1.5,h);
}
function sync(){
 const present=engine.tracks.length>0;
 $('clear').disabled=!present||busy;$('play').disabled=!present||busy;$('back').disabled=!present;$('forward').disabled=!present;seek.disabled=!present;
 $('play').textContent=engine.playing?'Ⅱ Pause':'▶ Play';
 seek.max=engine.duration; if(!dragging)seek.value=engine.time;
 $('time').textContent=fmt(engine.time)+' / '+fmt(engine.duration);
 $('stereo').setAttribute('aria-pressed',engine.mode==='stereo');$('split').setAttribute('aria-pressed',engine.mode==='split');$('swap').disabled=engine.mode!=='split'||!present;note();
 engine.tracks.forEach((t,i)=>{
  const row=t.row;if(!row)return;row.querySelector('.number').textContent=String(i+1);
  const a=engine.selection;const listen=a.stereo===t.id, l=a.left===t.id, r=a.right===t.id;
  row.classList.toggle('selected',engine.mode==='stereo'?listen:l||r);
  row.querySelector('.listen').setAttribute('aria-pressed',listen&&engine.mode==='stereo');
  row.querySelector('.left').setAttribute('aria-pressed',l&&engine.mode==='split');
  row.querySelector('.right').setAttribute('aria-pressed',r&&engine.mode==='split');
 });
}
function choose(id,role='stereo'){
 if(role==='stereo'){engine.setMode('stereo');engine.select('stereo',id)}
 else{if(engine.selection.right===null)engine.selection.right=engine.selection.stereo;engine.setMode('split');engine.select(role,id)}
 sync();
}
function addRow(t,fileName,label){
 const row=document.createElement('div');row.className='track';row.dataset.track=t.id;
 row.innerHTML='<div class="track-main"><div class="track-title"><span class="number"></span><b></b><span class="length"></span></div><canvas class="wave" title="Click to seek" aria-label="Synchronized waveform"></canvas></div><input type="number" class="offset" step="1" min="-60000" max="60000" title="Offset in milliseconds" aria-label="Offset in milliseconds"><input type="number" class="level" step="0.5" min="-24" max="12" title="Gain in dB" aria-label="Gain in dB"><div class="track-controls"><button class="listen">Listen</button><button class="left" title="Listen in left ear">L</button><button class="right" title="Listen in right ear">R</button><button class="remove" title="Remove track" aria-label="Remove track">×</button></div>';
 row.querySelector('b').textContent=label;row.querySelector('b').title=fileName;row.querySelector('.length').textContent=fmt(t.buffer.duration);
 const offset=row.querySelector('.offset'),level=row.querySelector('.level');offset.value=Math.round(t.offset*1000);level.value=t.db;
 offset.addEventListener('change',()=>{const v=Number(offset.value);engine.setOffset(t.id,Number.isFinite(v)?v/1000:0);offset.value=Math.round(t.offset*1000);sync()});
 level.addEventListener('change',()=>{const v=Number(level.value);engine.setLevel(t.id,Number.isFinite(v)?v:0);level.value=t.db;sync()});
 row.querySelector('.listen').onclick=()=>choose(t.id);
 row.querySelector('.left').onclick=()=>choose(t.id,'left');
 row.querySelector('.right').onclick=()=>choose(t.id,'right');
 row.querySelector('.remove').onclick=()=>{memory-=t.buffer.length*t.buffer.numberOfChannels*4;engine.remove(t.id);row.remove();if(!engine.tracks.length){$('demo').disabled=false;setMarkers([])}sync();status(engine.tracks.length+' tracks loaded')};
 t.canvas=row.querySelector('canvas');t.peaks=makePeaks(t.buffer);t.label=label;t.row=row;
 t.canvas.onclick=e=>{const r=t.canvas.getBoundingClientRect();engine.seek((e.clientX-r.left)/r.width*engine.duration);sync()};
 tracks.append(row);sync();draw(t);
}
async function localConvert(file){
 const r=await fetch('/api/decode',{method:'POST',headers:{'X-AudioCompare':'1','Content-Type':'application/octet-stream'},body:file});
 if(!r.ok)throw new Error((await r.text()).slice(0,240)||'Local FFmpeg conversion failed');
 return ctx.decodeAudioData(await r.arrayBuffer());
}
async function decodeFile(file){
 // Send videos directly to the local FFmpeg helper rather than retaining the entire video in the browser.
 if(file.type.startsWith('video/')||/\.(mp4|mkv|mov|avi|webm|m4v|mts|m2ts)$/i.test(file.name)){
   try{return await localConvert(file)}catch(error){if(file.size>150*1024*1024)throw error}
 }
 try{return await ctx.decodeAudioData(await file.arrayBuffer())}catch(error){return await localConvert(file)}
}
function admit(buffer,name,label,offset=0,db=0){
 const bytes=buffer.length*buffer.numberOfChannels*4;
 if(memory+bytes>MEMORY_LIMIT)throw new Error('Decoded tracks exceed 900 MiB; remove tracks or use shorter sections.');
 const t=engine.add(String(++counter),buffer,offset,db);memory+=bytes;addRow(t,name,label);
}
async function loadFiles(list){
 if(busy)return;busy=true;sync();const errors=[];
 try{for(const file of list){status('Decoding '+file.name+' …');try{admit(await decodeFile(file),file.name,file.name)}catch(e){errors.push(file.name+': '+e.message)}}}
 finally{busy=false;sync();status(engine.tracks.length+' tracks loaded. '+(errors.length?'\n'+errors.join('\n'):''))}
}
function setMarkers(items){markers=items||[];$('markers').replaceChildren();for(const m of markers){const b=document.createElement('button');b.textContent=m.label+' · '+fmt(m.time);b.onclick=()=>{engine.seek(m.time);sync()};$('markers').append(b)}}
async function loadDemo(){
 if(busy)return;busy=true;sync();$('demo').disabled=true;const errors=[];
 try{const r=await fetch('demo/manifest.json');if(!r.ok)throw new Error('Demo files not present');const manifest=await r.json();
 for(const [i,item] of manifest.tracks.entries()){status('Loading demo '+(i+1)+' / '+manifest.tracks.length+' …');try{const f=await fetch('demo/'+encodeURIComponent(item.file));if(!f.ok)throw new Error('File missing');admit(await ctx.decodeAudioData(await f.arrayBuffer()),item.file,item.label||labels[i]||item.file,item.offset||0,item.db||0)}catch(e){errors.push(item.file+': '+e.message)}}
 setMarkers(manifest.markers);
 }catch(e){errors.push(e.message)}
 finally{busy=false;sync();status(engine.tracks.length+' tracks loaded. '+(errors.length?'\n'+errors.join('\n'):'Demo ready.'))}
}
async function toggle(){if(!engine.tracks.length||busy)return;if(engine.playing)engine.pause();else{await ctx.resume();engine.start()}sync()}
$('play').onclick=toggle;$('back').onclick=()=>{engine.seek(engine.time-5);sync()};$('forward').onclick=()=>{engine.seek(engine.time+5);sync()};
$('stereo').onclick=()=>{engine.setMode('stereo');sync()};$('split').onclick=()=>{if(!engine.selection.right)engine.selection.right=engine.selection.stereo;engine.setMode('split');sync()};$('swap').onclick=()=>{engine.swap();sync()};
$('volume').oninput=e=>engine.setVolume(Number(e.target.value)/100);
seek.onpointerdown=()=>dragging=true;seek.oninput=e=>{if(dragging){$('time').textContent=fmt(Number(e.target.value))+' / '+fmt(engine.duration)}else{engine.seek(Number(e.target.value));sync()}};
seek.onchange=e=>{dragging=false;engine.seek(Number(e.target.value));sync()};seek.onpointercancel=()=>{dragging=false;sync()};
$('files').onchange=e=>{const list=Array.from(e.target.files);e.target.value='';loadFiles(list)};
const drop=$('drop');for(const event of ['dragover','dragenter'])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add('drag')});drop.addEventListener('dragleave',()=>drop.classList.remove('drag'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('drag');loadFiles(Array.from(e.dataTransfer.files))});
$('demo').onclick=loadDemo;
$('clear').onclick=()=>{engine.pause();for(const t of [...engine.tracks])engine.remove(t.id);tracks.replaceChildren();memory=0;setMarkers([]);$('demo').disabled=false;status('No tracks loaded.');sync()};
window.addEventListener('keydown',e=>{
 if(e.target.matches('input,select,textarea')||e.target.isContentEditable||e.ctrlKey||e.metaKey||e.repeat)return;
 if(e.code==='Space'){e.preventDefault();toggle()}
 else if(/^Digit[1-9]$/.test(e.code)){const t=engine.tracks[Number(e.code.slice(-1))-1];if(t){e.preventDefault();choose(t.id,e.shiftKey?'left':e.altKey?'right':'stereo')}}
 else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();engine.seek(engine.time+(e.key==='ArrowLeft'?-2:2));sync()}
 else if(e.key.toLowerCase()==='s'){engine.swap();sync()}
});
let lastDraw=0;function frame(ts){if(engine.tick())sync();if(engine.playing&&!dragging){seek.value=engine.time;$('time').textContent=fmt(engine.time)+' / '+fmt(engine.duration)}if(ts-lastDraw>50){engine.tracks.forEach(draw);lastDraw=ts}requestAnimationFrame(frame)}requestAnimationFrame(frame);
sync();loadDemo();
