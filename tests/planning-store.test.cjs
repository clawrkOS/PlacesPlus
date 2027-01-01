const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {createStore,SECTIONS}=require('../planning-store.js');
class Storage {
  constructor(){this.data=new Map();this.writes=0;this.fail=null;}
  getItem(key){if(this.fail==='read')throw Error('disabled');return this.data.get(key)??null;}
  setItem(key,value){if(this.fail==='quota')throw Object.assign(Error('full'),{name:'QuotaExceededError'});if(this.fail==='write')throw Error('disabled');this.data.set(key,value);this.writes++;}
}
const fixture=()=>{const storage=new Storage();let owner='qa-owner';const store=createStore({storage,getAccountId:()=>owner});return {storage,store,switchTo:id=>owner=id};};
test('approved account only, no initialization writes, independent defaults',()=>{
  const {storage,store,switchTo}=fixture();
  for(const section of SECTIONS)assert.deepEqual(store.get(section,'qa-owner'),[]);
  assert.equal(storage.writes,0);
  assert.equal(store.get('collections','qa-friend'),null);
  switchTo(null);
  assert.equal(store.get('collections','qa-owner'),null);
  assert.equal(store.update('collections','qa-owner',()=>[]).error,'account-unavailable');
  assert.equal(storage.writes,0);
});
test('reopen, cloned values, immutable updates and separate sections',()=>{
  const {storage,store}=fixture();
  const record={id:'c_1',name:'Trip ideas',spotIds:['s1']};
  assert.equal(store.update('collections','qa-owner',rows=>[...rows,record]).revision,1);
  assert.equal(store.write('trips','qa-owner',[{id:'t1',stops:['s1']}]).revision,1);
  assert.equal(store.write('inbox','qa-owner',[{spotId:'s2'}]).revision,1);
  assert.equal(store.write('visits','qa-owner',[{spotId:'s1',visitedOn:'2026-11-25'}]).revision,1);
  assert.equal(store.write('mapViews','qa-owner',[{id:'v1',center:[139.7,35.6],zoom:8}]).revision,1);
  record.spotIds.push('s3');
  const reopened=createStore({storage,getAccountId:()=> 'qa-owner'});
  const rows=reopened.get('collections','qa-owner');
  assert.deepEqual(rows,[{id:'c_1',name:'Trip ideas',spotIds:['s1']}]);
  rows[0].spotIds.push('s4');
  assert.deepEqual(reopened.get('collections','qa-owner')[0].spotIds,['s1']);
  assert.equal(reopened.update('collections','qa-owner',rows=>[...rows,{id:'c_2'}]).revision,2);
  assert.deepEqual(reopened.get('trips','qa-owner'),[{id:'t1',stops:['s1']}]);
  assert.deepEqual(reopened.get('inbox','qa-owner'),[{spotId:'s2'}]);
  assert.deepEqual(reopened.get('mapViews','qa-owner'),[{id:'v1',center:[139.7,35.6],zoom:8}]);
});
test('owner switching denies stale handlers and does not leak or erase either account',()=>{
  const {storage,store,switchTo}=fixture();
  store.write('collections','qa-owner',[{id:'secret'}]);
  switchTo('qa-friend');
  assert.deepEqual(store.get('collections','qa-friend'),[]);
  assert.equal(store.get('collections','qa-owner'),null);
  assert.equal(store.update('collections','qa-owner',()=>[]).error,'account-unavailable');
  store.write('collections','qa-friend',[{id:'friend'}]);
  switchTo('qa-owner');
  assert.deepEqual(store.get('collections','qa-owner'),[{id:'secret'}]);
  assert.equal(store.get('collections','qa-friend'),null);
  assert.equal(store.update('collections','qa-owner',()=>{switchTo('qa-friend');return []}).error,'account-unavailable');
  assert.equal(storage.writes,2);
});
test('optimistic revision, stale snapshot and nested writer preserve latest data',()=>{
  const {storage,store}=fixture();
  store.write('collections','qa-owner',[{id:'a'}]);
  const snap=store.read('collections','qa-owner');
  store.write('collections','qa-owner',[{id:'b'}]);
  assert.equal(store.write('collections','qa-owner',snap.value,snap.revision).error,'conflict');
  const outer=store.update('collections','qa-owner',rows=>{
    store.update('collections','qa-owner',fresh=>[...fresh,{id:'c'}]);
    return [...rows,{id:'d'}];
  });
  assert.equal(outer.error,'conflict');
  assert.deepEqual(store.get('collections','qa-owner'),[{id:'b'},{id:'c'}]);
  assert.equal(storage.writes,3);
});
test('future version, corrupted and mismatched storage are non-destructive',()=>{
  const {storage,store}=fixture();
  store.write('collections','qa-owner',[{id:'x'}]);
  const key=[...storage.data.keys()][0],original=JSON.parse(storage.data.get(key));
  for(const raw of ['{bad json',JSON.stringify({...original,version:2}),JSON.stringify({...original,accountId:'qa-friend'}),JSON.stringify({...original,records:[null]})]){
    storage.data.set(key,raw);
    assert.equal(store.get('collections','qa-owner'),null);
    assert.equal(store.update('collections','qa-owner',()=>[]).ok,false);
    assert.equal(storage.data.get(key),raw);
  }
  assert.equal(storage.writes,1);
});
test('reject invalid JSON, dangerous keys, excessive payload and invalid identity',()=>{
  const {storage,store}=fixture();
  const circular={id:'c'};circular.loop=circular;
  for(const records of [null,{},[undefined],[{n:NaN}], [circular], [{d:new Date()}],[JSON.parse('{"__proto__":{}}')],[{fn:()=>0}], [{u:undefined}]]){
    assert.equal(store.write('collections','qa-owner',records).error,'invalid-records');
  }
  assert.equal(store.write('collections','qa-owner',[{s:'x'.repeat(300000)}]).error,'storage-full');
  assert.equal(store.write('unknown','qa-owner',[]).error,'invalid-section');
  assert.equal(store.write('collections','../foreign',[]).error,'account-unavailable');
  assert.equal(storage.writes,0);
});
test('storage denied or full returns error and existing records stay intact',()=>{
  const {storage,store}=fixture();
  store.write('collections','qa-owner',[{id:'x'}]);
  storage.fail='quota';
  assert.equal(store.write('collections','qa-owner',[]).error,'storage-full');
  storage.fail='read';
  assert.equal(store.get('collections','qa-owner'),null);
  storage.fail=null;
  assert.deepEqual(store.get('collections','qa-owner'),[{id:'x'}]);
  assert.equal(createStore({getStorage:()=>{throw Error('storage disabled')},getAccountId:()=> 'qa-owner'}).get('trips','qa-owner'),null);
});
test('browser global fails closed before session provider is bound',()=>{
  const storage=new Storage(),window={document:{},localStorage:storage};
  vm.runInNewContext(fs.readFileSync(require.resolve('../planning-store.js'),'utf8'),{window});
  const ui=window.PlacesPlanning;
  assert.equal(ui.get('collections','qa-owner'),null);
  assert.equal(ui.write('collections','qa-owner',[]).error,'account-unavailable');
  ui.setAccountProvider(()=> 'qa-owner');
  assert.equal(JSON.stringify(ui.get('collections','qa-owner')),'[]');
  assert.equal(storage.writes,0);
});
test('one-step opt-in undo restores prior JSON with advancing revision, never persists history',()=>{
  const {store,storage}=fixture();
  store.write('trips','qa-owner',[{id:'old',legs:[{mode:'car'}]}]);
  const edit=store.updateWithUndo('trips','qa-owner',()=>[{id:'new'}],1);
  assert.ok(edit.undoToken);
  assert.equal(storage.data.size,1);
  assert.ok(!Array.from(storage.data.values()).join('').includes('old'));
  const restored=store.undo('trips','qa-owner',edit.undoToken);
  assert.deepEqual(restored,{ok:true,value:[{id:'old',legs:[{mode:'car'}]}],revision:3});
  assert.equal(store.undo('trips','qa-owner',edit.undoToken).error,'undo-unavailable');
});
test('undo refuses newer writes including same-revision raw replacement',()=>{
  const {store,storage}=fixture();
  const one=store.updateWithUndo('trips','qa-owner',()=>[{id:'first'}]);
  store.write('trips','qa-owner',[{id:'second'}]);
  assert.equal(store.undo('trips','qa-owner',one.undoToken).error,'conflict');
  const two=store.updateWithUndo('trips','qa-owner',()=>[{id:'third'}]);
  const key=[...storage.data.keys()][0];
  const raw=JSON.parse(storage.data.get(key));raw.records=[{id:'concurrent'}];storage.data.set(key,JSON.stringify(raw));
  assert.equal(store.undo('trips','qa-owner',two.undoToken).error,'conflict');
  assert.deepEqual(store.get('trips','qa-owner'),[{id:'concurrent'}]);
});
test('undo is bound to owner and invalidated by access change, logout, timeout or reload',()=>{
  const storage=new Storage();let now=0,owner='a';
  const store=createStore({storage,getAccountId:()=>owner,now:()=>now});
  let change=store.updateWithUndo('collections','a',()=>[{id:'private'}]);
  owner='b';
  assert.equal(store.undo('collections','a',change.undoToken).error,'account-unavailable');
  owner='a';
  assert.equal(store.undo('collections','a',change.undoToken).error,'undo-unavailable');
  change=store.updateWithUndo('collections','a',()=>[{id:'changed'}]);now=30000;
  assert.equal(store.undo('collections','a',change.undoToken).error,'undo-unavailable');
  change=store.updateWithUndo('collections','a',()=>[{id:'changed2'}]);
  assert.equal(createStore({storage,getAccountId:()=>owner}).undo('collections','a',change.undoToken).error,'undo-unavailable');
  store.clearUndo();
  assert.equal(store.undo('collections','a',change.undoToken).error,'undo-unavailable');
});
test('undo is opt-in, rejects invalid updater, preserves metadata and independent sections',()=>{
  const {store}=fixture();
  assert.equal(store.updateWithUndo('trips','qa-owner',null).error,'invalid-updater');
  const ordinary=store.write('trips','qa-owner',[{id:'a',future:{key:6}}]);
  assert.equal(ordinary.undoToken,undefined);
  assert.equal(store.updateWithUndo('trips','qa-owner',rows=>rows).undoToken,undefined);
  const change=store.updateWithUndo('trips','qa-owner',rows=>rows.map(x=>({...x,name:'edit'})));
  store.write('collections','qa-owner',[{id:'c'}]);
  assert.equal(store.undo('collections','qa-owner',change.undoToken).error,'undo-unavailable');
  assert.deepEqual(store.undo('trips','qa-owner',change.undoToken).value,[{id:'a',future:{key:6}}]);
  assert.deepEqual(store.get('collections','qa-owner'),[{id:'c'}]);
});
