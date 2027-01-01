const test=require('node:test'),assert=require('node:assert/strict'),circle=require('../circle-sharing.js'),routes=require('../trip-routes.js'),sharing=require('../sharing-places.js');
const refs=[{country:'Japan',spotId:'a'},{country:'France',spotId:'b'}];
const data={countries:{Japan:{spots:[{id:'a',name:'Tokyo',category:'sight',lat:35,lng:139,notes:'private',photos:['https://example.com/photo'],visited:true}]},France:{spots:[{id:'b',name:'Paris',category:'cafe',lat:48,lng:2,starred:true}]},Italy:{spots:[{id:'c',name:'Rome',category:'sight',lat:41,lng:12}]}},planning:{private:1}};
test('strict allowlist: only selected names/categories/coords, no sender IDs/notes/photos/date/sidecar',()=>{
 const snapshot=circle.buildSnapshot(data,refs);assert(circle.validShare('points',snapshot));assert.deepEqual(snapshot.points.map(p=>p.name),['Tokyo','Paris']);
 assert.deepEqual(Object.keys(snapshot.points[0]).sort(),['category','country','key','lat','lng','name']);
 assert.equal(circle.buildSnapshot(data,[{country:'Japan',spotId:'missing'}]),null);
 assert.equal(circle.buildSnapshot(data,[refs[0],refs[0]]),null);
 const unsafe=structuredClone(snapshot);unsafe.points[0].notes='private';assert(!circle.validShare('points',unsafe));
});
test('ordered route snapshot retains valid transport and waypoints, omits unrelated data and rejects invalid leg shape',()=>{
 const legs=[{from:refs[0],to:refs[1],mode:'car',waypoints:[{lat:36,lng:138}]}];
 const snapshot=circle.buildSnapshot(data,refs,{kind:'trip',legs,routes});assert(circle.validShare('trip',snapshot));assert.deepEqual(snapshot.route,{stops:['p1','p2'],legs:[{from:'p1',to:'p2',mode:'car',waypoints:[{lat:36,lng:138}]}]});
 assert.equal(circle.buildSnapshot(data,refs,{kind:'trail',legs:[{...legs[0],mode:'flight'}],routes}),null);
});
test('accepted recipients only; pending, missing and duplicate identities excluded',()=>{
 assert.deepEqual(circle.acceptedPeople([{state:'pending',user_id:'x'},{state:'accepted',user_id:'friend'},{state:'accepted',user_id:'friend'},{state:'accepted',user_id:null}]).map(p=>p.user_id),['friend']);
});
test('route import maps explicit existing link and copy without overwritten data, validates journal and preserves order',()=>{
 const snapshot=circle.buildSnapshot(data,refs,{kind:'trip',legs:[{from:refs[0],to:refs[1],mode:'flight',waypoints:[]}],routes});
 const row={id:'share-1',title:'Across the world',kind:'trip',snapshot_version:1,snapshot};
 const payload=circle.toLegacy(row,x=>x),review=sharing.review(data,payload);assert(review.every(r=>r.match.status==='already'));
 const decisions=new Map(review.map((r,i)=>[r.key,i===0?'link':'copy']));let i=0;
 const plan=circle.importPlan(row,review,decisions,()=>['new-paris','new-trip'][i++]);
 assert.deepEqual(plan.trip.places,[{country:'Japan',spotId:'a'},{country:'France',spotId:'new-paris'}]);
 assert.equal(plan.trip.legs[0].mode,'flight');assert.equal(plan.additions.length,1);
 const journal={owner:'friend',shareId:row.id,phase:'prepared',mapping:plan.mapping,expected:plan.expected,trip:plan.trip};assert(circle.validateJournal(row,journal,'friend'));assert(!circle.validateJournal(row,journal,'other'));
 assert(circle.matchingPlace(data,plan.expected[0]));assert(!circle.matchingPlace(data,plan.expected[1]));
 decisions.set(review[1].key,'skip');assert.equal(circle.importPlan(row,review,decisions,()=> 'test'),null);
});
