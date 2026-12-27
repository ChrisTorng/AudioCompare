import test from 'node:test';import assert from 'node:assert/strict';import {sourceSchedule,timelineLength,routeTargets,dbGain} from '../engine.js';
test('common clock uses identical offsets for identically trimmed sources',()=>{assert.deepEqual(sourceSchedule(3,0,30,8),{offset:3,when:8});assert.deepEqual(sourceSchedule(3,0,30,8),sourceSchedule(3,0,30,8))});
test('positive offset skips leading sound; negative waits before start',()=>{assert.deepEqual(sourceSchedule(2,1,30,10),{offset:3,when:10});assert.deepEqual(sourceSchedule(2,-4,30,10),{offset:0,when:12});assert.equal(sourceSchedule(30,0,30,10),null)});
test('timeline incorporates signed offsets',()=>assert.equal(timelineLength([{buffer:{duration:10},offset:2},{buffer:{duration:12},offset:-3}]),15));
test('stereo listening changes gains only',()=>{const s={stereo:'a',left:'a',right:'b'};assert.deepEqual(routeTargets('a',s,'stereo'),[1,0,0]);assert.deepEqual(routeTargets('b',s,'stereo'),[0,0,0]);s.stereo='b';assert.deepEqual(routeTargets('b',s,'stereo'),[1,0,0])});
test('split routes each track independently, same source allowed in both ears',()=>{const s={stereo:'a',left:'a',right:'b'};assert.deepEqual(routeTargets('a',s,'split'),[0,1,0]);assert.deepEqual(routeTargets('b',s,'split'),[0,0,1]);s.right='a';assert.deepEqual(routeTargets('a',s,'split',-6),[0,dbGain(-6),dbGain(-6)])});

import {normalizeRange,loopPosition,segmentSchedule} from '../engine.js';
test('loop position wraps on shared clock and never grows outside segment',()=>{assert.deepEqual(normalizeRange(10,20,30),[10,20]);assert.equal(loopPosition(19,2,10,20),11);assert.equal(loopPosition(10,20,10,20),10)});
test('partial recording only schedules audible overlap on common timeline',()=>{assert.deepEqual(segmentSchedule(0,10,-2,5,100),{when:102,offset:0,duration:5});assert.deepEqual(segmentSchedule(0,10,2,5,100),{when:100,offset:2,duration:3});assert.equal(segmentSchedule(0,1,-2,5,100),null)});
import {waveBands,magma,diffColor} from '../visuals.js';
test('difference bands distinguish additions and reductions without normalization',()=>{assert.deepEqual(waveBands(.75,.5),{common:.5,added:.25,reduced:0});assert.deepEqual(waveBands(.25,.5),{common:.25,added:0,reduced:.25});assert.deepEqual(magma(0),[0,0,3]);assert.deepEqual(magma(1),[251,252,73]);assert.ok(diffColor(12,-30)[0]>diffColor(12,-30)[2]);assert.ok(diffColor(-12,-30)[2]>diffColor(-12,-30)[0])});

test('exact residual subtracts reference in stereo and each split ear',()=>{const s={stereo:'b',left:'a',right:'b'};assert.deepEqual(routeTargets('a',s,'stereo',0,'a'),[-1,0,0]);assert.deepEqual(routeTargets('b',s,'stereo',0,'a'),[1,0,0]);assert.deepEqual(routeTargets('a',s,'split',0,'a'),[0,0,-1]);assert.deepEqual(routeTargets('b',s,'split',0,'a'),[0,0,1])});
import {splitResidual} from '../difference.js';
test('added and removed dominant components reconstruct the signed residual',()=>{
 const n=8192,a=Float32Array.from({length:n},(_,i)=>.3*Math.sin(2*Math.PI*128*i/1024)),r=Float32Array.from({length:n},(_,i)=>.2*Math.sin(2*Math.PI*32*i/1024)),{added,reduced}=splitResidual(a,r);
 let ea=0,er=0,err=0;for(let i=1024;i<n-1024;i++){ea+=(added[i]-a[i])**2;er+=(reduced[i]-r[i])**2;err+=((added[i]-reduced[i])-(a[i]-r[i]))**2}
 assert(Math.sqrt(ea/(n-2048))<.0001);assert(Math.sqrt(er/(n-2048))<.0001);assert(err<1e-9);
 const same=splitResidual(a,a);assert(same.added.every(x=>x===0));assert(same.reduced.every(x=>x===0));
});

