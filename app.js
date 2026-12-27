import {CompareEngine,clamp,normalizedGain,interpolateGain} from './engine.js';
import {StreamCompareEngine,RATE} from './stream-engine.js';
import {alignedChannel} from './difference.js';
import {collectionManifest,remoteTrack} from './collection.js';
import {makePeaks,drawWave,spectrogram,paintSpec,melFraction,melFrequency} from './visuals.js';
const $=id=>document.getElementById(id);
const Context=window.AudioContext||window.webkitAudioContext;
const ctx=new Context();let engine=new CompareEngine(ctx);
const tracks=$('tracks'), seek=$('seek'); let counter=0,busy=false,markers=[],dragging=false;
let referenceId=null, detailKey='', detailVersion=0, loopDrag=null, detailPair=[],showHidden=false,winnerId=null;
let differenceWorker=null,differenceKey='',differenceCache=null,differencePending=false;
let gainKey='',gainPeak=null,gainPending=false,gainVersion=0;
let memory=0;const MEMORY_LIMIT=900*1024*1024;
const labels=['Original','High-pass filter','FFT denoise','Wavelet denoise','Wiener denoise','Demucs 6-stem piano','Demucs hybrid 70% piano','Demucs vocal reduction','Noise-profile Wiener'];
const fmt=t=>{const cs=Math.round(Math.max(0,t)*100);return Math.floor(cs/6000)+':'+Math.floor(cs%6000/100).toString().padStart(2,'0')+'.'+(cs%100).toString().padStart(2,'0')};
function status(s){$('status').textContent=s}
function getMeta(id){return engine.tracks.find(t=>t.id===id)}
function activeNames(){const a=engine.selection;const name=id=>getMeta(id)?.label??'None';return engine.mode==='stereo'?'Listening: '+name(a.stereo):'L: '+name(a.left)+'  |  R: '+name(a.right)}
function note(){ $('now').textContent=engine.tracks.length?activeNames()+($('difference').checked?' − '+(refTrack()?.label??'reference'):''):'Add recordings to compare.' }
function refTrack(){return getMeta(referenceId)||engine.tracks[0]}
function activeTracks(){
 const a=engine.selection;
 if(engine.mode==='stereo')return [getMeta(a.stereo)].filter(Boolean);
 const l=getMeta(a.left),r=getMeta(a.right);
 return l&&r&&l.id!==r.id?[l,r]:[l||r].filter(Boolean);
}
function draw(t){if(t.row.hidden)return;const ref=refTrack();drawWave(t.canvas,t,ref===t?null:ref,engine.duration,engine.time,0,engine.duration,markers,$('wave-difference').checked)}
function updateReference(){
 const pick=$('reference'),ids=engine.tracks.map(t=>t.id).join(',');
 if(pick.dataset.ids!==ids){
   pick.replaceChildren();for(const t of engine.tracks){const o=document.createElement('option');o.value=t.id;o.textContent=t.label;pick.append(o)}
   pick.dataset.ids=ids;
 }
 if(!getMeta(referenceId))referenceId=engine.tracks[0]?.id??null;
 pick.value=referenceId??'';pick.disabled=!engine.tracks.length;const d=$('difference');d.disabled=!engine.tracks.length;if(d.checked&&engine.differenceReference!==referenceId)engine.setDifference(referenceId);
}
function renderLoop(a,b){
 const d=engine.duration||1;
 $('loop-fill').style.left=100*a/d+'%';$('loop-fill').style.width=100*Math.max(0,b-a)/d+'%';
 $('loop-start').style.left=100*a/d+'%';$('loop-end').style.left=100*b/d+'%';
 $('loop-from').value=a.toFixed(2);$('loop-to').value=b.toFixed(2);
 $('loop-start').setAttribute('aria-valuemax',d);$('loop-end').setAttribute('aria-valuemax',d);
 $('loop-start').setAttribute('aria-valuenow',a.toFixed(2));$('loop-end').setAttribute('aria-valuenow',b.toFixed(2));
 $('loop-caption').textContent=fmt(a)+' – '+fmt(b);
}
function syncLoop(){
 const [a,b]=engine.range,d=engine.duration;
 if(!loopDrag)renderLoop(a,b);if(!d){const c=$('loop-wave');c.getContext('2d').clearRect(0,0,c.width,c.height);c._waveKey=null;}
 $('loop-enabled').checked=engine.loopEnabled;$('loop-strip').classList.toggle('off',!engine.loopEnabled);
 for(const id of ['loop-enabled','loop-full','loop-from','loop-to','mark-in','mark-out','loop-start','loop-end'])$(id).disabled=!d;
 $('loop-full').setAttribute('aria-pressed',String(engine.loopEnabled&&a===0&&Math.abs(b-d)<.001));
 $('markers').querySelectorAll('button').forEach(btn=>btn.setAttribute('aria-pressed',String(engine.loopEnabled&&Math.abs(a-Number(btn.dataset.start))<.001&&Math.abs(b-Number(btn.dataset.end))<.001)));
}
function applyRange(a,b,goStart=true){
 if(!engine.duration)return;engine.setLoop(true,Math.min(a,b),Math.max(a,b),goStart);sync();
}
function pointerTime(e){const r=$('loop-strip').getBoundingClientRect();return clamp((e.clientX-r.left)/r.width,0,1)*engine.duration}
const loopStrip=$('loop-strip');
loopStrip.addEventListener('pointerdown',e=>{
 if(!engine.duration||e.button!==0)return;e.preventDefault();
 const [a,b]=engine.range,p=pointerTime(e);
 const mode=e.target.id==='loop-start'?'start':e.target.id==='loop-end'?'end':'new';
 loopDrag={mode,anchor:p,a,b,start:a,end:b};loopStrip.setPointerCapture(e.pointerId);
 if(mode==='new'){loopDrag.start=p;loopDrag.end=p;renderLoop(p,p)}
});
loopStrip.addEventListener('pointermove',e=>{
 if(!loopDrag)return;const p=pointerTime(e),d=loopDrag;
 if(d.mode==='start'){d.start=Math.min(p,d.b-.05);d.end=d.b}
 else if(d.mode==='end'){d.start=d.a;d.end=Math.max(p,d.a+.05)}
 else{d.start=Math.min(d.anchor,p);d.end=Math.max(d.anchor,p)}
 renderLoop(clamp(d.start,0,engine.duration),clamp(d.end,0,engine.duration));
});
loopStrip.addEventListener('pointerup',e=>{if(!loopDrag)return;const d=loopDrag;loopDrag=null;
 if(d.end-d.start>=.05)applyRange(d.start,d.end,d.mode==='new');
 else {engine.seek(d.anchor);sync()}
});
loopStrip.addEventListener('pointercancel',()=>{loopDrag=null;syncLoop()});
for(const [id,side] of [['loop-start','start'],['loop-end','end']])$(id).addEventListener('keydown',e=>{
 if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.stopPropagation();e.preventDefault();
 const [a,b]=engine.range,delta=(e.key==='ArrowRight'?1:-1)*(e.shiftKey?1:.1);
 if(side==='start')applyRange(clamp(a+delta,0,b-.05),b,false);
 else applyRange(a,clamp(b+delta,a+.05,engine.duration),false);
});
$('loop-enabled').onchange=e=>{engine.setLoop(e.target.checked);sync()};
$('loop-full').onclick=()=>{engine.setLoop(true,0,null);sync()};
$('loop-from').onchange=e=>{const [,b]=engine.range;applyRange(clamp(Number(e.target.value)||0,0,b-.05),b,false)};
$('loop-to').onchange=e=>{const [a]=engine.range;applyRange(a,clamp(Number(e.target.value)||0,a+.05,engine.duration),false)};
$('mark-in').onclick=()=>{const [,b]=engine.range;applyRange(Math.min(engine.time,b-.05),b,false)};
$('mark-out').onclick=()=>{const [a]=engine.range;applyRange(a,Math.max(engine.time,a+.05),false)};
$('reference').onchange=e=>{referenceId=e.target.value;sync()};
$('difference').onchange=e=>{engine.setDifference(e.target.checked?refTrack()?.id:null);sync()};
$('difference-part').onchange=()=>sync();
$('wave-difference').onchange=()=>{sync();engine.tracks.forEach(draw);drawDetail()};
$('difference-gain').oninput=()=>syncDifferenceGain();
$('difference-normalize').onclick=()=>{$('difference-gain').value=$('difference-gain').value==='100'?'0':'100';syncDifferenceGain()};
function clearMonitor(){if(differenceWorker){differenceWorker.terminate();differenceWorker=null}differencePending=false;engine.setMonitor();differenceKey='';differenceCache=null}
function syncDifference(){
 const enabled=$('difference').checked,part=$('difference-part').value,ref=refTrack(),msg=$('difference-state');
 $('difference-part').disabled=!enabled||!ref;
 if(!enabled||part==='exact'||!ref){clearMonitor();msg.textContent='';return}
 const [start,end]=engine.loopEnabled?engine.range:[0,engine.duration];
 const s=engine.selection,split=engine.mode==='split',pair=split?[getMeta(s.left),getMeta(s.right)]:[getMeta(s.stereo),getMeta(s.stereo)];
 if(pair.some(t=>!t))return;
 if(end-start>(engine instanceof StreamCompareEngine?15:120)||(end-start)*ctx.sampleRate*32+memory>MEMORY_LIMIT){clearMonitor();msg.textContent='Choose a shorter loop; hearing exact residual.';return}
 const key=[start,end,split,engine.channelFocus,ref.id,ref.offset,ref.db,...pair.flatMap(t=>[t.id,t.offset,t.db])].join('|');
 const install=(value)=>{const b=ctx.createBuffer(2,value[0].added.length,ctx.sampleRate);for(let i=0;i<2;i++)b.copyToChannel(value[i][part],i);engine.setMonitor(b,-start);msg.textContent='Approx. '+(part==='added'?'added':'removed')+' component';syncDifferenceGain()};
 if(key===differenceKey){if(differenceCache&&!differencePending&&differenceCache.part!==part){differenceCache.part=part;install(differenceCache.result)}return}
 clearMonitor();differenceKey=key;differencePending=true;msg.textContent='Analyzing; hearing exact residual...';
 const frames=Math.round((end-start)*ctx.sampleRate);
 if(frames<=0)return;
 void (async()=>{try{
 const view=async t=>t.virtual?{...t,buffer:await engine.window(t,start,end),offset:-start}:t;
 const [p0,p1,reference]=await Promise.all([view(pair[0]),view(pair[1]),view(ref)]);if(key!==differenceKey||!differencePending)return;
 const channels=[p0,p1].map((t,i)=>({actual:alignedChannel(t,start,frames,i,split,ctx.sampleRate,engine.channelFocus),reference:alignedChannel(reference,start,frames,i,split,ctx.sampleRate,engine.channelFocus)}));
 const worker=new Worker('./difference.js',{type:'module'});differenceWorker=worker;
 worker.onmessage=e=>{if(worker!==differenceWorker)return;worker.terminate();differenceWorker=null;differencePending=false;
 if(e.data.error){msg.textContent='Component unavailable; hearing exact residual.';syncDifferenceGain();return}
 differenceCache={result:e.data,part:null};syncDifference()};
 worker.onerror=()=>{if(worker===differenceWorker){worker.terminate();differenceWorker=null;differencePending=false;msg.textContent='Component unavailable; hearing exact residual.';syncDifferenceGain()}};
 worker.postMessage({channels},channels.flatMap(x=>[x.actual.buffer,x.reference.buffer]));
 }catch(e){if(key===differenceKey){differencePending=false;msg.textContent='Component unavailable; hearing exact residual.'}}})();
}

