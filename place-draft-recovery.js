/* Same-tab draft recovery. This module never reads auth tokens or writes saved places. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.PlacesDraftRecovery=api;
})(typeof globalThis==='object'?globalThis:this,()=>{
  'use strict';
  const VERSION=1, PREFIX='placesplus.editor-draft.v1.', TTL=7*24*60*60*1000;
  const FIELD_IDS=Object.freeze(['spotNameInput','spotNotesInput','spotTagsInput','spotLatInput','spotLngInput','spotMapsUrlInput','pasteMapsLinkInput','editingSpotId','spotPhotoInput']);
  const validOwner=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(id);
  const cleanCountry=value=>typeof value==='string'&&value.length<=200&&!['__proto__','constructor','prototype'].includes(value)?value:null;
  const photoAllowed=src=>typeof src==='string'&&src.length<=5*1024*1024&&/^(https?:\/\/|data:image\/(?:jpeg|png|webp|gif|svg\+xml)(?:;base64)?,|places-photo:)/i.test(src);
  function cleanCredit(item){
    if(!item||typeof item!=='object')return null;
    const out={};for(const key of ['title','creator','license','licenseUrl','source','provider'])if(typeof item[key]==='string')out[key]=item[key].slice(0,4096);
    return Object.keys(out).length?out:null;
  }
  function cleanPlanning(value){
    if(!value||typeof value!=='object'||Array.isArray(value))return null;
    const ids=list=>Array.isArray(list)?[...new Set(list.filter(id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,96}$/.test(id)))].slice(0,100):[];
    return {collectionIds:ids(value.collectionIds),initialCollectionIds:ids(value.initialCollectionIds),inbox:!!value.inbox,initialInbox:!!value.initialInbox};
  }
  function validate(snapshot,owner,now=Date.now()){
    if(!validOwner(owner)||!snapshot||snapshot.version!==VERSION||snapshot.owner!==owner||!Number.isFinite(snapshot.updated)||snapshot.updated>now+60000||now-snapshot.updated>TTL)return null;
    if(!snapshot.fields||typeof snapshot.fields!=='object'||Array.isArray(snapshot.fields))return null;
    const fields={};for(const id of FIELD_IDS){
      const value=snapshot.fields[id]??'';
      if(typeof value!=='string'||value.length>262144)return null;
      fields[id]=value;
    }
    if(!Array.isArray(snapshot.photos)||snapshot.photos.length>3)return null;
    const photos=[];for(const p of snapshot.photos){
      if(!p||!photoAllowed(p.src))return null;
      photos.push({src:p.src,credit:cleanCredit(p.credit)});
    }
    const country=cleanCountry(snapshot.country);
    if(snapshot.country!=null&&!country)return null;
    return {version:VERSION,owner,updated:snapshot.updated,fields,photos,country,
      code:typeof snapshot.code==='string'&&/^[A-Z-]{3}$/.test(snapshot.code)?snapshot.code:'---',
      category:typeof snapshot.category==='string'&&/^[\w-]{1,100}$/.test(snapshot.category)?snapshot.category:'sight',
      categoryChosen:!!snapshot.categoryChosen,starred:!!snapshot.starred,visited:!!snapshot.visited,minimized:!!snapshot.minimized,
      baseline:typeof snapshot.baseline==='string'?snapshot.baseline.slice(0,80):'',conflict:!!snapshot.conflict,
      notesOpen:!!snapshot.notesOpen,coordinatesOpen:!!snapshot.coordinatesOpen,photoLinkOpen:!!snapshot.photoLinkOpen,planning:cleanPlanning(snapshot.planning)};
  }
  function createStore(getStorage=()=>sessionStorage){
    function read(owner,now=Date.now()){
      if(!validOwner(owner))return {state:'empty'};
      try{const storage=getStorage();if(!storage)return {state:'unavailable'};
        const value=storage.getItem(PREFIX+owner);if(!value)return {state:'empty'};
        let parsed;try{parsed=JSON.parse(value);}catch{return {state:'invalid'};}
        const snapshot=validate(parsed,owner,now);
        return snapshot?{state:'ready',snapshot}:{state:'invalid'};
      }catch{return {state:'unavailable'};}
    }
    function write(owner,snapshot,now=Date.now()){
      if(!validOwner(owner))return false;
      const record=validate({...snapshot,version:VERSION,owner,updated:now},owner,now);
      if(!record)return false;
      try{const storage=getStorage();if(!storage)return false;storage.setItem(PREFIX+owner,JSON.stringify(record));return true;}catch{return false;}
    }
    function discard(owner){
      if(!validOwner(owner))return false;
      try{const storage=getStorage();if(!storage)return false;storage.removeItem(PREFIX+owner);return true;}catch{return false;}
    }
    return {read,write,discard};
  }
  function fingerprint(spot,photoId=src=>src){
    if(!spot)return '';
    // Stable storage references, not transient signed URLs or their tokens.
    const value=JSON.stringify([spot.id,spot.name||'',spot.category||'sight',!!spot.starred,!!spot.visited,spot.lat??null,spot.lng??null,
      spot.notes||'',spot.mapsUrl||'',Array.isArray(spot.tags)?spot.tags:[],(spot.photos||[]).map(photoId)]);
    let a=0x811c9dc5,b=0x9e3779b9;
    for(let i=0;i<value.length;i++){a=Math.imul(a^value.charCodeAt(i),0x01000193);b=Math.imul(b^value.charCodeAt(i),0x85ebca6b);}
    return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');
  }
  function createRequestGate(){
    let generation=0,controller=null;
    function cancel(){generation++;controller?.abort();controller=null;}
    function begin(){cancel();controller=new AbortController();return {generation,signal:controller.signal};}
    const current=ticket=>!!ticket&&generation===ticket.generation&&!ticket.signal.aborted;
    return {begin,cancel,current};
  }
  return {FIELD_IDS,createStore,fingerprint,createRequestGate};
});