import {sourceWindow,nextBlock} from '../stream-engine.js';
test('streaming aligns exact source frames and pads offsets without moving timeline',()=>{
 assert.deepEqual(sourceWindow(2,3,.25,480000),{frames:48000,readStart:108000,readCount:48000,pad:0});
 assert.deepEqual(sourceWindow(0,1,-.25,480000),{frames:48000,readStart:0,readCount:36000,pad:12000});
 assert.deepEqual(sourceWindow(9.5,10.5,0,480000),{frames:48000,readStart:456000,readCount:24000,pad:0});
});
test('stream blocks wrap at exact loop endpoints and do not skip final short block',()=>{
 assert.deepEqual(nextBlock(5,25,true,2,10),{start:5,stop:15,next:15});
 assert.deepEqual(nextBlock(24,25,true,2,10),{start:24,stop:25,next:2});
 assert.deepEqual(nextBlock(24,25,false,0,10),{start:24,stop:25,next:null});
});

import {normalizedGain,interpolateGain} from '../engine.js';
import {melFraction,melFrequency} from '../visuals.js';
test('residual gain reaches -1dBFS, does not amplify silence or overload',()=>{
 const target=dbGain(-1),p=.014;
 assert.ok(Math.abs(p*normalizedGain(p)-target)<1e-10);
 assert.equal(interpolateGain(normalizedGain(p),0),1);
 assert.ok(interpolateGain(normalizedGain(p),.5)<normalizedGain(p));
 assert.ok(2*interpolateGain(normalizedGain(2),.5)<=target);
 assert.equal(normalizedGain(0),1);
});
test('mel frequency pointer and axis ticks use actual frequency mapping',()=>{
 for(const f of [0,1000,2000,4000,8000,12000,20000])assert.ok(Math.abs(f-melFrequency(melFraction(f)))<1e-8);
 assert.ok(melFraction(9000)>.77&&melFraction(9000)<.78);
});

import {alignedChannel} from '../difference.js';
import {drawWave} from '../visuals.js';
test('exact residual peak measurement uses aligned channel and shared source focus',()=>{
 const l=Float32Array.of(.1,.2,.3,.4),r=Float32Array.of(.5,.6,.7,.8);
 const x={db:0,offset:0,buffer:{sampleRate:4,numberOfChannels:2,getChannelData:i=>i===0?l:r}};
 assert.deepEqual(alignedChannel(x,0,4,0,false,4),l);
 assert.deepEqual(alignedChannel(x,0,4,0,true,4,'right'),r);
 assert.ok(Math.abs(alignedChannel(x,0,4,0,true,4)[0]-.3)<1e-7);
 assert.ok(Math.abs(alignedChannel({...x,offset:.25},0,1,0,false,4)[0]-.2)<1e-7);
});
test('signed peak graph paints no common envelope and puts positive above / negative below zero',()=>{
 const originalWindow=globalThis.window,originalDocument=globalThis.document,commands=[];
 const context=()=>({fillStyle:'',fillRect(x,y,w,h){commands.push({color:this.fillStyle,y,h})},drawImage(){}});
 const mockCanvas=()=>({clientWidth:4,clientHeight:40,width:4,height:40,getContext:context});
 globalThis.window={devicePixelRatio:1};globalThis.document={createElement:mockCanvas};
 try{
 const track=(id,peak)=>({id,virtual:true,logicalDuration:1,offset:0,db:0,peaks:Float32Array.of(peak)});
 const ref=track('a',.5);
 for(const [peak,color,above] of [[.75,'#f0a346',true],[.25,'#72b9ff',false],[.5,null,false]]){
  commands.length=0;drawWave(mockCanvas(),track('b',peak),ref,1,0,0,1,[],true);
  assert(!commands.some(x=>x.color==='#e3e8ed'));
  if(color){const c=commands.filter(x=>x.color===color);assert.equal(c.length,4);assert(c.every(x=>above?x.y+x.h<=20:x.y>=20))}
  else assert(!commands.some(x=>['#f0a346','#72b9ff'].includes(x.color)));
 }
 }finally{globalThis.window=originalWindow;globalThis.document=originalDocument}
});
