/* PlacesPlus planning preview: local, account-scoped sidecar only.
 * Deliberately separate from map/backup/cloud/share JSON. No network access.
 * Call setAccountProvider() once with the approved Supabase user ID resolver.
 */
((root) => {
  'use strict';
  const VERSION = 1;
  const PREFIX = 'placesplus.planning-preview.v1';
  const SECTIONS = Object.freeze(['collections','inbox','trips','visits','mapViews']);
  const MAX_CHARS = 262144; // bounded UTF-16 bytes (512 KiB) per section
  const MAX_RECORDS = 10000;
  const UNDO_TTL_MS = 30000;
  const MAX_DEPTH = 24;
  const VALID_OWNER = /^[a-zA-Z0-9_-]{1,128}$/;
  const BAD_KEYS = new Set(['__proto__','constructor','prototype']);
  const failure = error => ({ok:false,error});
  const clone = value => JSON.parse(JSON.stringify(value));

  // Strict JSON shape prevents accidental data loss (undefined/Date/NaN/functions),
  // runaway payloads, cycles, and proto keys in downstream consumers.
  function validJson(value, depth=0, ancestors=new Set()) {
    if(depth > MAX_DEPTH)return false;
    if(value===null || typeof value==='string' || typeof value==='boolean')return true;
    if(typeof value==='number')return Number.isFinite(value);
    if(!value || typeof value!=='object' || ancestors.has(value))return false;
    const proto=Object.getPrototypeOf(value);
    if(!Array.isArray(value) && proto!==Object.prototype && proto!==null)return false;
    ancestors.add(value);
    let valid=true;
    if(Array.isArray(value)){
      for(let i=0;i<value.length;i++){
        if(!Object.hasOwn(value,i)||!validJson(value[i],depth+1,ancestors)){valid=false;break;}
      }
    }else{
      for(const key of Reflect.ownKeys(value)){
        const descriptor=Object.getOwnPropertyDescriptor(value,key);
        if(typeof key!=='string'||BAD_KEYS.has(key)||!descriptor?.enumerable||!Object.hasOwn(descriptor,'value')||!validJson(descriptor.value,depth+1,ancestors)){valid=false;break;}
      }
    }
    ancestors.delete(value);
    return valid;
  }
  function validRecords(records){
    return Array.isArray(records)&&records.length<=MAX_RECORDS&&
      records.every(record=>record && typeof record==='object' && !Array.isArray(record))&&validJson(records);
  }
  function createStore(options={}) {
    let getAccountId=typeof options.getAccountId==='function'?options.getAccountId:null;
    const getStorage=typeof options.getStorage==='function'?options.getStorage:()=>options.storage;
    const now=typeof options.now==='function'?options.now:()=>Date.now();
    let lastUndo=null, undoCounter=0;
    const listeners=new Set();
    function subscribe(fn){if(typeof fn!=='function')return ()=>{};listeners.add(fn);return ()=>listeners.delete(fn);}
    function emit(change){for(const fn of [...listeners])try{fn(change);}catch{}}
    function clearUndo(){lastUndo=null;}
    function expireUndo(owner){
      if(lastUndo && (lastUndo.owner!==owner || now()>=lastUndo.expiresAt))clearUndo();
    }
    // Do not infer identity from storage, display names, profile inputs, or arbitrary
    // DOM text. The integration owner supplies approved session identity only.
    const authorized=(accountId)=>{
      if(typeof accountId!=='string'||!VALID_OWNER.test(accountId)||typeof getAccountId!=='function')return false;
      try{const owner=getAccountId();expireUndo(owner);return owner===accountId;}catch{clearUndo();return false;}
    };
    function keyFor(section,accountId){return PREFIX+'.'+accountId+'.'+section;}
    function inspect(section,accountId){
      if(!SECTIONS.includes(section))return failure('invalid-section');
      if(!authorized(accountId))return failure('account-unavailable');
      try{
        const storage=getStorage();
        if(!storage||typeof storage.getItem!=='function')return failure('storage-unavailable');
        const raw=storage.getItem(keyFor(section,accountId));
        if(raw===null)return {ok:true,value:[],revision:0,raw:null};
        if(typeof raw!=='string'||raw.length>MAX_CHARS)return failure('storage-corrupt');
        let doc;
        try{doc=JSON.parse(raw);}catch{return failure('storage-corrupt');}
        if(!doc||typeof doc!=='object'||Array.isArray(doc))return failure('storage-corrupt');
        if(doc.version!==VERSION)return failure('unsupported-version');
        if(doc.accountId!==accountId||doc.section!==section||!Number.isSafeInteger(doc.revision)||doc.revision<1||!validRecords(doc.records))return failure('storage-corrupt');
        return {ok:true,value:doc.records,revision:doc.revision,raw};
      }catch{return failure('storage-unavailable');}
    }
    function read(section,accountId){
      const row=inspect(section,accountId);
      return row.ok?{ok:true,value:clone(row.value),revision:row.revision}:row;
    }
    function get(section,accountId){
      const result=read(section,accountId);
      return result.ok?result.value:null;
    }
    // expectedRevision is optional for consumers replacing an older UI snapshot.
    // update always re-reads from storage and invokes a synchronous, pure updater.
    // localStorage lacks cross-tab CAS. Recheck immediately before and after write;
    // same-tab handlers are atomic, cross-tab detection is best-effort.
    function update(section,accountId,updater,expectedRevision,expectedRaw,source='local'){
      if(typeof updater!=='function')return failure('invalid-updater');
      const current=inspect(section,accountId);
      if(!current.ok)return current;
      if(expectedRevision!==undefined&&current.revision!==expectedRevision)return failure('conflict');
      if(expectedRaw!==undefined&&expectedRaw!==current.raw)return failure('conflict');
      let next,encoded;
      try{
        next=updater(clone(current.value));
        if(!validRecords(next))return failure('invalid-records');
        if(current.revision===Number.MAX_SAFE_INTEGER)return failure('revision-exhausted');
        encoded=JSON.stringify({version:VERSION,accountId,section,revision:current.revision+1,records:next});
        if(encoded.length>MAX_CHARS)return failure('storage-full');
      }catch{return failure('invalid-records');}
      if(!authorized(accountId))return failure('account-unavailable');
      try{
        const storage=getStorage(),key=keyFor(section,accountId);
        if(!storage||typeof storage.setItem!=='function')return failure('storage-unavailable');
        if(storage.getItem(key)!==current.raw)return failure('conflict');
        storage.setItem(key,encoded);
        if(storage.getItem(key)!==encoded)return failure('conflict');
        const result={ok:true,value:JSON.parse(encoded).records,revision:current.revision+1};
        if(source==='remote')clearUndo();
        emit({section,accountId,revision:result.revision,source});return result;
      }catch(e){return failure(e?.name==='QuotaExceededError'?'storage-full':'storage-unavailable');}
    }
    function write(section,accountId,value,expectedRevision){return update(section,accountId,()=>value,expectedRevision);}
    function applyRemote(section,accountId,value,expectedRevision){if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)return failure('invalid-revision');return update(section,accountId,()=>value,expectedRevision,undefined,'remote');}
    // Opt-in, one-step reversible local edits only. Never record private snapshots
    // on disk. A later write, owner change, timeout, or reload invalidates undo.
    function updateWithUndo(section,accountId,updater,expectedRevision){
      if(typeof updater!=='function')return failure('invalid-updater');
      const before=inspect(section,accountId);
      if(!before.ok)return before;
      if(expectedRevision!==undefined&&before.revision!==expectedRevision)return failure('conflict');
      const result=update(section,accountId,updater,before.revision,before.raw);
      if(!result.ok)return result;
      clearUndo();
      if(JSON.stringify(before.value)===JSON.stringify(result.value))return result;
      const after=inspect(section,accountId);
      const expectedRaw=JSON.stringify({version:VERSION,accountId,section,revision:result.revision,records:result.value});
      if(!after.ok||after.raw!==expectedRaw)return result;
      const token=String(++undoCounter);
      lastUndo={token,section,owner:accountId,revision:result.revision,raw:expectedRaw,previous:clone(before.value),expiresAt:now()+UNDO_TTL_MS};
      return {...result,undoToken:token};
    }
    function undo(section,accountId,token){
      if(!authorized(accountId))return failure('account-unavailable');
      if(!lastUndo||lastUndo.owner!==accountId||lastUndo.section!==section||lastUndo.token!==token)return failure('undo-unavailable');
      const recipe=lastUndo;
      clearUndo();
      return update(section,accountId,()=>recipe.previous,recipe.revision,recipe.raw);
    }
    function setAccountProvider(provider){
      if(typeof provider!=='function')return false;
      clearUndo();
      getAccountId=provider;
      return true;
    }
    return Object.freeze({get,read,update,write,updateWithUndo,undo,clearUndo,setAccountProvider,subscribe,applyRemote});
  }
  if(typeof module==='object'&&module.exports)module.exports={createStore,VERSION,SECTIONS,validRecords};
  if(root && root.document){root.PlacesPlanning=createStore({getStorage:()=>root.localStorage});root.PlacesPlanningValidate=validRecords;}
})(typeof window==='object'?window:null);
