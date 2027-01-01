/* Owner-only planning synchronization. No travel_data or place_shares access. */
(function(root){
 'use strict';
 const SECTIONS=Object.freeze(['collections','inbox','trips','visits','mapViews']);
 const PREFIX='placesplus.planning-sync.v1';
 const MAX=524288;const MAXREV=Number.MAX_SAFE_INTEGER;
 const labels={collections:'Collections',inbox:'Inbox',trips:'Trips & trails',visits:'Visits',mapViews:'Saved map views'};
 const safeRev=(v,min=0)=>Number.isSafeInteger(v)&&v>=min&&v<=MAXREV;
 const clone=v=>JSON.parse(JSON.stringify(v));
 const json=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
 const same=(a,b)=>json(a)===json(b);
 const safeOwner=o=>typeof o==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(o);
 const unavailable=e=>['42P01','42883','PGRST202','PGRST205'].includes(e?.code);
 const conflictError=e=>e?.code==='40001'||String(e?.message||'').includes('PLANNING_CONFLICT');
 // Validate persisted schemas without rewriting records or dropping unknown fields.
 const id=v=>typeof v==='string'&&v.length>0&&v.length<=240;
 const name=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
 const timestamp=v=>Number.isFinite(v)&&v>=0;
 const ref=v=>v&&typeof v.country==='string'&&v.country.trim().length>0&&v.country.length<=240&&id(v.spotId);
 const refKey=v=>JSON.stringify([v.country,v.spotId]);
 const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===v;};
 const point=v=>v&&Number.isFinite(v.lat)&&v.lat>=-90&&v.lat<=90&&Number.isFinite(v.lng)&&v.lng>=-180&&v.lng<=180;
 const unique=(records,key)=>new Set(records.map(key)).size===records.length;
 function validateSection(section,records,validJson){
   if(typeof validJson!=='function'||!validJson(records))return false;
   if(section==='collections')return records.every(r=>id(r.id)&&name(r.name,48)&&Array.isArray(r.spotIds)&&r.spotIds.every(id)&&timestamp(r.createdAt)&&timestamp(r.updatedAt))&&unique(records,r=>r.id);
   if(section==='inbox')return records.every(r=>id(r.spotId)&&timestamp(r.createdAt))&&unique(records,r=>r.spotId);
   if(section==='visits')return records.every(r=>ref(r)&&date(r.visitedOn))&&unique(records,refKey);
   if(section==='mapViews')return records.every(r=>id(r.id)&&name(r.name,48)&&point(r)&&Number.isFinite(r.zoom)&&r.zoom>=0&&r.zoom<=25&&['light','dark','satellite'].includes(r.theme))&&unique(records,r=>r.id);
   if(section==='trips')return records.every(r=>id(r.id)&&name(r.name,80)&&Array.isArray(r.places)&&r.places.every(ref)&&unique(r.places,refKey)&&(!r.startDate||date(r.startDate))&&(!r.endDate||date(r.endDate))&&(!Object.hasOwn(r,'legs')||(Array.isArray(r.legs)&&r.legs.every(l=>l&&ref(l.from)&&ref(l.to)&&[null,'car','bus','train','walk','flight','boat'].includes(l.mode)&&(!Object.hasOwn(l,'waypoints')||Array.isArray(l.waypoints)&&l.waypoints.every(point))))))&&unique(records,r=>r.id);
   return false;
 }
 // Freeze the legacy import boundary before the signed-in editor is unlocked.
 // New sections created after this snapshot are ordinary account-sync changes.
 function prepareMigration({storage,store,owner}){
   if(!safeOwner(owner))return {ok:false,sections:SECTIONS.slice()};
   const key=PREFIX+'.'+owner+'.migration';
   function parse(raw){const value=JSON.parse(raw);if(value?.version!==1||!Array.isArray(value.sections)||value.sections.some(x=>!SECTIONS.includes(x)))throw Error('migration marker');return [...new Set(value.sections)];}
   try{
     const prior=storage.getItem(key);if(prior!==null)return {ok:true,sections:parse(prior)};
     const sections=SECTIONS.filter(section=>{
       if(storage.getItem(PREFIX+'.'+owner+'.'+section+'.cursor')!==null)return false;
       const row=store.read(section,owner);return !row?.ok||row.value.length>0;
     });
     const latest=storage.getItem(key);if(latest!==null)return {ok:true,sections:parse(latest)};
     storage.setItem(key,JSON.stringify({version:1,sections}));
     const recorded=storage.getItem(key);if(recorded===null)throw Error('migration marker not saved');
     // If two tabs initialize concurrently, block the union for this session.
     return {ok:true,sections:[...new Set([...sections,...parse(recorded)])]};
   }catch{return {ok:false,sections:SECTIONS.slice()};}
 }
 function create({store,getOwner,readRemote,saveRemote,storage,validate,canApplyRemote=()=>true,canMigrate=()=>true,onStatus=()=>{},onApplied=()=>{},schedule=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id)}){
  let owner=null,epoch=0,timer=null,running=false,queued=false,closed=false;
  let statuses={},conflicts=new Map();
  function state(){return SECTIONS.map(section=>({section,label:labels[section],...(statuses[section]||{state:'waiting'})}));}
  function status(section,type,extra={}){const next={state:type,...extra};if(JSON.stringify(statuses[section])===JSON.stringify(next))return;statuses[section]=next;onStatus(state());}
  function alive(session){return !closed&&owner===session.owner&&epoch===session.epoch&&getOwner()===session.owner;}
  function session(){return owner?{owner,epoch}:null;}
  function storageKey(section,kind='cursor'){return PREFIX+'.'+owner+'.'+section+'.'+kind;}
  function row(section){return store.read(section,owner);}
  function readCursor(section){
   try{const raw=storage.getItem(storageKey(section));if(raw===null)return {ok:true,value:null};const c=JSON.parse(raw);
    if(c?.version!==1||!safeRev(c.localRevision)||!safeRev(c.remoteRevision))return {ok:false};
    return {ok:true,value:c};
   }catch{return {ok:false};}
  }
  function cursor(section,localRevision,remoteRevision){
   try{const key=storageKey(section),encoded=JSON.stringify({version:1,localRevision,remoteRevision});storage.setItem(key,encoded);if(storage.getItem(key)!==encoded)throw Error('cursor');return true;}catch{return false;}
  }
  function normalize(remote,section){
   if(remote===null)return {revision:0,records:[]};
   if(remote?.schema_version!==1||!safeRev(remote.revision,1)||!validate(remote.records,section)||json(remote.records).length>MAX)throw Object.assign(Error('Invalid remote planning record'),{code:'PLANNING_INVALID_DATA'});
   return {revision:remote.revision,records:clone(remote.records)};
  }
  function conflict(section,local,remote){
   conflicts.set(section,{localRevision:local.revision,remoteRevision:remote.revision,local:clone(local.value),remote:clone(remote.records)});
   status(section,'conflict',{localCount:local.value.length,remoteCount:remote.records.length});
  }
  function retry(){if(!owner||closed)return;queued=true;if(running)return;if(timer!==null)cancel(timer);timer=schedule(()=>{timer=null;void sync();},350);}
  function syncOwner(next=getOwner()){
   next=safeOwner(next)?next:null;
   if(next===owner)return;
   epoch++;if(timer!==null)cancel(timer);timer=null;owner=next;statuses={};conflicts.clear();queued=false;onStatus(state());
  }
  async function push(section,local,remote,s){
   const result=await saveRemote(section,clone(local.value),remote.revision,s.owner);
   if(!alive(s))return;
   if(!safeRev(result?.revision,1)||result.revision!==remote.revision+1)throw Error('Unexpected revision');
   if(!cursor(section,local.revision,result.revision)){status(section,'local-error');return;}
   const current=row(section);
   if(current.ok&&current.revision===local.revision){conflicts.delete(section);status(section,'synced');}
   else{status(section,'pending');retry();}
  }
  function pull(section,local,remote,s){
   if(!alive(s))return;
   if(!canApplyRemote(section)){status(section,'deferred');return;}
   const result=store.applyRemote(section,s.owner,remote.records,local.revision);
   if(!result.ok){status(section,result.error==='conflict'?'pending':'local-error');if(result.error==='conflict')retry();return;}
   conflicts.delete(section);
   if(!cursor(section,result.revision,remote.revision)){status(section,'local-error');return;}
   status(section,'synced');onApplied(section);
  }
  async function one(section,s){
   if(!alive(s))return;
   const local=row(section),meta=readCursor(section);
   if(!local.ok||!meta.ok||!validate(local.value,section)){status(section,'local-error');return;}
   try{
    const remote=normalize(await readRemote(section,s.owner),section);
    if(!alive(s))return;
    // Capture current local records AFTER the network read; the local revision
    // guards any subsequent pull. No stale snapshot can clobber a fresh edit.
    const current=row(section);if(!current.ok||!validate(current.value,section)){status(section,'local-error');return;}
    const base=meta.value;
    if(same(current.value,remote.records)){
      conflicts.delete(section);if(cursor(section,current.revision,remote.revision))status(section,'synced');else status(section,'local-error');return;
    }
    if(!base){
      if(current.revision===0){pull(section,current,remote,s);return;}
      if(remote.revision===0){if(!canMigrate(section,s.owner)){status(section,'migration',{localCount:current.value.length});return;}await push(section,current,remote,s);return;}
      conflict(section,current,remote);return;
    }
    // A vanished/reset remote row is not evidence of intentional deletion.
    if(remote.revision<base.remoteRevision){conflict(section,current,remote);return;}
    if(current.revision<base.localRevision){conflict(section,current,remote);return;}
    const lChanged=current.revision!==base.localRevision,rChanged=remote.revision!==base.remoteRevision;
    if(lChanged&&rChanged){conflict(section,current,remote);return;}
    if(!lChanged&&rChanged){pull(section,current,remote,s);return;}
    if(lChanged&&!rChanged){await push(section,current,remote,s);return;}
    // Revision equality with unequal records is unexpected, never guess.
    conflict(section,current,remote);
   }catch(error){
    if(!alive(s))return;
    if(conflictError(error)){status(section,'pending');}
    else status(section,unavailable(error)?'unavailable':error?.code==='PLANNING_INVALID_DATA'?'invalid':error?.code==='42501'?'denied':'offline');
   }
  }
  async function sync(){
   if(closed)return;syncOwner();if(!owner)return;if(running){queued=true;return;}running=true;queued=false;
   const s=session();
   try{for(const section of SECTIONS){if(!alive(s))break;await one(section,s);}}
   finally{running=false;if(queued&&owner)retry();}
  }
  async function resolve(section,choice){
   if(!SECTIONS.includes(section)||!['local','cloud'].includes(choice)||running)return {ok:false,error:'Sync is busy; try again.'};
   syncOwner();const s=session(),shown=conflicts.get(section);if(!s||!shown)return {ok:false,error:'Conflict no longer available.'};
   running=true;
   try{
    const remote=normalize(await readRemote(section,s.owner),section);if(!alive(s))return {ok:false,error:'Account changed.'};
    const local=row(section);if(!local.ok)return {ok:false,error:'Local planning unavailable.'};
    if(local.revision!==shown.localRevision||remote.revision!==shown.remoteRevision||!same(local.value,shown.local)||!same(remote.records,shown.remote)){
      conflict(section,local,remote);return {ok:false,error:'Conflict changed; review again.'};
    }
    if(choice==='cloud'&&!canApplyRemote(section)){status(section,'conflict',{localCount:local.value.length,remoteCount:remote.records.length});return {ok:false,error:'Close planning editors first.'};}
    // Retain both copies before resolving. If quota is full, neither is changed.
    try{const backup=JSON.stringify({version:1,section,local:shown.local,cloud:shown.remote,localRevision:shown.localRevision,remoteRevision:shown.remoteRevision,at:Date.now()});const key=storageKey(section,'backup');storage.setItem(key,backup);if(storage.getItem(key)!==backup)throw Error('backup');}
    catch{return {ok:false,error:'Cannot keep a local conflict backup. Free storage and retry.'};}
    if(choice==='local')await push(section,local,remote,s);else pull(section,local,remote,s);
    return alive(s)&&['synced','pending'].includes(statuses[section]?.state)?{ok:true}:{ok:false,error:'Could not complete resolution; copies retained.'};
   }catch(error){if(alive(s)){status(section,'conflict',{localCount:shown.local.length,remoteCount:shown.remote.length});retry();}return {ok:false,error:'Resolution failed; copies retained.'};}
   finally{running=false;if(queued&&owner)retry();}
  }
  function backup(section){if(!owner||getOwner()!==owner||!SECTIONS.includes(section))return null;try{return storage.getItem(storageKey(section,'backup'));}catch{return null;}}
  const unsub=store.subscribe(c=>{if(c.source==='local'&&c.accountId===owner)retry();});
  function start(){syncOwner();retry();}
  function stop(){syncOwner(null);}
  function dispose(){closed=true;stop();unsub();}
  return {start,stop,sync,resolve,backup,state,dispose,requestSync:retry};
 }
 const api={create,SECTIONS,labels,validateSection,prepareMigration};if(typeof module==='object'&&module.exports)module.exports=api;else root.PlacesPlanningSync=api;
})(typeof window==='object'?window:globalThis);
