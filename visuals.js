import {clamp,dbGain} from './engine.js';
const BINS=1800;
const POS='#f0a346',NEG='#72b9ff',COMMON='#e3e8ed',BG='#080a10';
// A shared, non-normalized amplitude scale; max absolute stereo excursion per bin.
export function makePeaks(buffer,bins=BINS){
  const c=buffer.getChannelData(0),d=buffer.numberOfChannels>1?buffer.getChannelData(1):c,a=new Float32Array(bins);
  for(let i=0;i<bins;i++){
    let peak=0;const from=Math.floor(i*c.length/bins),to=Math.max(from+1,Math.floor((i+1)*c.length/bins));
    const stride=Math.max(1,Math.floor((to-from)/1800));
    for(let k=from;k<Math.min(to,c.length);k+=stride)peak=Math.max(peak,Math.abs(c[k]),Math.abs(d[k]));
    a[i]=peak;
  }return a;
}
export function peakAt(track,start,end){
  if(!track||!track.peaks||end+track.offset<=0||start+track.offset>=(track.logicalDuration??track.buffer.duration))return 0;
  const n=track.peaks.length,d=track.logicalDuration??track.buffer.duration;
  // When zoomed closer than one cached bin, measure the actual source samples.
  if(end-start<d/n&&(!track.virtual||(track.detailWindow&&start>=track.detailWindow.start&&end<=track.detailWindow.end))){
    const b=track.virtual?track.detailWindow.buffer:track.buffer,l=b.getChannelData(0),r=b.numberOfChannels>1?b.getChannelData(1):l,offset=track.virtual?-track.detailWindow.start:track.offset;
    const a=clamp(Math.floor((start+offset)*b.sampleRate),0,l.length),z=clamp(Math.ceil((end+offset)*b.sampleRate),a,l.length);
    let v=0;for(let i=a;i<z;i++){const peak=track.focus==='left'?Math.abs(l[i]):track.focus==='right'?Math.abs(r[i]):track.focus==='mono'?Math.abs((l[i]+r[i])*.5):Math.max(Math.abs(l[i]),Math.abs(r[i]));v=Math.max(v,peak)}return v*dbGain(track.db);
  }
  const a=clamp(Math.floor((start+track.offset)/d*n),0,n-1),b=clamp(Math.ceil((end+track.offset)/d*n),a+1,n);
  let v=0;for(let i=a;i<b;i++)v=Math.max(v,track.peaks[i]);
  return v*dbGain(track.db);
}
export function waveBands(actual,reference){return {common:Math.min(actual,reference),added:Math.max(0,actual-reference),reduced:Math.max(0,reference-actual)}}
export function drawWave(canvas,t,reference,duration,position,start=0,end=duration,markers=[],differenceOnly=false){
  if(!canvas||!t)return;
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=window.devicePixelRatio||1;if(!w||!h||end<=start)return;
  const pw=Math.round(w*dpr),ph=Math.round(h*dpr);
  if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph}
  const key=[pw,ph,start,end,differenceOnly,t.id,t.offset,t.db,reference?.id,reference?.offset,reference?.db,canvas.id==='detail-wave'?t.detailWindow?.key:'',canvas.id==='detail-wave'?reference?.detailWindow?.key:'',canvas.id==='detail-wave'?t.focus:'',canvas.id==='detail-wave'?reference?.focus:'',markers.map(m=>m.time+':'+m.end).join(',')].join('|');
  if(canvas._waveKey!==key){
    const bg=document.createElement('canvas');bg.width=pw;bg.height=ph;
    const g=bg.getContext('2d');g.fillStyle=BG;g.fillRect(0,0,pw,ph);
    for(let i=0;i<pw;i++){
      const from=start+i/pw*(end-start),to=start+(i+1)/pw*(end-start);
      const a=peakAt(t,from,to),b=reference?peakAt(reference,from,to):a;
      const bands=waveBands(a,b);
      if(differenceOnly){
        const mid=Math.floor(ph/2),scale=Math.max(0,mid-1);
        const added=Math.min(scale,bands.added*scale),removed=Math.min(ph-mid-1,bands.reduced*scale);
        if(added>0){g.fillStyle=POS;g.fillRect(i,mid-added,1,added)}
        if(removed>0){g.fillStyle=NEG;g.fillRect(i,mid+1,1,removed)}
      }else{
        const base=Math.min(ph,bands.common*(ph-1)),top=Math.min(ph,Math.max(a,b)*(ph-1));
        g.fillStyle=COMMON;g.fillRect(i,ph-base,1,base);
        if(top>base){g.fillStyle=bands.added>0?POS:NEG;g.fillRect(i,ph-top,1,top-base)}
      }
    }
    g.fillStyle='#46515f';g.fillRect(0,differenceOnly?Math.floor(ph/2):ph-1,pw,1);for(const m of markers){if(m.time>start&&m.time<end){g.fillStyle='#8ecee3';g.fillRect(Math.round((m.time-start)/(end-start)*pw),0,Math.max(1,2*dpr),ph)}if(m.end>start&&m.end<end&&!markers.some(x=>Math.abs(x.time-m.end)<.001)){g.fillStyle='#8ecee380';g.fillRect(Math.round((m.end-start)/(end-start)*pw),0,Math.max(1,dpr),ph)}}canvas._waveBg=bg;canvas._waveKey=key;canvas._cursor=null;
  }
  const x=Math.round(clamp((position-start)/(end-start),0,1)*(pw-1));if(canvas._cursor===x)return;
  const g=canvas.getContext('2d');g.drawImage(canvas._waveBg,0,0);g.fillStyle='#75e5d4';g.fillRect(x,0,Math.max(1,dpr),ph);canvas._cursor=x;
}
// Exact palette stops and contrast curve from the old music-player gen_visuals.py.
const STOPS=[[0,0,3],[30,16,68],[83,18,123],[187,55,84],[251,252,73]];
export function magma(value){
 let t=clamp(value,0,1)**.4;t=clamp(t>.85?.85+(t-.85)*1.6:t,0,1);
 const j=Math.min(3,Math.floor(t*4)),p=t*4-j;
 return STOPS[j].map((v,i)=>Math.round(v+(STOPS[j+1][i]-v)*p));
}
export function diffColor(delta,level){
  if(level<-85)return [0,0,3];
  const a=clamp(Math.abs(delta)/18,0,1)*clamp((level+85)/30,0,1);
  const color=delta>=0?[240,163,70]:[114,185,255];return color.map(v=>Math.round(v*a));
}
const N=2048,W=560,H=112,REV=new Uint16Array(N),WIN=new Float32Array(N),COS=new Float32Array(N/2),SIN=new Float32Array(N/2);
for(let i=0;i<N;i++){let n=i,r=0;for(let j=0;j<11;j++){r=(r<<1)|(n&1);n>>=1}REV[i]=r;WIN[i]=.5-.5*Math.cos(2*Math.PI*i/(N-1))}
for(let j=0;j<N/2;j++){COS[j]=Math.cos(-2*Math.PI*j/N);SIN[j]=Math.sin(-2*Math.PI*j/N)}
function fftAt(track,time,re,im){
 const b=track.buffer,sr=b.sampleRate,from=Math.round((time+track.offset)*sr-N/2);
 const l=b.getChannelData(0),r=b.numberOfChannels>1?b.getChannelData(1):l;
 for(let k=0;k<N;k++){const i=from+k,v=i>=0&&i<l.length?(track.focus==='left'?l[i]:track.focus==='right'?r[i]:(l[i]+r[i])*.5):0;re[REV[k]]=v*WIN[k];im[REV[k]]=0}
 for(let size=2;size<=N;size*=2){const half=size/2,step=N/size;for(let a=0;a<N;a+=size)for(let j=0;j<half;j++){
   const u=a+j,v=u+half,ci=j*step,tr=re[v]*COS[ci]-im[v]*SIN[ci],ti=re[v]*SIN[ci]+im[v]*COS[ci];
   re[v]=re[u]-tr;im[v]=im[u]-ti;re[u]+=tr;im[u]+=ti;
 }}
}
const mel=hz=>2595*Math.log10(1+hz/700),hz=m=>700*(10**(m/2595)-1);
// Fraction measured upward from bottom, matching the actual mel frequency bins.
export const melFraction=(frequency,maxHz=20000)=>clamp(mel(frequency)/mel(maxHz),0,1);
export const melFrequency=(fraction,maxHz=20000)=>hz(mel(maxHz)*clamp(fraction,0,1));
function bands(sr){
 const max=mel(Math.min(20000,sr/2)),edges=Array.from({length:H+1},(_,i)=>Math.round(hz(max*i/H)*N/sr));
 return edges.slice(0,-1).map((a,i)=>[clamp(a,0,N/2-1),clamp(Math.max(a+1,edges[i+1]),1,N/2)])
}
const cache=new WeakMap();
export async function spectrogram(track,duration,valid=()=>true,start=0,end=duration){
 if(track.virtual){
  if(end-start<=20){
   const b=await track.readWindow(start,end);if(!valid())return null;
   track.detailWindow={buffer:b,start,end,key:[start,end,track.offset].join(':')};
   return spectrogram({...track,virtual:false,buffer:b,offset:-start},duration,valid,start,end)
  }
  const raw=await (track.overviewSpectrum??=(track.remote.spectrum().catch(e=>{track.overviewSpectrum=null;throw e})));if(!valid())return null;
  const data=new Float32Array(W*H),d=track.logicalDuration;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const t=start+(x+.5)/W*(end-start)+track.offset,i=Math.floor(t/d*W);data[y*W+x]=(i<0||i>=W?-120:raw[y*W+i])+track.db}
  return data;
 }
 const key=[start,end,track.offset,track.db,track.focus].join('|'),cached=cache.get(track);if(cached?.key===key)return cached.data;
 const data=new Float32Array(W*H),re=new Float32Array(N),im=new Float32Array(N),ranges=bands(track.buffer.sampleRate);
 const scale=4/N;
 for(let x=0;x<W;x++){
   if(x%24===0){await new Promise(r=>setTimeout(r,0));if(!valid())return null}
   fftAt(track,start+(x+.5)/W*(end-start),re,im);
   for(let y=0;y<H;y++){
     const [a,b]=ranges[y];let max=0;for(let k=a;k<b;k++)max=Math.max(max,re[k]**2+im[k]**2);
     data[(H-1-y)*W+x]=Math.max(-120,10*Math.log10(max*scale*scale+1e-12)+track.db);
   }
 }
 cache.set(track,{key,data});return data;
}
export function paintSpec(canvas,data,other=null){
 canvas.width=W;canvas.height=H;
 const g=canvas.getContext('2d'),img=g.createImageData(W,H);
 for(let i=0;i<data.length;i++){
   const rgb=other?diffColor(data[i]-other[i],Math.max(data[i],other[i])):magma((data[i]+95)/80);
   img.data[i*4]=rgb[0];img.data[i*4+1]=rgb[1];img.data[i*4+2]=rgb[2];img.data[i*4+3]=255;
 }g.putImageData(img,0,0);
}
