const assert=require('node:assert/strict'),test=require('node:test');
const {createStore}=require('../planning-store.js');
const {createModel,indexPlaces}=require('../library-planning.js');
function fixture(){
 const memory=new Map(),storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
 let accountId='approved-a',places=[{countryName:'Japan',spot:{id:'tokyo',name:'Tokyo',photos:['a']}},{countryName:'France',spot:{id:'paris',name:'Paris'}},{countryName:'Japan',spot:{id:'coffee',name:'Coffee'}}];
 const before=JSON.stringify(places),planning=createStore({storage,getAccountId:()=>accountId});
 let id=0,clock=100;
 const model=createModel({planning,getApprovedUserId:()=>accountId,getPlaces:()=>places,idFactory:()=>`collection_${++id}`,now:()=>++clock});
 return{memory,storage,planning,model,before,getPlaces:()=>places,changeAccount:id=>accountId=id,setPlaces:value=>places=value};
}
const entries=[{countryName:'Japan',spots:[{id:'tokyo',name:'Tokyo'},{id:'coffee',name:'Coffee'}]},{countryName:'France',spots:[{id:'paris',name:'Paris'}]}];
test('custom folders reuse spot IDs, remain private and do not mutate saved places',()=>{
 const f=fixture(),m=f.model;
 const c=m.saveCollection(null,'Weekend & Europe',['tokyo','paris','tokyo']);assert.equal(c.ok,true);
 assert.deepEqual(m.state().collections[0].spotIds,['tokyo','paris']);
 assert.equal(m.saveCollection(null,'weekend & europe',[]).ok,false);
 assert.equal(m.saveCollection(null,'   ',[]).ok,false);
 const g=m.groups(entries)[0];assert.equal(g.label,'Weekend & Europe');assert.equal(g.total,2);assert.equal(g.items.length,2);
 assert.equal(m.groups(entries.slice(0,1))[0].items.length,1);
 assert.equal(m.groups([])[0].items.length,0);assert.equal(m.groups([])[0].total,2);
 assert.equal(m.saveCollection(c.id,'Renamed',['coffee'],['paris']).ok,true);
 assert.deepEqual(m.state().collections[0].spotIds,['tokyo','coffee']);
 assert.equal(JSON.stringify(f.getPlaces()),f.before);
 assert.equal(m.deleteCollection(c.id).ok,true);assert.equal(m.state().collections.length,0);
 assert.equal(JSON.stringify(f.getPlaces()),f.before);
});
test('draft membership + inbox only apply on successful explicit spot save',()=>{
 const f=fixture(),m=f.model,c=m.saveCollection(null,'Planning board',[]);
 const draft=m.snapshot('tokyo');draft.collectionIds.push(c.id);draft.inbox=true;
 assert.equal(m.state().collections[0].spotIds.length,0);assert.equal(m.state().inbox.length,0);
 const committed=m.applySnapshot(draft,'tokyo');assert.equal(committed.ok,true);assert.equal(committed.inboxAdded,true);
 assert.equal(m.groups(entries)[0].kind,'inbox');assert.equal(m.groups(entries)[0].items[0].spot.id,'tokyo');
 assert.deepEqual(m.state().collections[0].spotIds,['tokyo']);
 const review=m.snapshot('tokyo');review.inbox=false;review.collectionIds=[];
 assert.equal(m.applySnapshot(review,'tokyo').inboxCleared,true);
 assert.equal(m.state().inbox.length,0);assert.equal(m.state().collections[0].spotIds.length,0);
 assert.equal(JSON.stringify(f.getPlaces()),f.before);
});
test('account switch cannot read or apply stale planning drafts',()=>{
 const f=fixture(),m=f.model,c=m.saveCollection(null,'Private',['tokyo']);
 const draft=m.snapshot('tokyo');draft.inbox=true;
 f.changeAccount('approved-b');assert.deepEqual(m.state().collections,[]);assert.deepEqual(m.state().inbox,[]);
 assert.equal(m.applySnapshot(draft,'tokyo').ok,false);assert.equal(m.deleteCollection(c.id,'approved-a').ok,false);
 f.changeAccount(null);assert.equal(m.state(),null);assert.equal(m.saveCollection(null,'Guest').ok,false);
 f.changeAccount('approved-a');assert.equal(m.state().collections[0].name,'Private');assert.deepEqual(m.state().inbox,[]);
});
test('stale refs omitted without deletion; ambiguous spot IDs cannot be assigned',()=>{
 const f=fixture(),m=f.model,c=m.saveCollection(null,'Weekend',['tokyo','paris']);
 f.setPlaces([{countryName:'Japan',spot:{id:'tokyo',name:'Tokyo'}}]);
 assert.equal(m.groups(entries)[0].items.length,1);assert.deepEqual(m.state().collections[0].spotIds,['tokyo','paris']);
 f.setPlaces([{countryName:'Japan',spot:{id:'tokyo'}},{countryName:'France',spot:{id:'tokyo'}}]);
 assert.equal(indexPlaces(f.getPlaces()).size,0);assert.equal(m.groups(entries)[0].total,0);
 assert.equal(m.saveCollection(c.id,'Duplicate reference',['tokyo']).ok,false);
});
test('separate local metadata forwards no cloud payload and never overwrites malformed section state',()=>{
 const f=fixture(),m=f.model;
 const corrupt=f.planning.update('collections','approved-a',()=>[{id:'broken',name:'Bad',spotIds:null}]);assert.equal(corrupt.ok,true);
 assert.equal(m.state(),null);assert.equal(m.saveCollection(null,'New').ok,false);
 assert.equal(f.planning.get('collections','approved-a')[0].id,'broken');
 assert.equal(JSON.stringify(f.getPlaces()),f.before);
});
test('applying a stale draft merges membership deltas without dropping another edit',()=>{
 const f=fixture(),m=f.model,c=m.saveCollection(null,'Weekend',['tokyo']);
 const draft=m.snapshot('paris');draft.collectionIds=[c.id];
 assert.equal(m.saveCollection(c.id,'Renamed',['coffee']).ok,true);
 assert.equal(m.applySnapshot(draft,'paris').ok,true);assert.deepEqual(m.state().collections[0].spotIds,['tokyo','coffee','paris']);
 assert.equal(m.state().collections[0].name,'Renamed');
 const unchanged=m.snapshot('paris');assert.equal(m.applySnapshot(unchanged,'paris').changed,false);
});
test('reload applies planning draft deltas to current local membership without overwriting concurrent changes',()=>{
 const {restoreSelection}=require('../library-planning.js');
 const current={initialCollectionIds:['a','other-tab'],collectionIds:['a','other-tab'],initialInbox:false,inbox:false};
 const recovered={initialCollectionIds:['a','old'],collectionIds:['b','old','deleted'],initialInbox:false,inbox:true};
 const restored=restoreSelection(current,recovered,['a','b','other-tab']);
 assert.deepEqual(restored.initialCollectionIds,['a','other-tab']);
 assert.deepEqual(restored.collectionIds,['other-tab','b']);
 assert.equal(restored.initialInbox,false);assert.equal(restored.inbox,true);
 assert.deepEqual(restoreSelection(current,{collectionIds:null},[]),current);
});
