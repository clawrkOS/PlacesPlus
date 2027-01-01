const {test}=require('node:test');
const assert=require('node:assert/strict');
const {capture,validView,createModel}=require('../saved-map-views.js');
const {createStore}=require('../planning-store.js');
const camera={lat:35.6,lng:139.7,zoom:12,theme:'dark'};
function fixture(){
 const storage=new Map();let account='owner',n=0;
 const store=createStore({getAccountId:()=>account,storage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)}});
 const model=createModel({store,getAccountId:()=>account,idFactory:()=>String(++n)});
 return {model,storage,store,account:id=>{account=id}};
}
test('capture normalizes world copy and refuses moving or invalid camera',()=>{
 const map={getCenter:()=>({lat:35.6,lng:499.7}),getZoom:()=>12};
 const result=capture(map,'dark');assert.equal(result.lat,camera.lat);assert.ok(Math.abs(result.lng-camera.lng)<1e-9);assert.equal(result.zoom,12);
 assert.equal(result.theme,'dark');
 assert.equal(capture({...map,gl:{isMoving:()=>true}},'dark'),null);
 assert.equal(capture({...map,getZoom:()=>Infinity},'dark'),null);
 assert.equal(capture(map,'unknown'),null);
 assert.equal(validView({...camera,id:'x',name:'Tokyo'}),true);
 assert.equal(validView({...camera,id:'x',name:'Tokyo',zoom:100}),false);
});
test('creates distinct named bookmarks, never overwrites duplicate names',()=>{
 const {model}=fixture();
 const first=model.save(' Tokyo ',camera);assert.equal(first.ok,true);
 assert.equal(model.save('TOKYO',camera).ok,false);
 assert.equal(model.save('',camera).ok,false);assert.equal(model.save('bad',{...camera,lat:NaN}).ok,false);
 assert.equal(model.list().value.length,1);assert.equal(model.list().value[0].name,'Tokyo');
});
test('account namespace isolation and reload persistence',()=>{
 const f=fixture();
 const owner=f.model.save('Tokyo',camera);assert.equal(owner.ok,true);
 f.account('friend');assert.deepEqual(f.model.list().value,[]);
 assert.equal(f.model.remove(owner.value.id).ok,false);
 assert.equal(f.model.save('Tokyo',camera).ok,true);
 f.account(null);assert.equal(f.model.list().ok,false);assert.equal(f.model.save('Other',camera).ok,false);
 f.account('owner');assert.deepEqual(f.model.list().value,[owner.value]);
 assert.ok([...f.storage.keys()].every(key=>key.endsWith('.mapViews')));
});
test('removal is scoped to one bookmark and maximum is bounded',()=>{
 const {model}=fixture();
 const saved=model.save('One',camera).value;assert.ok(saved);
 assert.ok(model.save('Two',camera).ok);
 assert.ok(model.remove(saved.id).ok);assert.deepEqual(model.list().value.map(v=>v.name),['Two']);
 for(let i=0;i<49;i++)assert.ok(model.save('View '+i,camera).ok);
 assert.equal(model.list().value.length,50);assert.equal(model.save('Limit',camera).ok,false);
});
test('malformed account-sidecar bookmark cannot silently disappear or be overwritten',()=>{
 const {model,store}=fixture();
 assert.equal(store.write('mapViews','owner',[{id:'broken',name:'Bad'}]).ok,true);
 assert.equal(model.list().ok,false);assert.equal(model.save('New',camera).ok,false);assert.equal(model.remove('broken').ok,false);
 assert.deepEqual(store.read('mapViews','owner').value,[{id:'broken',name:'Bad'}]);
});
test('removal undo restores only the deleted view and rejects old owner or later changes',()=>{
 const f=fixture(),{model}=f;
 const one=model.save('One',camera).value,two=model.save('Two',camera).value;
 let removed=model.remove(one.id);assert.ok(removed.undoToken);
 assert.deepEqual(model.list().value,[two]);
 assert.ok(model.undo(removed.accountId,removed.undoToken).ok);
 assert.deepEqual(model.list().value,[one,two]);
 removed=model.remove(one.id);
 model.save('Three',camera);
 assert.equal(model.undo(removed.accountId,removed.undoToken).ok,false);
 removed=model.remove(two.id);f.account('friend');
 assert.equal(model.undo(removed.accountId,removed.undoToken).ok,false);
 assert.deepEqual(model.list().value,[]);
});
