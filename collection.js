import {RATE} from './stream-engine.js';
export async function collectionManifest(){
 const r=await fetch('/api/collection/manifest',{headers:{'X-AudioCompare':'1'}});if(!r.ok)throw new Error('No prepared full recording collection');
 const m=await r.json();if(!Array.isArray(m.tracks)||!m.tracks.length)throw new Error('Empty collection');return m;
}
export function remoteTrack(i,file=null){
 const identity='track='+i+(file?'&file='+encodeURIComponent(file):'');
 return {async read(start,frames){
  const r=await fetch('/api/collection/chunk?'+identity+'&start='+start+'&frames='+frames,{headers:{'X-AudioCompare':'1'}});
  if(!r.ok)throw new Error('Could not load track '+(i+1)+': '+r.status);
  const data=await r.arrayBuffer();return new Float32Array(data);
 },async spectrum(){const r=await fetch('/api/collection/spectrum?'+identity,{headers:{'X-AudioCompare':'1'}});if(!r.ok)throw new Error('Spectrum unavailable');return new Float32Array(await r.arrayBuffer())}};
}
