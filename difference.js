// STFT partition of the aligned, signed residual, not source separation.
// Each time/frequency bin goes to whichever recording has greater magnitude.
// Complementary channels reconstruct the exact residual (added - reduced).
const N=1024,HOP=256,WIN=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/N));
const REV=Uint16Array.from({length:N},(_,i)=>{let r=0;for(let k=0;k<10;k++){r=(r<<1)|(i&1);i>>=1}return r});
const COS=Float64Array.from({length:N/2},(_,i)=>Math.cos(2*Math.PI*i/N)),SIN=Float64Array.from({length:N/2},(_,i)=>Math.sin(2*Math.PI*i/N));
function fft(r,i,inverse=false){
 for(let a=0;a<N;a++){const b=REV[a];if(b>a){[r[a],r[b]]=[r[b],r[a]];[i[a],i[b]]=[i[b],i[a]]}}
 for(let s=2;s<=N;s*=2){const h=s/2,step=N/s;for(let a=0;a<N;a+=s)for(let j=0;j<h;j++){
  const u=a+j,v=u+h,k=j*step,c=COS[k],sn=(inverse?1:-1)*SIN[k],tr=c*r[v]-sn*i[v],ti=c*i[v]+sn*r[v];
  r[v]=r[u]-tr;i[v]=i[u]-ti;r[u]+=tr;i[u]+=ti;
 }}
 if(inverse)for(let k=0;k<N;k++){r[k]/=N;i[k]/=N}
}
export function splitResidual(actual,reference){
 const len=actual.length,added=new Float32Array(len),weight=new Float32Array(len),xr=new Float64Array(N),xi=new Float64Array(N),yr=new Float64Array(N),yi=new Float64Array(N);
 for(let pos=-N+HOP;pos<len;pos+=HOP){
  for(let k=0;k<N;k++){const i=pos+k;xr[k]=(actual[i]||0)*WIN[k];yr[k]=(reference[i]||0)*WIN[k];xi[k]=yi[k]=0}
  fft(xr,xi);fft(yr,yi);
  for(let k=0;k<=N/2;k++){
   const keep=xr[k]*xr[k]+xi[k]*xi[k]>=yr[k]*yr[k]+yi[k]*yi[k];
   const r=keep?xr[k]-yr[k]:0,i=keep?xi[k]-yi[k]:0;
   xr[k]=r;xi[k]=i;if(k>0&&k<N/2){xr[N-k]=r;xi[N-k]=-i}
  }
  fft(xr,xi,true);
  for(let k=0;k<N;k++){const i=pos+k;if(i>=0&&i<len){added[i]+=xr[k]*WIN[k];weight[i]+=WIN[k]*WIN[k]}}
 }
 const reduced=new Float32Array(len);
 for(let i=0;i<len;i++){added[i]/=weight[i]||1;reduced[i]=added[i]-actual[i]+reference[i]}
 return {added,reduced}
}
if(typeof self!=='undefined'&&typeof document==='undefined')self.onmessage=e=>{
 try{const result=e.data.channels.map(({actual,reference})=>splitResidual(actual,reference));
 self.postMessage(result,result.flatMap(x=>[x.added.buffer,x.reduced.buffer]))}catch(err){self.postMessage({error:err.message})}
};

// Build an aligned, level-adjusted channel for exact residual measurement and STFT partition.
export function alignedChannel(t,start,frames,channel,mono,rate,focus='stereo'){
 const out=new Float32Array(frames),b=t.buffer,g=10**(t.db/20),left=b.getChannelData(0),right=b.numberOfChannels>1?b.getChannelData(1):left;
 if(focus==='left'||focus==='right'){channel=focus==='left'?0:1;mono=false}else if(focus==='mono')mono=true;
 const data=channel===0?left:right,base=(start+t.offset)*b.sampleRate,ratio=b.sampleRate/rate;
 for(let i=0;i<frames;i++){const at=base+i*ratio,k=Math.floor(at),z=at-k;if(k>=0&&k<data.length){const x=mono?(left[k]+right[k])*.5:data[k],y=mono?((left[k+1]||0)+(right[k+1]||0))*.5:(data[k+1]||0);out[i]=(x*(1-z)+y*z)*g}}
 return out;
}
