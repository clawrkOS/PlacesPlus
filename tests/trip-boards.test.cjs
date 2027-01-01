const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validDate,tripDraft,uniqueRefs,moveRef,setVisitDate,getTimeline,indexPlaces,makeRef,refKey}=require('../trip-boards.js');
const japan={country:'Japan',spotId:'sp_tokyo'},france={country:'France',spotId:'sp_paris'};
const sample=[
  {countryName:'Japan',spot:{id:'sp_tokyo',name:'Tokyo',visited:true}},
  {countryName:'France',spot:{id:'sp_paris',name:'Paris',visited:true}},
  {countryName:'Italy',spot:{id:'sp_rome',name:'Rome',visited:false}},
  {countryName:'Japan',spot:{id:'sp_osaka',name:'Osaka',visited:true}}
];
test('valid dates use actual calendar day boundaries',()=>{
  assert.equal(validDate('2024-02-29'),true);
  for(const value of ['2023-02-29','2024-04-31','2024-13-01','1','2024-1-01','invalid'])assert.equal(validDate(value),false);
});
test('trip naming, date order, explicit status and reference preservation',()=>{
  const old={id:'one',name:'Previous',status:'planned',places:[japan,france]};
  assert.equal(tripDraft({name:'Trip',startDate:'2026-02-02',endDate:'2026-02-01',status:'planned'},old).ok,false);
  assert.equal(tripDraft({name:' ',status:'planned'},old).ok,false);
  assert.equal(tripDraft({name:'Trip',status:'invalid'},old).ok,false);
  const result=tripDraft({id:'new',name:'  Next  ',startDate:'',endDate:'',status:'completed'},old);
  assert.deepEqual(result,{ok:true,trip:{id:'one',name:'Next',status:'completed',startDate:'',endDate:'',places:[japan,france]}});
  assert.deepEqual(old.places,[japan,france]);
});
test('reference dedupe and ordering are nonmutating and scoped',()=>{
  const source=[japan,france,japan,{country:'',spotId:'bad'}];
  assert.deepEqual(uniqueRefs(source),[japan,france]);
  assert.deepEqual(moveRef(source,japan,1),[france,japan]);
  assert.deepEqual(moveRef(source,japan,-1),[japan,france]);
  assert.equal(source.length,4);
  assert.equal(indexPlaces(sample).get(refKey(japan)).spot.name,'Tokyo');
  assert.deepEqual(makeRef(sample[1]),france);
});
test('explicit visits can be set, replaced, cleared; no fabricated date',()=>{
  const old=[{...japan,visitedOn:'2024-02-29'}];
  const next=setVisitDate(old,japan,'2025-01-12');
  assert.deepEqual(next,[{...japan,visitedOn:'2025-01-12'}]);
  assert.equal(old[0].visitedOn,'2024-02-29');
  assert.deepEqual(setVisitDate(next,japan,''),[]);
  assert.equal(setVisitDate(old,japan,'9999-01-01'),null);
  assert.equal(setVisitDate(old,japan,'2025-02-30'),null);
});
test('profile timeline only shows actually visited places, months descending, legacy visits undated',()=>{
  const result=getTimeline(sample,[
    {...france,visitedOn:'2024-12-01'},
    {...japan,visitedOn:'2025-03-09'},
    {country:'Italy',spotId:'sp_rome',visitedOn:'2025-04-01'}, // not visited
    {country:'France',spotId:'deleted',visitedOn:'2025-05-01'}
  ]);
  assert.deepEqual(result.months.map(x=>x.month),['2025-03','2024-12']);
  assert.deepEqual(result.months.flatMap(x=>x.entries.map(e=>e.spot.name)),['Tokyo','Paris']);
  assert.deepEqual(result.undated.map(e=>e.spot.name),['Osaka']);
  assert.equal(result.undated[0].date,'');
  assert.equal(sample[0].spot.visited,true);
});
