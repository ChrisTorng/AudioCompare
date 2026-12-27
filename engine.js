// Audio tracks share one AudioContext clock. Selection changes gains, never source positions.
export const clamp = (v,lo,hi) => Math.min(hi,Math.max(lo,v));
export const dbGain = db => Math.pow(10, db/20);
export function sourceSchedule(position, offset, length, when) {
  const p = position + offset;
  if (p >= length) return null;
  return {when:when+Math.max(0,-p), offset:Math.max(0,p)};
}
export function timelineLength(tracks) {
  return Math.max(0,...tracks.map(t=>t.buffer.duration-t.offset));
}
export function routeTargets(id, selection, mode, db=0) {
  const g=dbGain(db);
  return mode==='split' ? [0,id===selection.left?g:0,id===selection.right?g:0] :
                         [id===selection.stereo?g:0,0,0];
}
export class CompareEngine {
  constructor(ctx) {
    this.ctx=ctx; this.tracks=[]; this.playing=false;
    this.position=0; this.started=0; this.mode='stereo';
    this.selection={stereo:null,left:null,right:null};
    this.master=ctx.createGain(); this.master.gain.value=0.8;
    this.master.connect(ctx.destination);
  }
  get duration(){return timelineLength(this.tracks)}
  get time(){return clamp(this.playing?this.position+Math.max(0,this.ctx.currentTime-this.started):this.position,0,this.duration)}
  add(id,buffer,offset=0,db=0) {
    const direct=this.ctx.createGain(), mono=this.ctx.createGain(), left=this.ctx.createGain(), right=this.ctx.createGain();
    // Web Audio's explicit mono speaker interpretation folds stereo to (L+R)/2.
    mono.channelCount=1; mono.channelCountMode='explicit'; mono.channelInterpretation='speakers';
    const stereo=this.ctx.createChannelMerger(2);
    direct.connect(this.master); mono.connect(left); mono.connect(right);
    left.connect(stereo,0,0); right.connect(stereo,0,1); stereo.connect(this.master);
    const track={id,buffer,offset,db,direct,mono,left,right,stereo,source:null};
    for(const node of [direct,left,right]) node.gain.value=0;
    this.tracks.push(track);
    if(this.selection.stereo===null)this.selection.stereo=id;
    if(this.selection.left===null)this.selection.left=id;
    else if(this.selection.right===null)this.selection.right=id;
    if(this.playing)this.restart(this.time); else this.applyRoutes(0);
    return track;
  }
  remove(id) {
    const t=this.tracks.find(t=>t.id===id);if(!t)return;
    const was=this.playing, p=this.time; this.stopSources();
    this.tracks=this.tracks.filter(x=>x!==t);
    for(const n of [t.direct,t.mono,t.left,t.right,t.stereo])n.disconnect();
    for(const key of Object.keys(this.selection)){
      if(this.selection[key]===id)this.selection[key]=this.tracks[0]?.id??null;
    }
    this.position=clamp(p,0,this.duration);this.playing=false;
    if(was&&this.position<this.duration)this.start(this.position);else this.applyRoutes(0);
  }
  setMode(mode){this.mode=mode;this.applyRoutes()}
  select(role,id){if(!this.tracks.some(t=>t.id===id))return;this.selection[role]=id;this.applyRoutes()}
  swap(){[this.selection.left,this.selection.right]=[this.selection.right,this.selection.left];this.applyRoutes()}
  setVolume(v){this.master.gain.setTargetAtTime(clamp(v,0,1),this.ctx.currentTime,0.006)}
  setLevel(id,db){const t=this.tracks.find(t=>t.id===id);if(t){t.db=clamp(db,-24,12);this.applyRoutes()}}
  setOffset(id,offset){const t=this.tracks.find(t=>t.id===id);if(!t)return;const p=this.time;t.offset=clamp(offset,-60,60);if(this.playing)this.restart(p);else this.position=clamp(p,0,this.duration)}
  applyRoutes(ramp=0.008){
    const now=this.ctx.currentTime;
    for(const t of this.tracks){
      const values=routeTargets(t.id,this.selection,this.mode,t.db);
      [t.direct,t.left,t.right].forEach((node,i)=>{
        const p=node.gain;
        if(p.cancelAndHoldAtTime)p.cancelAndHoldAtTime(now);
        else {const current=p.value;p.cancelScheduledValues(now);p.setValueAtTime(current,now)}
        if(ramp>0)p.linearRampToValueAtTime(values[i],now+ramp);else p.setValueAtTime(values[i],now);
      });
    }
  }
  stopSources(){
    for(const t of this.tracks)if(t.source){
      try{t.source.stop()}catch{} t.source.disconnect();t.source=null;
    }
  }
  start(position=this.position){
    if(!this.tracks.length||this.duration<=0)return;
    this.stopSources();this.position=clamp(position,0,this.duration);
    if(this.position>=this.duration)this.position=0;
    this.started=this.ctx.currentTime+0.04;
    this.playing=true;this.applyRoutes(0);
    for(const t of this.tracks){
      const plan=sourceSchedule(this.position,t.offset,t.buffer.duration,this.started);
      if(!plan)continue;
      const source=this.ctx.createBufferSource();source.buffer=t.buffer;
      source.connect(t.direct);source.connect(t.mono);
      source.start(plan.when,plan.offset);t.source=source;
    }
  }
  pause(){this.position=this.time;this.playing=false;this.stopSources()}
  restart(p){this.stopSources();this.start(clamp(p,0,this.duration))}
  seek(p){p=clamp(p,0,this.duration);if(this.playing&&p<this.duration)this.restart(p);else{this.pause();this.position=p}}
  tick(){if(this.playing&&this.time>=this.duration){this.pause();this.position=this.duration;return true}return false}
}
