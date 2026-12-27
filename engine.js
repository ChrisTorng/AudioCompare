// One shared AudioContext clock. Native loops for complete regions; pre-scheduled
// segments for recordings with a silent gap or a shorter aligned time range.
export const clamp = (v,lo,hi) => Math.min(hi,Math.max(lo,v));
export const dbGain = db => Math.pow(10, db/20);
// -1 dBFS peak headroom; silence remains silent. Never normalize past the measured peak.
export const normalizedGain = peak => Number.isFinite(peak)&&peak>1e-8 ? dbGain(-1)/peak : 1;
export const interpolateGain = (maxGain, fraction) => maxGain<1?maxGain:maxGain**clamp(fraction,0,1);
export function sourceSchedule(position, offset, length, when) {
  const p = position + offset;
  if (p >= length) return null;
  return {when:when+Math.max(0,-p), offset:Math.max(0,p)};
}
export function segmentSchedule(start,end,offset,length,when) {
  const a=Math.max(start,-offset),b=Math.min(end,length-offset);
  return b>a ? {when:when+a-start,offset:a+offset,duration:b-a}:null;
}
export function timelineLength(tracks) {
  return Math.max(0,...tracks.map(t=>t.buffer.duration-t.offset));
}
export function normalizeRange(start,end,duration) {
  const min=Math.min(.05,duration);
  const a=clamp(Number.isFinite(start)?start:0,0,Math.max(0,duration-min));
  const b=clamp(Number.isFinite(end)?end:duration,a+min,duration);
  return [a,b];
}
export function loopPosition(position,elapsed,start,end) {
  if(end<=start)return start;
  return start+((position-start+Math.max(0,elapsed))%(end-start)+(end-start))%(end-start);
}
export function routeTargets(id, selection, mode, db=0, differenceReference=null) {
  const g=dbGain(db), sub=id===differenceReference?1:0;
  return mode==='split' ? [0,((id===selection.left?1:0)-sub)*g,((id===selection.right?1:0)-sub)*g] :
                         [((id===selection.stereo?1:0)-sub)*g,0,0];
}
export class CompareEngine {
  constructor(ctx) {
    this.ctx=ctx;this.tracks=[];this.playing=false;this.position=0;this.started=0;
    this.mode='stereo';this.channelFocus='stereo';this.differenceReference=null;this.monitor=null;this.selection={stereo:null,left:null,right:null};
    this.loopEnabled=true;this.loopStart=0;this.loopEnd=null;this.timer=null;this.partial=[];
    this.master=ctx.createGain();this.master.gain.value=.8;this.master.connect(ctx.destination);
    this.differenceBus=ctx.createGain();this.differenceBus.connect(this.master);
  }
  get duration(){return timelineLength(this.tracks)}
  get range(){return normalizeRange(this.loopStart,this.loopEnd??this.duration,this.duration)}
  get time(){
    if(!this.playing)return clamp(this.position,0,this.duration);
    const elapsed=Math.max(0,this.ctx.currentTime-this.started);
    if(this.loopEnabled){const [a,b]=this.range;return loopPosition(this.position,elapsed,a,b)}
    return clamp(this.position+elapsed,0,this.duration);
  }
  add(id,buffer,offset=0,db=0) {
    const direct=this.ctx.createGain(),mono=this.ctx.createGain(),left=this.ctx.createGain(),right=this.ctx.createGain();
    const input=this.ctx.createGain(),stereoInput=this.ctx.createGain(),mixInput=this.ctx.createGain(),lInput=this.ctx.createGain(),rInput=this.ctx.createGain(),focusBus=this.ctx.createGain(),monoDirect=this.ctx.createGain(),splitter=this.ctx.createChannelSplitter(2);
    input.channelCount=2;input.channelCountMode='explicit';input.channelInterpretation='speakers';
    for(const node of [mixInput,focusBus]){node.channelCount=1;node.channelCountMode='explicit';node.channelInterpretation='speakers'}
    input.connect(stereoInput);stereoInput.connect(direct);input.connect(mixInput);mixInput.connect(focusBus);input.connect(splitter);splitter.connect(lInput,0);splitter.connect(rInput,1);lInput.connect(focusBus);rInput.connect(focusBus);focusBus.connect(mono);focusBus.connect(monoDirect);monoDirect.connect(direct);
    mono.channelCount=1;mono.channelCountMode='explicit';mono.channelInterpretation='speakers';
    const stereo=this.ctx.createChannelMerger(2);
    direct.connect(this.differenceBus);mono.connect(left);mono.connect(right);
    left.connect(stereo,0,0);right.connect(stereo,0,1);stereo.connect(this.differenceBus);
    const t={id,buffer,offset,db,direct,mono,left,right,stereo,input,stereoInput,mixInput,lInput,rInput,focusBus,monoDirect,splitter,focus:this.channelFocus,sources:new Set()};
    this.applyFocus(t,0);
    for(const n of [direct,left,right])n.gain.value=0;
    this.setDifferenceGain(1);const p=this.time;this.tracks.push(t);
    if(this.selection.stereo===null)this.selection={stereo:id,left:id,right:id};
    if(this.playing)this.restart(p);else this.applyRoutes(0);
    return t;
  }
  remove(id) {
    const t=this.tracks.find(t=>t.id===id);if(!t)return;
    this.setDifferenceGain(1);const was=this.playing,p=this.time;this.stopSources();
    this.tracks=this.tracks.filter(x=>x!==t);if(this.differenceReference===id)this.differenceReference=null;
    for(const n of [t.direct,t.mono,t.left,t.right,t.stereo,t.input,t.stereoInput,t.mixInput,t.lInput,t.rInput,t.focusBus,t.monoDirect,t.splitter])n?.disconnect();
    for(const key of Object.keys(this.selection))if(this.selection[key]===id)this.selection[key]=this.tracks[0]?.id??null;
    this.position=clamp(p,0,this.duration);this.playing=false;
    if(!this.tracks.length){this.loopStart=0;this.loopEnd=null}
    if(was&&this.duration>0)this.start(this.position);else this.applyRoutes(0);
  }
  applyFocus(t,ramp=.008){
    const f=this.channelFocus; t.focus=f;
    const values=[f==='stereo'?1:0,['stereo','mono'].includes(f)?1:0,f==='left'?1:0,f==='right'?1:0,f==='stereo'?0:1];
    [t.stereoInput,t.mixInput,t.lInput,t.rInput,t.monoDirect].forEach((n,i)=>{if(!n)return;const p=n.gain,now=this.ctx.currentTime;p.cancelScheduledValues(now);if(ramp)p.setTargetAtTime(values[i],now,.003);else p.setValueAtTime(values[i],now)})
  }
  setChannelFocus(f){if(!['stereo','mono','left','right'].includes(f))return;this.setDifferenceGain(1);this.channelFocus=f;for(const t of this.tracks)this.applyFocus(t)}
  setMode(mode){
    if(mode!==this.mode)this.setDifferenceGain(1);
    if(mode==='split'&&this.mode==='stereo')this.selection.left=this.selection.right=this.selection.stereo;
    this.mode=mode;this.applyRoutes();
  }
  select(role,id){
    if(!this.tracks.some(t=>t.id===id))return;
    this.setDifferenceGain(1);
    if(role==='stereo')this.selection={stereo:id,left:id,right:id};
    else this.selection[role]=id;
    this.applyRoutes();
  }
  swap(){this.setDifferenceGain(1);[this.selection.left,this.selection.right]=[this.selection.right,this.selection.left];this.applyRoutes()}
  setMonitor(buffer=null,offset=0){
    if(!buffer&&!this.monitor)return;
    this.setDifferenceGain(1);const playing=this.playing,position=this.time;this.stopSources();
    if(this.monitor){this.monitor.direct.disconnect();this.monitor.mono.disconnect();this.monitor=null}
    if(buffer){const direct=this.ctx.createGain(),mono=this.ctx.createGain();direct.connect(this.differenceBus);this.monitor={buffer,offset,direct,mono,sources:new Set()}}
    if(playing)this.restart(position);else this.applyRoutes(0);
  }
  setDifference(referenceId=null){this.setDifferenceGain(1);this.differenceReference=this.tracks.some(t=>t.id===referenceId)?referenceId:null;this.applyRoutes()}
  setDifferenceGain(g=1){const p=this.differenceBus.gain;const now=this.ctx.currentTime;p.cancelScheduledValues(now);p.setValueAtTime(g,now)}
  setVolume(v){this.master.gain.setTargetAtTime(clamp(v,0,1),this.ctx.currentTime,.006)}
  setLevel(id,db){const t=this.tracks.find(t=>t.id===id);if(t){this.setDifferenceGain(1);t.db=clamp(db,-24,12);this.applyRoutes()}}
  setOffset(id,offset){const t=this.tracks.find(t=>t.id===id);if(!t)return;this.setDifferenceGain(1);const p=this.time;t.offset=clamp(offset,-60,60);if(this.playing)this.restart(p);else this.position=clamp(p,0,this.duration)}
  setLoop(enabled,start=this.loopStart,end=this.loopEnd,goStart=false) {
    this.setDifferenceGain(1);const p=this.time,was=this.playing;
    this.loopEnabled=enabled;[this.loopStart,this.loopEnd]=normalizeRange(start,end??this.duration,this.duration);
    if(end===null)this.loopEnd=null;
    const [a,b]=this.range;
    const next=enabled&&(goStart||p<a||p>=b)?a:clamp(p,0,this.duration);
    if(was)this.restart(next);else this.position=next;
  }
  applyRoutes(ramp=.008){
    const now=this.ctx.currentTime;
    for(const t of this.tracks){
      const values=this.monitor?[0,0,0]:routeTargets(t.id,this.selection,this.mode,t.db,this.differenceReference);
      [t.direct,t.left,t.right].forEach((node,i)=>{
        const p=node.gain;
        if(p.cancelAndHoldAtTime)p.cancelAndHoldAtTime(now);
        else{const current=p.value;p.cancelScheduledValues(now);p.setValueAtTime(current,now)}
        if(ramp>0)p.linearRampToValueAtTime(values[i],now+ramp);else p.setValueAtTime(values[i],now);
      });
    }
  }
  newSource(t){
    const s=this.ctx.createBufferSource();s.buffer=t.buffer;if(t.input)s.connect(t.input);else{s.connect(t.direct);s.connect(t.mono)}t.sources.add(s);
    s.onended=()=>{s.disconnect();t.sources.delete(s)};return s;
  }
  scheduleSegment(t,start,end,when){
    const plan=segmentSchedule(start,end,t.offset,t.buffer.duration,when);if(!plan)return;
    this.newSource(t).start(plan.when,plan.offset,plan.duration);
  }
  queuePartial(){
    if(!this.playing)return;
    const now=this.ctx.currentTime,horizon=now+3;
    for(const item of this.partial){
      const {t,a,b}=item,span=b-a;
      if(item.next+span<=now)item.next+=Math.floor((now-item.next)/span)*span;
      while(item.next<horizon){
        const delay=Math.max(0,now-item.next);
        if(delay<span)this.scheduleSegment(t,a+delay,b,item.next+delay);
        item.next+=span;
      }
    }
  }
  stopSources(){
    if(this.timer!==null){clearInterval(this.timer);this.timer=null}this.partial=[];
    for(const t of [...this.tracks,...(this.monitor?[this.monitor]:[])])for(const s of t.sources){try{s.stop()}catch{}s.disconnect();t.sources.delete(s)}
  }
  start(position=this.position){
    if(!this.tracks.length||this.duration<=0)return;
    this.stopSources();
    const [a,b]=this.range;
    this.position=clamp(position,0,this.duration);
    if(this.loopEnabled&&(this.position<a||this.position>=b))this.position=a;
    else if(!this.loopEnabled&&this.position>=this.duration)this.position=0;
    this.started=this.ctx.currentTime+.04;this.playing=true;this.applyRoutes(0);
    for(const t of [...this.tracks,...(this.monitor?[this.monitor]:[])]){
      if(this.loopEnabled){
        // All timings here refer to the same timeline, not each track's individual length.
        if(a+t.offset>=0&&b+t.offset<=t.buffer.duration+1e-7){
          const s=this.newSource(t);s.loop=true;s.loopStart=a+t.offset;s.loopEnd=Math.min(b+t.offset,t.buffer.duration);
          s.start(this.started,this.position+t.offset);
        }else if(segmentSchedule(a,b,t.offset,t.buffer.duration,0)){
          this.scheduleSegment(t,this.position,b,this.started);
          this.partial.push({t,a,b,next:this.started+b-this.position});
        }
      }else{
        this.scheduleSegment(t,this.position,this.duration,this.started);
      }
    }
    if(this.partial.length){this.queuePartial();this.timer=setInterval(()=>this.queuePartial(),150)}
  }
  pause(){this.position=this.time;this.playing=false;this.stopSources()}
  restart(p){this.stopSources();this.start(clamp(p,0,this.duration))}
  seek(p){
    p=clamp(p,0,this.duration);
    if(this.loopEnabled){const [a,b]=this.range;p=clamp(p,a,Math.max(a,b-.0001))}
    if(this.playing&&(this.loopEnabled||p<this.duration))this.restart(p);else{this.pause();this.position=p}
  }
  tick(){if(this.playing&&!this.loopEnabled&&this.time>=this.duration){this.pause();this.position=this.duration;return true}return false}
}