function resetDifferenceGain(){
 gainVersion++;gainKey='';gainPeak=null;gainPending=false;engine.setDifferenceGain(1);
}
function syncDifferenceGain(){
 const control=$('difference-gain'),button=$('difference-normalize'),out=$('difference-gain-state'),ref=refTrack();
 const enabled=$('difference').checked&&!!ref,fraction=Number(control.value)/100;
 control.disabled=button.disabled=!enabled;button.textContent=fraction===1?'Reset gain':'Normalize';
 if(!enabled){resetDifferenceGain();out.textContent='0 dB';return}
 const [start,end]=engine.loopEnabled?engine.range:[0,engine.duration],s=engine.selection,split=engine.mode==='split',pair=split?[getMeta(s.left),getMeta(s.right)]:[getMeta(s.stereo),getMeta(s.stereo)];
 if(pair.some(t=>!t)||end<=start){resetDifferenceGain();out.textContent='0 dB';return}
 if(differencePending&&$('difference-part').value!=='exact'){resetDifferenceGain();out.textContent=fraction?'Waiting for component…':'0 dB';return}
 const component=engine.monitor?$('difference-part').value:'exact',key=[start,end,split,engine.channelFocus,component,ref.id,ref.offset,ref.db,...pair.flatMap(t=>[t.id,t.offset,t.db])].join('|');
 if(key!==gainKey){resetDifferenceGain();gainKey=key}
 if(!fraction){if(gainPending){resetDifferenceGain();gainKey=key}engine.setDifferenceGain(1);out.textContent='0 dB';return}
 const render=()=>{
  if(gainPeak===null)return;
  const factor=interpolateGain(normalizedGain(gainPeak),Number(control.value)/100);
  engine.setDifferenceGain(factor);
  if(gainPeak<=1e-8){out.textContent='Silent residual';return}
  const db=20*Math.log10(factor);out.textContent=(db>=0?'+':'')+db.toFixed(1)+' dB'+(Number(control.value)===100?' · normalized':'');
 };
 if(gainPeak!==null){render();return}if(gainPending)return;
 const owner=engine,version=++gainVersion;gainPending=true;engine.setDifferenceGain(1);out.textContent='Measuring peak…';
 const valid=()=>owner===engine&&version===gainVersion&&gainKey===key;
 void(async()=>{try{
  let peak=0;
  if(owner.monitor){
   const b=owner.monitor.buffer;
   for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c);for(let i=0;i<d.length;i++)peak=Math.max(peak,Math.abs(d[i]))}
  }else{
   // Measure only the audible tracks, in bounded blocks. Avoid loading a full PCM collection.
   const rate=owner instanceof StreamCompareEngine?RATE:ctx.sampleRate;
   const view=async(t,a,b)=>t.virtual?{...t,buffer:await owner.window(t,a,b),offset:-a}:t;
   const frameCount=Math.round((end-start)*rate),block=10*rate;
   for(let from=0;from<frameCount;from+=block){
    if(!valid())return;
    const frames=Math.min(block,frameCount-from),a=start+from/rate,b=a+frames/rate;
    const unique=[...new Set([...pair,ref])],views=await Promise.all(unique.map(t=>view(t,a,b)));
    if(!valid())return;const at=t=>views[unique.indexOf(t)];
    for(let channel=0;channel<2;channel++){
     if(pair[channel]===ref)continue;
     const actual=alignedChannel(at(pair[channel]),a,frames,channel,split,rate,owner.channelFocus),reference=alignedChannel(at(ref),a,frames,channel,split,rate,owner.channelFocus);
     for(let i=0;i<frames;i++)peak=Math.max(peak,Math.abs(actual[i]-reference[i]));
    }
    if(!valid())return;out.textContent='Peak '+Math.round(100*(from+frames)/Math.max(1,frameCount))+'%';
    await new Promise(resolve=>setTimeout(resolve,0));
   }
  }
  await new Promise(resolve=>setTimeout(resolve,40)); // Allow selection/focus gain ramps to settle before boosting.
  if(valid()){gainPeak=peak;gainPending=false;render()}
 }catch(e){if(valid()){gainPending=false;engine.setDifferenceGain(1);out.textContent='Peak unavailable';out.title=e.message}}})();
}

