const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createStore,validRecords}=require('../planning-store.js');
const {create}=require('../planning-sync.js');
const clone=x=>JSON.parse(JSON.stringify(x));
function fixture(){
 let owner='A',offline=false,blockPull=false,calls=[],pending=null;const server=new Map(),local=new Map();
 const storage={getItem:key=>local.get(key)??null,setItem:(key,v)=>local.set(key,String(v)),removeItem:key=>local.delete(key)};
 const store=createStore({storage,getAccountId:()=>owner});
 const key=(o,s)=>o+':'+s;
 const readRemote=async(section,o)=>{if(offline)throw Error('offline');if(pending)await pending;return clone(server.get(key(o,section))||null);};
 const saveRemote=async(section,records,expected,o)=>{calls.push({section,records,expected,o});if(offline)throw Error('offline');const row=server.get(key(o,section));if((row?.revision||0)!==expected)throw Object.assign(Error('PLANNING_CONFLICT'),{code:'40001'});const revision=expected+1;server.set(key(o,section),{schema_version:1,revision,records:clone(records)});return {revision};};
 const sync=create({store,getOwner:()=>owner,storage,readRemote,saveRemote,validate:validRecords,canApplyRemote:()=>!blockPull,schedule:()=>1,cancel:()=>{}});
 const setRemote=(section,records,rev=1,o=owner)=>server.set(key(o,section),{schema_version:1,revision:rev,records});
 const state=section=>sync.state().find(x=>x.section===section).state;
 return {sync,store,server,storage,calls,state,setRemote,setOwner:o=>owner=o,setOffline:v=>offline=v,block:v=>blockPull=v,setPending:p=>pending=p};
}
test('local migration, remote-only hydration, every planning section remains owner-only',async()=>{
 const f=fixture();f.store.write('collections','A',[{id:'local'}]);f.setRemote('trips',[{id:'trip'}]);await f.sync.sync();
 assert.deepEqual(f.server.get('A:collections').records,[{id:'local'}]);assert.deepEqual(f.store.get('trips','A'),[{id:'trip'}]);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].expected,0);assert.equal(f.state('collections'),'synced');assert.equal(f.state('trips'),'synced');
});
test('first migration with unequal existing data requires explicit conflict choice and keeps both copies',async()=>{
 const f=fixture();f.store.write('trips','A',[{id:'local'}]);f.setRemote('trips',[{id:'remote'}]);await f.sync.sync();assert.equal(f.state('trips'),'conflict');assert.equal(f.calls.length,0);
 assert.equal((await f.sync.resolve('trips','cloud')).ok,true);assert.deepEqual(f.store.get('trips','A'),[{id:'remote'}]);assert.equal(f.calls.length,0);
 const backup=JSON.parse(f.sync.backup('trips'));assert.deepEqual(backup.local,[{id:'local'}]);assert.deepEqual(backup.cloud,[{id:'remote'}]);
});
test('local edits persist offline; server changes hydrate only after draft closes',async()=>{
 const f=fixture();await f.sync.sync();f.setOffline(true);f.store.write('visits','A',[{id:'visit'}]);await f.sync.sync();assert.equal(f.state('visits'),'offline');assert.deepEqual(f.store.get('visits','A'),[{id:'visit'}]);f.setOffline(false);await f.sync.sync();assert.equal(f.state('visits'),'synced');
 f.setRemote('visits',[{id:'other'}],2);f.block(true);await f.sync.sync();assert.equal(f.state('visits'),'deferred');assert.deepEqual(f.store.get('visits','A'),[{id:'visit'}]);f.block(false);await f.sync.sync();assert.deepEqual(f.store.get('visits','A'),[{id:'other'}]);
});
test('concurrent local and remote edits do not overwrite without explicit choice; review is revision guarded',async()=>{
 const f=fixture();f.setRemote('mapViews',[{id:'base'}]);await f.sync.sync();f.store.write('mapViews','A',[{id:'local'}]);f.setRemote('mapViews',[{id:'remote'}],2);await f.sync.sync();assert.equal(f.state('mapViews'),'conflict');assert.equal(f.calls.length,0);
 f.setRemote('mapViews',[{id:'remote2'}],3);assert.equal((await f.sync.resolve('mapViews','local')).ok,false);assert.equal(f.calls.length,0);
 assert.equal((await f.sync.resolve('mapViews','local')).ok,true);assert.deepEqual(f.server.get('A:mapViews').records,[{id:'local'}]);assert.equal(f.calls[0].expected,3);
});
test('identical records with reordered object keys converge without write',async()=>{
 const f=fixture();f.store.write('inbox','A',[{a:1,b:2}]);f.setRemote('inbox',[{b:2,a:1}]);await f.sync.sync();assert.equal(f.state('inbox'),'synced');assert.equal(f.calls.length,0);
});
test('logout/relogin ignores delayed old owner result',async()=>{
 const f=fixture();f.setRemote('trips',[{id:'secret'}]);let release;f.setPending(new Promise(r=>release=r));const running=f.sync.sync();f.setOwner('B');f.sync.start();release();await running;f.setPending(null);await f.sync.sync();assert.deepEqual(f.store.get('trips','B'),[]);assert.ok(!f.calls.some(c=>c.o==='B'&&c.records.some(x=>x.id==='secret')));
});
test('corrupt cursor or remote record does not overwrite local records',async()=>{
 const f=fixture();f.store.write('collections','A',[{id:'local'}]);f.storage.setItem('placesplus.planning-sync.v1.A.collections.cursor','not-json');await f.sync.sync();assert.equal(f.state('collections'),'local-error');assert.equal(f.calls.length,0);
 f.setRemote('trips',[{id:'x'}]);f.server.get('A:trips').schema_version=2;await f.sync.sync();assert.equal(f.state('trips'),'invalid');assert.deepEqual(f.store.get('trips','A'),[]);
});
test('remote disappearance is conflict rather than silently restoring or deleting data',async()=>{
 const f=fixture();f.setRemote('trips',[{id:'x'}]);await f.sync.sync();f.server.delete('A:trips');await f.sync.sync();assert.equal(f.state('trips'),'conflict');assert.deepEqual(f.store.get('trips','A'),[{id:'x'}]);assert.equal(f.calls.length,0);
});
test('remote application clears undo and never echoes back',async()=>{
 const f=fixture();f.store.updateWithUndo('collections','A',()=>[{id:'a'}]);await f.sync.sync();f.setRemote('collections',[{id:'b'}],2);await f.sync.sync();assert.deepEqual(f.store.get('collections','A'),[{id:'b'}]);assert.equal(f.calls.length,1);
});
test('section semantic validation rejects malformed rows without rewriting legacy fields',()=>{
 const {validateSection}=require('../planning-sync.js');
 const check=(s,r)=>validateSection(s,r,validRecords);
 assert.ok(check('collections',[{id:'id',name:'Folder',spotIds:['a'],createdAt:1,updatedAt:2,custom:'kept'}]));
 assert.ok(!check('collections',[{id:'id',name:'Broken'}]));
 assert.ok(check('trips',[{id:'id',name:'Trip',places:[{country:'Japan',spotId:'a'}],legacy:true}]));
 assert.ok(!check('trips',[{id:'id',name:'Trip',places:[{spotId:'a'}]}]));
 assert.ok(check('visits',[{country:'Japan',spotId:'x',visitedOn:'2026-12-31'}]));
 assert.ok(!check('visits',[{country:'Japan',spotId:'x',visitedOn:'2026-02-31'}]));
 assert.ok(check('mapViews',[{id:'id',name:'Home',lat:0,lng:0,zoom:2,theme:'light'}]));
 assert.ok(!check('mapViews',[{id:'bad',name:'Bad',lat:999,lng:0,zoom:2,theme:'dark'}]));
});
test('default migration snapshots only pre-existing local-only sections and does not gate new planning',async()=>{
 const {createStore,validRecords}=require('../planning-store.js');
 const {create,prepareMigration}=require('../planning-sync.js');
 const memory=new Map(),storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
 const store=createStore({storage,getAccountId:()=> 'owner'});
 const legacy=[{id:'legacy'}];
 store.write('trips','owner',legacy);
 const marker=prepareMigration({storage,store,owner:'owner'});
 assert.deepEqual(marker,{ok:true,sections:['trips']});
 store.write('collections','owner',[{id:'brand-new'}]);
 assert.deepEqual(prepareMigration({storage,store,owner:'owner'}),marker);
 let approved=false;const remote=new Map(),writes=[];
 const sync=create({store,getOwner:()=> 'owner',storage,validate:validRecords,canMigrate:s=>approved||!marker.sections.includes(s),
 readRemote:async s=>remote.get(s)||null,
 saveRemote:async(s,records,revision)=>{writes.push(s);remote.set(s,{schema_version:1,records,revision:revision+1});return {revision:revision+1};},
 schedule:()=>1,cancel:()=>{}});
 await sync.sync();assert.deepEqual(writes,['collections']);assert.equal(sync.state().find(s=>s.section==='trips').state,'migration');
 approved=true;await sync.sync();assert.deepEqual(writes,['collections','trips']);assert.deepEqual(remote.get('trips').records,legacy);
});
test('migration marker excludes already synced sections; storage corruption conservatively gates upload',()=>{
 const {createStore}=require('../planning-store.js');
 const {prepareMigration,SECTIONS}=require('../planning-sync.js');
 const memory=new Map(),storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
 const store=createStore({storage,getAccountId:()=> 'owner'});
 store.write('trips','owner',[{id:'already-synced'}]);
 storage.setItem('placesplus.planning-sync.v1.owner.trips.cursor',JSON.stringify({version:1,localRevision:1,remoteRevision:1}));
 assert.deepEqual(prepareMigration({storage,store,owner:'owner'}),{ok:true,sections:[]});
 storage.setItem('placesplus.planning-sync.v1.owner.migration','bad JSON');
 assert.deepEqual(prepareMigration({storage,store,owner:'owner'}),{ok:false,sections:[...SECTIONS]});
});
