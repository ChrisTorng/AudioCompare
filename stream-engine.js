import {CompareEngine,clamp,normalizeRange} from './engine.js';
export const RATE=48000, BLOCK=10, SHORT=15;
export function sourceWindow(start,end,offset,sourceFrames,rate=RATE){
 const frames=Math.max(1,Math.round((end-start)*rate)),sourceStart=Math.round((start+offset)*rate);
 const readStart=Math.max(0,Math.min(sourceFrames,sourceStart)),readEnd=Math.max(readStart,Math.min(sourceFrames,sourceStart+frames));
 return {frames,readStart,readCount:readEnd-readStart,pad:Math.max(0,-sourceStart)};
}
export function nextBlock(start,end,loop,loopStart,span=BLOCK){
 const stop=Math.min(end,start+span),next=stop>=end-1e-7?(loop?loopStart:null):stop;
 return {start,stop,next};
}
export class StreamCompareEngine extends CompareEngine{
 constructor(ctx,onChange=()=>{}){super(ctx);this.onChange=onChange;this.loading=false;this.generation=0;this.streamTimer=null;this.pending=false;this.nextStart=null;this.nextWhen=0;this.streamError=''}
 get duration(){return Math.max(0,...this.tracks.map(t=>(t.logicalDuration??t.buffer.duration)-t.offset))}
 get blockSpan(){return Math.max(1,Math.min(BLOCK,Math.floor(192*1024*1024/(Math.max(1,this.tracks.length)*8*RATE*4))))}
 addRemote(id,meta,load){
  const t=super.add(id,this.ctx.createBuffer(2,1,RATE),meta.offset||0,meta.db||0);
  t.virtual=true;t.frames=meta.frames;t.logicalDuration=meta.frames/RATE;t.remote=load;t.windows=new Map();t.peaks=Float32Array.from(meta.peaks||[]);
  return t;
 }
 async window(t,a,b){
  const frames=Math.max(1,Math.round((b-a)*RATE)),p=sourceWindow(a,b,t.offset,t.virtual?t.frames:Math.round(t.buffer.duration*RATE));
  const key=[Math.round(a*RATE),frames,Math.round(t.offset*RATE)].join(':');
  if(t.virtual&&t.windows.has(key)){const v=t.windows.get(key);t.windows.delete(key);t.windows.set(key,v);return v}
  const work=(async()=>{
   const output=this.ctx.createBuffer(2,frames,RATE);
   if(!p.readCount)return output;
   if(t.virtual){
    const data=await t.remote.read(p.readStart,p.readCount);
    if(data.length!==p.readCount*2)throw new Error('Invalid PCM response');
    const l=output.getChannelData(0),r=output.getChannelData(1);for(let i=0;i<p.readCount;i++){l[p.pad+i]=data[i*2];r[p.pad+i]=data[i*2+1]}
   }else{
    for(let c=0;c<2;c++){
     const data=t.buffer.getChannelData(Math.min(c,t.buffer.numberOfChannels-1)),out=output.getChannelData(c),ratio=t.buffer.sampleRate/RATE;
     for(let i=0;i<p.readCount;i++){const j=(p.readStart+i)*ratio,k=Math.floor(j),f=j-k;out[p.pad+i]=(data[k]||0)*(1-f)+(data[k+1]||0)*f}
    }
   }return output;
  })();
  if(t.virtual){t.windows.set(key,work);while(t.windows.size>3)t.windows.delete(t.windows.keys().next().value);work.catch(()=>{if(t.windows.get(key)===work)t.windows.delete(key)})}
  return work;
 }
 async loadBlock(a,b){const list=[...this.tracks,...(this.monitor?[this.monitor]:[])];return Promise.all(list.map(async t=>({t,buffer:await this.window(t,a,b)})))}
 source(t,buffer){
  const s=this.ctx.createBufferSource();s.buffer=buffer;if(t.input)s.connect(t.input);else{s.connect(t.direct);s.connect(t.mono)}t.sources.add(s);
  s.onended=()=>{s.disconnect();t.sources.delete(s)};return s;
 }
 schedule(block,when,loop=false,offset=0){
  for(const {t,buffer} of block){const s=this.source(t,buffer);if(loop){s.loop=true;s.loopStart=0;s.loopEnd=buffer.duration}s.start(when,offset)}
 }
 stopSources(){this.generation++;this.loading=false;this.pending=false;this.nextStart=null;if(this.streamTimer!==null){clearInterval(this.streamTimer);this.streamTimer=null}super.stopSources()}
 async start(position=this.position){
  if(!this.tracks.length||this.duration<=0)return;
  this.stopSources();this.streamError='';this.playing=false;const token=this.generation;
  const [a,b]=this.range,end=this.loopEnabled?b:this.duration;
  this.position=clamp(position,0,this.duration);
  if(this.loopEnabled&&(this.position<a||this.position>=b))this.position=a;
  if(!this.loopEnabled&&this.position>=this.duration)this.position=0;
  const short=this.loopEnabled&&b-a<=SHORT&&(b-a)*Math.max(1,this.tracks.length)*8*RATE<=160*1024*1024,from=short?a:this.position;
  const first=nextBlock(from,end,this.loopEnabled,a,short?b-a:this.blockSpan);
  this.loading=true;this.onChange();
  try{
   const data=await this.loadBlock(first.start,first.stop);if(token!==this.generation)return;
   this.started=this.ctx.currentTime+.06;this.playing=true;this.loading=false;this.applyRoutes(0);
   this.schedule(data,this.started,short,short?this.position-a:0);
   if(!short){this.nextStart=first.next;this.nextWhen=this.started+first.stop-first.start;this.streamTimer=setInterval(()=>this.pump(token),200);void this.pump(token)}
   this.onChange();
  }catch(e){if(token===this.generation){this.stopSources();this.playing=false;this.streamError=e.message;this.onChange()}}
 }
 async pump(token){
  if(this.pending||!this.playing||token!==this.generation||this.nextStart===null||this.nextWhen>this.ctx.currentTime+18)return;
  this.pending=true;const start=this.nextStart,when=this.nextWhen,[a,b]=this.range;
  const plan=nextBlock(start,this.loopEnabled?b:this.duration,this.loopEnabled,a,this.blockSpan);
  try{
   const data=await this.loadBlock(plan.start,plan.stop);if(token!==this.generation)return;
   if(when<this.ctx.currentTime+.015){ // Recover at the same media position, never silently skip.
    super.stopSources();this.position=start;this.started=this.ctx.currentTime+.06;this.schedule(data,this.started);
    this.nextWhen=this.started+plan.stop-plan.start;
   }else{this.schedule(data,when);this.nextWhen=when+plan.stop-plan.start}
   this.nextStart=plan.next;this.pending=false;void this.pump(token);
  }catch(e){if(token===this.generation){this.position=start;this.stopSources();this.playing=false;this.streamError=e.message;this.onChange()}}
 }
 pause(){this.position=this.time;this.playing=false;this.stopSources();this.onChange()}
 restart(p){void this.start(clamp(p,0,this.duration))}
 seek(p){
  p=clamp(p,0,this.duration);if(this.loopEnabled){const [a,b]=this.range;p=clamp(p,a,Math.max(a,b-.0001))}
  if((this.playing||this.loading)&&(this.loopEnabled||p<this.duration))this.restart(p);else{this.pause();this.position=p}
 }
 setLoop(enabled,start=this.loopStart,end=this.loopEnd,goStart=false){
  this.setDifferenceGain(1);const p=this.time,was=this.playing||this.loading;this.loopEnabled=enabled;
  [this.loopStart,this.loopEnd]=normalizeRange(start,end??this.duration,this.duration);if(end===null)this.loopEnd=null;
  const [a,b]=this.range,next=enabled&&(goStart||p<a||p>=b)?a:clamp(p,0,this.duration);
  if(was)this.restart(next);else this.position=next;
 }
 setMonitor(buffer=null,offset=0){
  if(!buffer&&!this.monitor)return;
  this.setDifferenceGain(1);const playing=this.playing||this.loading,position=this.time;this.stopSources();
  if(this.monitor){this.monitor.direct.disconnect();this.monitor.mono.disconnect();this.monitor=null}
  if(buffer){const direct=this.ctx.createGain(),mono=this.ctx.createGain();direct.connect(this.differenceBus);this.monitor={buffer,offset,direct,mono,sources:new Set()}}
  if(playing)this.restart(position);else this.applyRoutes(0);
 }
 setOffset(id,offset){const t=this.tracks.find(x=>x.id===id);if(!t)return;this.setDifferenceGain(1);const p=this.time;t.offset=clamp(offset,-60,60);t.windows?.clear();t.detailWindow=null;if(this.playing||this.loading)this.restart(p);else this.position=clamp(p,0,this.duration)}
 remove(id){const pending=this.loading,p=this.time;super.remove(id);if(pending&&this.tracks.length)this.restart(p)}
}
