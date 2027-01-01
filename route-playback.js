/* Lightweight visual playback clock. No map mutation, external routes or storage. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PlacesRoutePlayback=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const MODES=new Set(['car','bus','train','walk','flight','boat']);
  const duration=km=>1000*(2.2+Math.min(4,Math.log1p(Math.max(0,Number(km)||0))*.55));
  function create({requestFrame,cancelFrame,onFrame,onState=()=>{},canContinue=()=>true}={}){
    if(typeof requestFrame!=='function'||typeof cancelFrame!=='function'||typeof onFrame!=='function')throw Error('Playback scheduler required.');
    let frame=0,status='idle',durations=[],index=0,elapsed=0,previous=null;
    const getState=()=>({status,index,progress:durations[index]?Math.min(1,elapsed/durations[index]):0});
    function cancel(){if(frame){cancelFrame(frame);frame=0;}}
    function state(next,notify=true){status=next;if(notify)onState(getState());}
    function output(){onFrame(getState());}
    function stop(notify=true){cancel();previous=null;durations=[];index=0;elapsed=0;state('idle',false);onFrame(null);if(notify)onState(getState());}
    function schedule(){if(!frame&&status==='playing')frame=requestFrame(tick);}
    function tick(now){
      frame=0;
      if(status!=='playing')return;
      if(!canContinue()){stop();return;}
      if(previous!==null){
        // Ignore long background stalls. This is visual playback, not a clock.
        elapsed+=Math.max(0,Math.min(100,now-previous));
        while(index<durations.length-1&&elapsed>=durations[index]){elapsed-=durations[index];index++;}
      }
      previous=now;
      if(elapsed>=durations[index]){
        elapsed=durations[index];output();state('complete');return;
      }
      output();schedule();
    }
    function play(legs){
      if(!canContinue())return false;
      if(status==='playing')return true;
      if(status==='paused'){previous=null;state('playing');schedule();return true;}
      if(!Array.isArray(legs)||!legs.length||legs.some(l=>!MODES.has(l?.mode)||!Number.isFinite(l.distanceKm)||l.distanceKm<0))return false;
      durations=legs.map(l=>duration(l.distanceKm));index=0;elapsed=0;previous=null;
      state('playing');output();schedule();return true;
    }
    function pause(){if(status!=='playing')return;cancel();previous=null;state('paused');}
    return {play,pause,stop,getState};
  }
  return {create,duration};
});
