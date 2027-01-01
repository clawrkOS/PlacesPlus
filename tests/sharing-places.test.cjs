const test=require('node:test'),assert=require('node:assert/strict'),sharing=require('../sharing-places.js');
const place=(id,name,lat,lng,extra={})=>({id,name,lat,lng,category:'sight',notes:id+' note',photos:[],...extra});
const base=()=>({countries:{Japan:{code:'JPN',status:'visited',spots:[place('a','Tokyo Tower',35.6584,139.7454,{photos:['places-photo:owner/original.jpg'],starred:true,visited:true}),place('b','Nearby cafe',35.6601,139.7501)]},France:{code:'FRA',status:'want',spots:[place('c','Louvre',48.8606,2.3376)]}},planning:{private:'never share'},customCategories:[]});
test('reference selection shares one, several, or all places without country status or arbitrary account keys',()=>{
 const current=base();
 const refs=[{country:'Japan',spotId:'a'},{country:'France',spotId:'c'},{country:'Japan',spotId:'a'}];
 const subset=sharing.scopePayload(current,refs,{photoOwner:'owner'});
 assert.deepEqual(Object.keys(subset).sort(),['countries','customCategories']);
 assert.deepEqual(subset.countries.Japan.spots.map(s=>s.id),['a']);
 assert.equal(subset.countries.Japan.status,'none');assert.equal(subset.countries.France.status,'none');
 assert.equal(subset.countries.Japan.spots[0].starred,undefined);assert.equal(subset.countries.Japan.spots[0].visited,undefined);
 assert.equal(sharing.entries(sharing.scopePayload(current,sharing.allRefs(current))).length,3);
 assert.deepEqual(current,base());
});
test('shares only sender-owned stored photo references and retains relevant credits',()=>{
 const p=base(),s=p.countries.Japan.spots[0];s.photos.push('places-photo:other/no.png','javascript:alert(1)','https://photos.example/storage/v1/object/sign/image?token=x','https://photos.example/photo.jpg');
 s.photoCredits={'https://photos.example/photo.jpg':{title:'Public photo',creator:'Artist',license:'CC BY',secret:'no'}};
 const result=sharing.scopePayload(p,[{country:'Japan',spotId:'a'}],{photoOwner:'owner'}).countries.Japan.spots[0];
 assert.deepEqual(result.photos,['places-photo:owner/original.jpg','https://photos.example/photo.jpg']);
 assert.deepEqual(result.photoCredits,{'https://photos.example/photo.jpg':{title:'Public photo',creator:'Artist',license:'CC BY'}});
});
test('exact and approximate duplicates default to skip, and close different names are possible, not exact',()=>{
 const incoming={countries:{Japan:{spots:[place('x','Tokyo Tower',35.6584,139.7454),place('y','Tokyo Towers',35.6585,139.7455),place('z','Different nearby POI',35.65841,139.74541),place('n','Unrelated',10,10)]}}};
 const review=sharing.review(base(),incoming);
 assert.deepEqual(review.map(r=>r.match.status),['already','possible','possible','new']);
 const decisions=new Map(review.map(r=>[r.key,r.match.status==='new'?'add':'skip']));
 assert.deepEqual(sharing.chosen(review,decisions).map(r=>r.spot.id),['n']);
 decisions.set(review[1].key,'copy');
 assert.deepEqual(sharing.chosen(review,decisions).map(r=>r.spot.id),['y','n']);
});
test('explicit copies retain receiver places, countries, private fields; receive unique IDs and reset personal flags',()=>{
 const existing=base(),original=structuredClone(existing),incoming={countries:{Japan:{code:'JPN',status:'want',spots:[place('a','Tokyo Tower',35.6584,139.7454,{notes:'shared note',photos:['https://images.example/test.jpg'],visited:true,starred:true})]},Italy:{code:'ITA',status:'visited',spots:[place('c','Rome',41.89,12.49)]}}};
 const review=sharing.review(existing,incoming),decisions=new Map(review.map(r=>[r.key,r.match.status==='new'?'add':'copy']));
 const scoped=sharing.selectedPayload(incoming,sharing.chosen(review,decisions));
 let i=0;const result=sharing.append(existing,scoped,{newId:()=>['a','new-a','new-b'][i++]});
 assert.deepEqual(existing,original);assert.deepEqual(result.countries.Japan.spots.slice(0,2),original.countries.Japan.spots);
 assert.equal(result.countries.Japan.status,'visited');assert.equal(result.countries.Italy.status,'none');
 const copied=result.countries.Japan.spots[2];assert.equal(copied.id,'new-a');assert.equal(copied.notes,'shared note');assert.equal(copied.starred,false);assert.equal(copied.visited,false);
 assert.equal(result.countries.Italy.spots[0].id,'new-b');assert.deepEqual(result.planning,original.planning);
});
test('different existing identity can invalidate a previously reviewed match',()=>{
 const incoming={countries:{Japan:{spots:[place('x','Tokyo Tower',35.6584,139.7454)]}}};
 const current=base(),before=sharing.review(current,incoming)[0];
 current.countries.Japan.spots[0].notes='new note';
 const after=sharing.review(current,incoming)[0];assert.notEqual(sharing.matchKey(before.match),sharing.matchKey(after.match));
});
test('prototype-like country keys cannot be copied',()=>{
 const data=JSON.parse('{"countries":{"__proto__":{"spots":[{"id":"x","name":"x"}]}}}');
 assert.deepEqual(sharing.allRefs(data),[]);assert.deepEqual(sharing.scopePayload(data,[{country:'__proto__',spotId:'x'}]).countries,{});
});
test('duplicates within a new incoming batch are also not silently added twice',()=>{
 const incoming={countries:{Japan:{spots:[place('x','Museum',10,10),place('y','Museum',10,10)]}}};
 const result=sharing.review({countries:{}},incoming);
 assert.deepEqual(result.map(row=>row.match.status),['new','possible']);
 assert.equal(result[1].match.withinShare,true);
});