$('show-hidden').onclick=()=>{showHidden=!showHidden;sync()};
function specCard(label,kind,maxHz=20000){
 const container=document.createElement('div');container.className='spec-card';container.dataset.kind=kind;
 const title=document.createElement('div');title.className='spec-label';title.textContent=label;
 const wrap=document.createElement('div');wrap.className='spec-wrap';
 const cv=document.createElement('canvas');cv.className='spectrogram';cv.setAttribute('aria-label',label);
 const cursor=document.createElement('i');cursor.className='spec-cursor';wrap.append(cv,cursor);
 const axis=document.createElement('div');axis.className='spec-axis';
 for(const f of [maxHz,12000,8000,4000,2000,1000,0].filter((f,i,all)=>f<=maxHz&&all.indexOf(f)===i)){
  const tick=document.createElement('span');tick.style.top=(100*(1-melFraction(f,maxHz)))+'%';tick.textContent=f>=1000?(f/1000).toFixed(f%1000?1:0)+'k':f+' Hz';axis.append(tick)
 }
 const tooltip=document.createElement('span');tooltip.className='spec-tooltip';tooltip.hidden=true;wrap.append(tooltip);
 wrap.onpointermove=e=>{const r=wrap.getBoundingClientRect();tooltip.textContent=Math.round(melFrequency(1-clamp((e.clientY-r.top)/r.height,0,1),maxHz)).toLocaleString()+' Hz';tooltip.hidden=false};
 wrap.onpointerleave=()=>tooltip.hidden=true;
 const axisRow=document.createElement('div');axisRow.className='spec-axis-row';axisRow.append(wrap,axis);
 wrap.onclick=e=>{const r=wrap.getBoundingClientRect();const [a,b]=engine.range;engine.seek(a+(e.clientX-r.left)/r.width*(b-a));sync()};
 container.append(title,axisRow);$('spec-grid').append(container);return cv;
}
async function refreshDetail(){
 const list=activeTracks(),dur=engine.duration,[start,end]=engine.range;
 const ref=refTrack(),compareRef=($('difference').checked||$('wave-difference').checked)&&list.length===1&&ref&&list[0]!==ref;if(compareRef)list.push(ref);
 const key=[start,end,dur,compareRef,engine.channelFocus,...list.flatMap(t=>[t.id,t.offset,t.db])].join('|');
 if(key===detailKey)return;detailKey=key;const version=++detailVersion;detailPair=list;
 $('detail').hidden=!list.length;$('spec-grid').replaceChildren();
 if(!list.length)return;
 const two=list.length===2;
 $('detail-range').textContent=fmt(start)+' – '+fmt(end);$('detail-title').textContent=two?(compareRef?'Selected: '+list[0].label+' | Reference: '+list[1].label:'L: '+list[0].label+'   |   R: '+list[1].label):list[0].label;
 $('detail-legend').hidden=!two;$('detail-legend').innerHTML=compareRef?'<i class="color added"></i> selected louder <i class="color reduced"></i> reference louder':'<i class="color added"></i> L louder <i class="color reduced"></i> R louder';
 $('spec-grid').classList.toggle('three',two);
 const maxHz=Math.min(20000,list[0]?.virtual?RATE/2:list[0]?.buffer.sampleRate/2||20000);
 const first=specCard(two?(compareRef?'Selected · ':'L · ')+list[0].label:'Spectrum · '+list[0].label,'left',maxHz);
 const second=two?specCard((compareRef?'Reference · ':'R · ')+list[1].label,'right',maxHz):null;
 const delta=two?specCard(compareRef?'Difference · selected minus reference':'Difference · L minus R','difference',maxHz):null;
 $('spec-status').textContent='Analyzing spectrum…';
 try{
   const valid=()=>version===detailVersion;
   const x=await spectrogram(list[0],dur,valid,start,end);if(!valid()||!x)return;paintSpec(first,x);
   if(two){const y=await spectrogram(list[1],dur,valid,start,end);if(!valid()||!y)return;paintSpec(second,y);paintSpec(delta,x,y)}
   if(valid())$('spec-status').textContent='Magma · same dB scale · mel frequency'+(list[0]?.virtual&&end-start>20?' · overview mix':'');
 }catch(e){if(version===detailVersion)$('spec-status').textContent='Spectrum unavailable: '+e.message}
}
function drawDetail(){
 if(!detailPair.length)return;
 const [a,b]=engine.range;drawWave($('detail-wave'),detailPair[0],detailPair[1]||null,engine.duration,engine.time,a,b,markers,$('wave-difference').checked);
 const pct=100*clamp((engine.time-a)/(b-a||1),0,1);
 $('spec-grid').querySelectorAll('.spec-cursor').forEach(c=>c.style.left=pct+'%');
}
$('detail-wave').onclick=e=>{const r=$('detail-wave').getBoundingClientRect(),[a,b]=engine.range;engine.seek(a+(e.clientX-r.left)/r.width*(b-a));sync()};
function sync(){
 const present=engine.tracks.length>0;const excluded=engine.tracks.filter(t=>t.excluded).length;if(!excluded)showHidden=false;
 $('selection-count').textContent=(engine.tracks.length-excluded)+' candidates / '+engine.tracks.length;
 $('show-hidden').textContent=(showHidden?'Hide':'Show')+' excluded ('+excluded+')';$('show-hidden').setAttribute('aria-pressed',showHidden);$('show-hidden').disabled=!excluded;
 $('winner-label').textContent=getMeta(winnerId)?'Preferred: '+getMeta(winnerId).label:'';
 $('folder').disabled=busy;$('files').disabled=busy;$('collection').disabled=busy;$('clear').disabled=!present||busy;$('play').disabled=!present||busy;$('back').disabled=!present;$('forward').disabled=!present;seek.disabled=!present;
 $('play').textContent=engine.loading?'Cancel loading':engine.playing?'Ⅱ Pause':'▶ Play';
 seek.max=engine.duration; if(!dragging)seek.value=engine.time;
 $('time').textContent=fmt(engine.time)+' / '+fmt(engine.duration);
 $('stereo').setAttribute('aria-pressed',engine.mode==='stereo');$('split').setAttribute('aria-pressed',engine.mode==='split');$('swap').disabled=engine.mode!=='split'||!present;note();
 engine.tracks.forEach((t,i)=>{
  const row=t.row;if(!row)return;row.hidden=t.excluded&&!showHidden;row.classList.toggle('excluded',!!t.excluded);row.classList.toggle('preferred',winnerId===t.id);row.querySelector('.number').textContent=String(i+1);
  row.querySelector('.exclude').textContent=t.excluded?'Restore':'Exclude';row.querySelector('.exclude').disabled=!t.excluded&&engine.tracks.length-excluded<=1;row.querySelector('.winner').setAttribute('aria-pressed',String(winnerId===t.id));
  for(const name of ['listen','left','right','winner'])row.querySelector('.'+name).disabled=!!t.excluded;
  const a=engine.selection;const listen=a.stereo===t.id, l=a.left===t.id, r=a.right===t.id;
  row.classList.toggle('selected',engine.mode==='stereo'?listen:l||r);
  row.querySelector('.listen').setAttribute('aria-pressed',listen&&engine.mode==='stereo');
  row.querySelector('.left').setAttribute('aria-pressed',l&&engine.mode==='split');
  row.querySelector('.right').setAttribute('aria-pressed',r&&engine.mode==='split');
 });
 document.querySelector('main').classList.toggle('signed-waveforms',$('wave-difference').checked);
 $('wave-legend').innerHTML=$('wave-difference').checked?'<i class="color added"></i> + louder · 0 · <i class="color reduced"></i> − quieter vs reference (peak envelope)':'<i class="color common"></i> common <i class="color added"></i> added <i class="color reduced"></i> reduced vs reference';
 updateReference();note();syncLoop();refreshDetail();syncDifference();syncDifferenceGain();if(engine.streamError)status('Playback paused: '+engine.streamError);else if(engine.loading)$('now').textContent+=' · loading synchronized audio…';
}
function choose(id,role='stereo'){
 if(getMeta(id)?.excluded)return;
 if(role==='stereo'){engine.setMode('stereo');engine.select('stereo',id)}
 else{engine.setMode('split');engine.select(role,id)}
 sync();
}
function exclude(t){
 if(!t.excluded&&engine.tracks.filter(x=>!x.excluded).length<=1)return;
 engine.setDifferenceGain(1);t.excluded=!t.excluded;
 if(t.excluded){const next=engine.tracks.find(x=>!x.excluded);for(const role of ['stereo','left','right'])if(engine.selection[role]===t.id)engine.selection[role]=next.id;if(winnerId===t.id)winnerId=null;engine.applyRoutes();}sync();
}
function addRow(t,fileName,label){
 const row=document.createElement('div');row.className='track';row.dataset.track=t.id;
 row.innerHTML='<div class="track-main"><div class="track-title"><span class="number"></span><b></b><span class="length"></span></div><canvas class="wave" title="Click to seek" aria-label="Synchronized waveform"></canvas></div><input type="number" class="offset" step="1" min="-60000" max="60000" title="Offset in milliseconds" aria-label="Offset in milliseconds"><input type="number" class="level" step="0.5" min="-24" max="12" title="Gain in dB" aria-label="Gain in dB"><div class="track-controls"><button class="listen">Listen</button><button class="left" title="Listen in left ear">L</button><button class="right" title="Listen in right ear">R</button><button class="winner" title="Mark preferred recording" aria-label="Mark preferred recording">★</button><button class="exclude" title="Exclude or restore track">Exclude</button><button class="remove" title="Remove from comparison (keeps the file)" aria-label="Remove track">×</button></div>';
 row.querySelector('b').textContent=label;row.querySelector('b').title=fileName;row.querySelector('.length').textContent=fmt(t.logicalDuration??t.buffer.duration);
 const offset=row.querySelector('.offset'),level=row.querySelector('.level');offset.value=Math.round(t.offset*1000);level.value=t.db;
 offset.addEventListener('change',()=>{const v=Number(offset.value);engine.setOffset(t.id,Number.isFinite(v)?v/1000:0);offset.value=Math.round(t.offset*1000);sync()});
 level.addEventListener('change',()=>{const v=Number(level.value);engine.setLevel(t.id,Number.isFinite(v)?v:0);level.value=t.db;sync()});
 row.querySelector('.listen').onclick=()=>choose(t.id);
 row.querySelector('.left').onclick=()=>choose(t.id,'left');
 row.querySelector('.right').onclick=()=>choose(t.id,'right');
 row.querySelector('.exclude').onclick=()=>exclude(t);row.querySelector('.winner').onclick=()=>{winnerId=winnerId===t.id?null:t.id;sync()};
 row.querySelector('.remove').onclick=()=>{if(winnerId===t.id)winnerId=null;if(!t.virtual)memory-=t.buffer.length*t.buffer.numberOfChannels*4;engine.remove(t.id);row.remove();if(engine.tracks.length&&!engine.tracks.some(x=>!x.excluded))engine.tracks[0].excluded=false;const next=engine.tracks.find(x=>!x.excluded);for(const role of ['stereo','left','right'])if(getMeta(engine.selection[role])?.excluded)engine.selection[role]=next.id;engine.applyRoutes();if(!engine.tracks.length){$('demo').disabled=false;setMarkers([])}sync();status(engine.tracks.length+' tracks loaded')};
 t.canvas=row.querySelector('canvas');if(!t.virtual)t.peaks=makePeaks(t.buffer);t.label=label;t.row=row;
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
const mediaPattern=/\.(wav|flac|mp3|m4a|aac|opus|ogg|oga|aiff?|wma|mp4|mkv|mov|avi|webm|m4v|mts|m2ts)$/i;
function sortMedia(list){return list.filter(f=>mediaPattern.test(f.name)||/^(audio|video)\//.test(f.type)).sort((a,b)=>(a.webkitRelativePath||a.name).localeCompare(b.webkitRelativePath||b.name,undefined,{numeric:true,sensitivity:'base'}))}
function clearAll(){resetDifferenceGain();$('difference-gain').value=0;clearMonitor();if(engine instanceof StreamCompareEngine)engine.onChange=()=>{};engine.pause();for(const t of [...engine.tracks])engine.remove(t.id);if(engine instanceof StreamCompareEngine){engine.master.disconnect();engine=new CompareEngine(ctx);engine.setChannelFocus($('channel-focus').value);engine.master.gain.value=Number($('volume').value)/100}tracks.replaceChildren();memory=0;referenceId=null;winnerId=null;showHidden=false;$('difference').checked=false;$('difference-part').value='exact';engine.setDifference(null);engine.setLoop(true,0,null);setMarkers([]);$('demo').disabled=false;status('No tracks loaded.');sync()}
async function loadFolder(files){
 if(busy)return;const list=sortMedia(files);if(!list.length){status('No supported audio or video files in this folder.');return}
 busy=true;sync();const meta=files.find(f=>f.name.toLowerCase()==='manifest.json');let manifest=null;
 if(meta){try{manifest=JSON.parse(await meta.text())}catch{status('Invalid manifest; loading by filename.')}}
 busy=false;if(manifest?.streaming){await loadCollection(manifest);return}clearAll();await loadFiles(list,manifest);
 if(Array.isArray(manifest?.markers))setMarkers(manifest.markers);
 const original=engine.tracks.find(t=>/(?:^|[\W_])original(?:$|[\W_])/i.test(t.label));if(original){referenceId=original.id;choose(original.id)}sync();status('Folder ready: '+(list[0].webkitRelativePath.split('/')[0]||'local files')+'. '+$('status').textContent);
}
async function loadFiles(list,manifest=null){
 if(busy)return;if(engine instanceof StreamCompareEngine){status('Clear the full collection before adding ordinary files.');return}busy=true;sync();const errors=[];
 try{for(const file of list){status('Decoding '+file.name+' …');try{const m=Array.isArray(manifest?.tracks)?manifest.tracks.find(x=>x.file===file.name||x.file===file.webkitRelativePath):null;admit(await decodeFile(file),file.webkitRelativePath||file.name,m?.label||file.name,m?.offset||0,m?.db||0)}catch(e){errors.push(file.name+': '+e.message)}}}
 finally{busy=false;sync();status(engine.tracks.length+' tracks loaded. '+(errors.length?'\n'+errors.join('\n'):''))}
}
async function loadCollection(selectedManifest=null){
 if(busy)return;
 busy=true;sync();
 try{
  const m=await collectionManifest();if(selectedManifest&&JSON.stringify(selectedManifest.tracks.map(x=>x.file))!==JSON.stringify(m.tracks.map(x=>x.file)))throw new Error('Start the local server with --collection pointing to this folder');
  busy=false;clearAll();busy=true;
  engine.master.disconnect();engine=new StreamCompareEngine(ctx,()=>sync());engine.setChannelFocus($('channel-focus').value);
  engine.master.gain.value=Number($('volume').value)/100;
  for(const {item,i} of m.tracks.map((item,i)=>({item,i})).sort((a,b)=>a.item.file.localeCompare(b.item.file,undefined,{numeric:true}))){
   if(!Number.isInteger(item.frames)||item.frames<=0||!Array.isArray(item.peaks)||!item.peaks.length)throw new Error('Collection needs valid duration and overview metadata');
   const t=engine.addRemote(String(++counter),item,remoteTrack(i,item.file));
   const owner=engine;t.readWindow=(start,end)=>owner.window(t,start,end);
   addRow(t,item.file,item.label||item.file);if(Number.isFinite(item.processingGainDb))t.row.querySelector('b').title=item.file+' · clipping protection '+item.processingGainDb.toFixed(3)+' dB';
  }
  setMarkers(m.markers);const original=engine.tracks.find(t=>/(?:^|[\W_])original(?:$|[\W_])/i.test(t.label));
  if(original){referenceId=original.id;choose(original.id)}
  status(engine.tracks.length+' full recordings'+(m.expectedTracks>engine.tracks.length?' (of '+m.expectedTracks+', remaining processing)':'')+'. On-demand synchronized audio; no full PCM preload.');
 }catch(e){status('Full recordings unavailable: '+e.message)}
 finally{busy=false;sync()}
}
function setMarkers(items){markers=(items||[]).filter(m=>m&&Number.isFinite(m.time)&&m.time>=0&&m.time<engine.duration).sort((a,b)=>a.time-b.time);$('markers').replaceChildren();$('loop-dividers').replaceChildren();for(const [i,m] of markers.entries()){const end=clamp(Number.isFinite(m.end)?m.end:(markers[i+1]?.time??engine.duration),m.time,engine.duration);if(end-m.time<.05)continue;const b=document.createElement('button');b.textContent=m.label+' · '+fmt(m.time)+'–'+fmt(end);b.dataset.start=m.time;b.dataset.end=end;b.onclick=()=>applyRange(m.time,end,true);$('markers').append(b);if(m.time>0){const line=document.createElement('i');line.style.left=100*m.time/(engine.duration||1)+'%';line.title=m.label;$('loop-dividers').append(line)}if(end<engine.duration-.001&&!markers.some(x=>Math.abs(x.time-end)<.001)){const line=document.createElement('i');line.className='marker-end';line.style.left=100*end/(engine.duration||1)+'%';line.title=m.label+' end';$('loop-dividers').append(line)}}}
async function loadDemo(){
 if(busy)return;if(engine.tracks.length)clearAll();busy=true;sync();$('demo').disabled=true;const errors=[];
 try{const r=await fetch('demo/manifest.json');if(!r.ok)throw new Error('Demo files not present');const manifest=await r.json();
 for(const [i,item] of manifest.tracks.entries()){status('Loading demo '+(i+1)+' / '+manifest.tracks.length+' …');try{const f=await fetch('demo/'+encodeURIComponent(item.file));if(!f.ok)throw new Error('File missing');admit(await ctx.decodeAudioData(await f.arrayBuffer()),item.file,item.label||labels[i]||item.file,item.offset||0,item.db||0)}catch(e){errors.push(item.file+': '+e.message)}}
 setMarkers(manifest.markers);
 }catch(e){errors.push(e.message)}
 finally{busy=false;sync();status(engine.tracks.length+' tracks loaded. '+(errors.length?'\n'+errors.join('\n'):'Demo ready.'))}
}
async function toggle(){if(!engine.tracks.length||busy)return;if(engine.playing||engine.loading)engine.pause();else{await ctx.resume();void engine.start()}sync()}
$('play').onclick=toggle;$('back').onclick=()=>{engine.seek(engine.time-5);sync()};$('forward').onclick=()=>{engine.seek(engine.time+5);sync()};
$('channel-focus').onchange=e=>{engine.setChannelFocus(e.target.value);sync()};
$('stereo').onclick=()=>{engine.setMode('stereo');sync()};$('split').onclick=()=>{engine.setMode('split');sync()};$('swap').onclick=()=>{engine.swap();sync()};
$('volume').oninput=e=>engine.setVolume(Number(e.target.value)/100);
seek.onpointerdown=()=>dragging=true;seek.oninput=e=>{if(dragging){$('time').textContent=fmt(Number(e.target.value))+' / '+fmt(engine.duration)}else{engine.seek(Number(e.target.value));sync()}};
seek.onchange=e=>{dragging=false;engine.seek(Number(e.target.value));sync()};seek.onpointercancel=()=>{dragging=false;sync()};
$('files').onchange=e=>{const list=sortMedia(Array.from(e.target.files));e.target.value='';loadFiles(list)};
$('folder').onchange=e=>{const list=Array.from(e.target.files);e.target.value='';loadFolder(list)};
const drop=$('drop');for(const event of ['dragover','dragenter'])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add('drag')});drop.addEventListener('dragleave',()=>drop.classList.remove('drag'));drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('drag');loadFiles(Array.from(e.dataTransfer.files))});
$('demo').onclick=loadDemo;$('collection').onclick=()=>loadCollection();
$('clear').onclick=clearAll;
window.addEventListener('keydown',e=>{
 if(e.target.matches('input,select,textarea')||e.target.isContentEditable||e.ctrlKey||e.metaKey||e.repeat)return;
 if(e.code==='Space'){e.preventDefault();toggle()}
 else if(/^Digit[1-9]$/.test(e.code)){const t=engine.tracks[Number(e.code.slice(-1))-1];if(t){e.preventDefault();choose(t.id,e.shiftKey?'left':e.altKey?'right':'stereo')}}
 else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();engine.seek(engine.time+(e.key==='ArrowLeft'?-2:2));sync()}
 else if(e.key.toLowerCase()==='s'){engine.swap();sync()}
});
// Scroll keyboard focus and programmatic track positioning below the pinned monitor.
const dock=document.querySelector('.monitor-dock');const updateScrollPadding=()=>{const r=getComputedStyle(dock).display==='contents'?$('detail').getBoundingClientRect():dock.getBoundingClientRect();document.documentElement.style.scrollPaddingTop=Math.min(r.height,innerHeight*.8)+'px'};
if(typeof ResizeObserver!=='undefined'){const ro=new ResizeObserver(updateScrollPadding);ro.observe($('detail'));ro.observe(dock);ro.observe($('difference-gain'))}window.addEventListener('resize',updateScrollPadding);
let lastDraw=0;function frame(ts){if(engine.tick())sync();if(engine.playing&&!dragging){seek.value=engine.time;$('time').textContent=fmt(engine.time)+' / '+fmt(engine.duration)}if(ts-lastDraw>50){engine.tracks.forEach(draw);const ref=refTrack();if(ref)drawWave($('loop-wave'),ref,null,engine.duration,engine.time,0,engine.duration,markers);drawDetail();lastDraw=ts}requestAnimationFrame(frame)}requestAnimationFrame(frame);
const params=new URLSearchParams(location.search),focus=params.get('channel');if(['stereo','mono','left','right'].includes(focus)){$('channel-focus').value=focus;engine.setChannelFocus(focus)}sync();if(params.get('collection')==='1')loadCollection();else loadDemo();
