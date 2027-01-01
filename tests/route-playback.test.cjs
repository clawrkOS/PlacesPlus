const test=require('node:test'),assert=require('node:assert/strict'),playback=require('../route-playback.js');
function fixture(){
 let next=0,time=0,enabled=true;const frames=new Map(),samples=[],states=[];
 const player=playback.create({requestFrame:fn=>{const id=++next;frames.set(id,fn);return id;},cancelFrame:id=>frames.delete(id),onFrame:v=>samples.push(v),onState:v=>states.push(v.status),canContinue:()=>enabled});
 const tick=(delta=16)=>{time+=delta;const batch=[...frames];frames.clear();batch.forEach(([,fn])=>fn(time));};
 return {player,frames,samples,states,tick,disable:()=>{enabled=false}};
}
test('requires full valid transport geometry and has no idle animation',()=>{
 const f=fixture();assert.equal(f.player.play([{mode:null,distanceKm:3}]),false);assert.equal(f.player.play([{mode:'flight',distanceKm:NaN}]),false);
 assert.equal(f.frames.size,0);assert.equal(f.player.getState().status,'idle');
});
test('play pause resume never advances when paused; stop hides marker and cancels scheduler',()=>{
 const f=fixture();assert.equal(f.player.play([{mode:'car',distanceKm:5}]),true);f.tick();for(let i=0;i<30;i++)f.tick();
 const t=f.player.getState().progress;assert(t>0);
 f.player.pause();assert.equal(f.frames.size,0);f.tick(30000);assert.equal(f.player.getState().progress,t);
 f.player.play();f.tick();assert.equal(f.player.getState().progress,t);f.tick();assert(f.player.getState().progress>t);
 f.player.stop();assert.equal(f.frames.size,0);assert.equal(f.samples.at(-1),null);
});
test('advances through each route leg and stops at completion',()=>{
 const f=fixture();f.player.play([{mode:'car',distanceKm:3},{mode:'flight',distanceKm:9000}]);
 for(let i=0;i<1000&&f.frames.size;i++)f.tick();
 assert.equal(f.player.getState().status,'complete');assert.equal(f.player.getState().index,1);assert.equal(f.player.getState().progress,1);assert.equal(f.frames.size,0);
 assert(f.samples.some(x=>x?.index===0&&x.progress>.3));assert(f.samples.some(x=>x?.index===1&&x.progress>.3));
});
test('stale account or reduced motion eligibility cancels playback on next tick',()=>{
 const f=fixture();f.player.play([{mode:'boat',distanceKm:5}]);f.tick();f.disable();f.tick();
 assert.equal(f.frames.size,0);assert.equal(f.samples.at(-1),null);assert.equal(f.player.getState().status,'idle');
});
test('a long animation stall cannot jump far ahead',()=>{
 const f=fixture();f.player.play([{mode:'walk',distanceKm:1}]);f.tick();f.tick(10000);
 assert(f.player.getState().progress<.05);
});
