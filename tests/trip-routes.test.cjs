const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const R=require('../trip-routes.js');
const A={country:'Japan',spotId:'same'},B={country:'France',spotId:'same'},C={country:'Italy',spotId:'c'},D={country:'Egypt',spotId:'d'};
const p=(lat,lng)=>({lat,lng});
const refs=[A,B,C];
const point=p(35.1,139.2);
const configured=(from,to,mode,waypoints=[])=>({from,to,mode,waypoints});
function immutable(value){const before=JSON.stringify(value);return ()=>assert.equal(JSON.stringify(value),before);}

test('mode catalogue includes exactly six modes, no false inferred default',()=>{
  assert.deepEqual(R.MODES.map(x=>x.id),['walk','car','bus','train','flight','boat']);
  assert.equal(R.DEFAULT_MODE,null);
  assert.ok(R.MODES.every(x=>x.label&&x.icon));
  assert.deepEqual(R.legsFor(refs),[configured(A,B,null),configured(B,C,null)]);
  assert.deepEqual(R.explicitLegs(refs),[]);
});
test('safeRefs uses exact composite identity, clones, rejects invalid and duplicates',()=>{
  const input=[null,A,{...A,id:'extra'},B,'bad',{country:'',spotId:'x'},C,{country:'Japan',spotId:''}];
  const unchanged=immutable(input);
  const actual=R.safeRefs(input);
  assert.deepEqual(actual,[A,B,C]);
  assert.notEqual(actual[0],A);
  actual[0].country='changed';assert.equal(A.country,'Japan');
  assert.notEqual(R.refKey(A),R.refKey(B));
  assert.notEqual(R.legKey(A,B),R.legKey(B,A));
  unchanged();
});
test('restore preserves exact directed pair, rejects stale, nonadjacent and malformed',()=>{
 const stored=[
   configured(B,A,'car',[point]),
   configured(A,C,'bus',[point]),
   configured(A,D,'walk',[point]),
   {from:A,to:B,mode:'bike',waypoints:[point]},
   configured(A,B,'train',[point]),
   configured(A,B,'bus',[p(10,10)]),
   configured(B,C,'flight',[point]),
   null
 ];
 const unchanged=immutable(stored);
 assert.deepEqual(R.legsFor(refs,stored),[configured(A,B,'train',[point]),configured(B,C,'flight')]);
 assert.deepEqual(R.explicitLegs([B,A,C],stored),[configured(B,A,'car',[point]),configured(A,C,'bus',[point])]);
 assert.deepEqual(R.explicitLegs([C,B,A],[configured(A,B,'train',[point]),configured(B,C,'flight')]),[]);
 unchanged();
});
test('setMode returns full explicit array, preserves others, clearing or changing mode is safe',()=>{
 const stored=[configured(A,B,'walk',[point]),configured(B,C,'boat')];
 const unchanged=immutable(stored);
 const changed=R.setMode(refs,stored,A,B,'train');
 assert.deepEqual(changed,[configured(A,B,'train',[point]),configured(B,C,'boat')]);
 assert.deepEqual(R.setMode(refs,changed,A,B,'flight'),[configured(A,B,'flight'),configured(B,C,'boat')]);
 assert.deepEqual(R.setMode(refs,changed,A,B,null),[configured(B,C,'boat')]);
 assert.deepEqual(R.setMode(refs,changed,A,B,''),[configured(B,C,'boat')]);
 assert.equal(R.setMode(refs,stored,B,A,'car'),null);
 assert.equal(R.setMode(refs,stored,A,C,'car'),null);
 assert.equal(R.setMode(refs,stored,A,B,'hovercraft'),null);
 unchanged();
});
test('manually placed ground waypoints validate whole update, cap count, clone and erase safely',()=>{
 const points=[point,p(36,140)],base=[configured(A,B,'bus'),configured(B,C,'train',[p(5,6)])];
 const unchanged=immutable(base);
 const next=R.setWaypoints(refs,base,A,B,points);
 assert.deepEqual(next,[configured(A,B,'bus',points),configured(B,C,'train',[p(5,6)])]);
 assert.notEqual(next[0].waypoints[0],point);
 assert.equal(R.setWaypoints(refs,base,A,B,[point,p(100,0)]),null);
 assert.equal(R.setWaypoints(refs,base,A,B,Array.from({length:41},()=>point)),null);
 assert.equal(R.setWaypoints(refs,base,A,B,Array(1)),null);
 assert.equal(R.setWaypoints(refs,base,B,A,points),null);
 assert.equal(R.setWaypoints(refs,[configured(A,B,'flight')],A,B,points),null);
 assert.equal(R.setWaypoints(refs,[],A,B,points),null);
 assert.deepEqual(R.setWaypoints(refs,next,A,B,[]),base);
 assert.equal(R.setWaypoints(refs,base,A,B,Array.from({length:40},()=>point))[0].waypoints.length,40);
 assert.deepEqual(R.legsFor(refs,[configured(A,B,'car',[point,p(0,181)])])[0],configured(A,B,'car'));
 unchanged();
});
test('point validation strict, map world wrap explicit and longitude shortest changes',()=>{
 assert.equal(R.validPoint(p(90,180)),true);
 assert.equal(R.validPoint(p(-90,-180)),true);
 for(const bad of [null,p(NaN,2),p(91,0),p(0,181),p(0,Infinity),p('1',2),[1,2]])assert.equal(R.validPoint(bad),false);
 assert.deepEqual(R.normalizePoint(p(10,181)),p(10,-179));
 assert.deepEqual(R.normalizePoint(p(10,-181)),p(10,179));
 assert.equal(R.normalizePoint(p(91,540)),null);
 assert.equal(R.shortestLongitudeDelta(179,-179),2);
 assert.equal(R.shortestLongitudeDelta(-179,179),-2);
 assert.equal(R.shortestLongitudeDelta(0,180),180);
 assert.equal(R.shortestLongitudeDelta(180,0),-180);
 assert.equal(R.shortestLongitudeDelta(NaN,1),null);
});
test('great-circle endpoint and manually segmented distances are bounded and antimeridian-safe',()=>{
 const close=(actual,expect,tolerance=0.02)=>assert.ok(Math.abs(actual-expect)<tolerance,actual+' != '+expect);
 close(R.distanceKm(p(0,0),p(0,1)),111.195);
 close(R.distanceKm(p(0,179),p(0,-179)),222.39);
 close(R.distanceKm(p(0,0),p(0,180)),Math.PI*R.EARTH_RADIUS_KM);
 assert.equal(R.distanceKm(p(0,0),p(0,0)),0);
 assert.equal(R.distanceKm(p(0,201),p(0,0)),null);
 close(R.pathDistanceKm([p(0,179),p(0,-179),p(1,-179)]),333.585);
 assert.equal(R.pathDistanceKm([]),0);
 assert.equal(R.pathDistanceKm([p(1,1)]),0);
 assert.equal(R.pathDistanceKm([p(1,1),null]),null);
 assert.deepEqual(R.unwrapPath([p(0,179),p(0,-179),p(0,-178),p(0,179)]),[p(0,179),p(0,181),p(0,182),p(0,179)]);
 assert.equal(R.unwrapPath([p(0,0),p(0,181)]),null);
});
test('polygon clockwise, reversed, inclusive edges, closed ring, concavity',()=>{
 const ring=[p(0,0),p(0,10),p(10,10),p(10,0)];
 for(const copy of [ring,ring.slice().reverse(),[...ring,ring[0]]]){
  assert.equal(R.polygonContains(p(5,5),copy),true);
  assert.equal(R.polygonContains(p(0,5),copy),true);
  assert.equal(R.polygonContains(p(10,10),copy),true);
  assert.equal(R.polygonContains(p(5,11),copy),false);
 }
 const concave=[p(0,0),p(0,10),p(4,10),p(4,4),p(10,4),p(10,0)];
 assert.equal(R.polygonContains(p(2,8),concave),true);
 assert.equal(R.polygonContains(p(8,8),concave),false);
 assert.equal(R.polygonContains(p(4,4),concave),true);
});
test('polygon across antimeridian selects small intended region, not the opposite hemisphere',()=>{
 const ring=[p(-10,170),p(-10,-170),p(10,-170),p(10,170)];
 for(const copy of [ring,ring.slice().reverse(),[...ring,ring[0]]]){
  for(const lng of [175,-175,180,-180,170,-170])assert.equal(R.polygonContains(p(0,lng),copy),true);
  for(const lng of [0,160,-160])assert.equal(R.polygonContains(p(0,lng),copy),false);
  assert.equal(R.polygonContains(p(20,179),copy),false);
 }
 assert.equal(R.polygonContains(p(0,180),[p(0,0),p(0,120),p(10,-120)]),false); // ambiguous world winding
 assert.equal(R.polygonContains(p(0,0),[p(0,0),p(0,1),p(0,2)]),false);
 assert.equal(R.polygonContains(p(0,0),[p(0,0),p(0,181),p(1,2)]),false);
 assert.equal(R.polygonContains(p(0,0),[]),false);
});
test('legacy and independent route data remain unmutated through edits and pruning',()=>{
 const legacy={id:'trip',name:'Legacy',status:'planned',places:refs,arbitrary:{notes:['personal']}};
 const unchanged=immutable(legacy);
 const legs=R.setMode(legacy.places,legacy.legs,A,B,'bus');
 const edited={...legacy,legs};
 assert.deepEqual(legacy.legs,undefined);
 assert.deepEqual(edited.arbitrary,legacy.arbitrary);
 assert.deepEqual(R.explicitLegs([A,C],edited.legs),[]);
 assert.deepEqual(R.explicitLegs([A,B,C,D],edited.legs),legs);
 unchanged();
});
test('classic browser script exports same API without storage/network dependencies',()=>{
 const window={};
 vm.runInNewContext(fs.readFileSync(require.resolve('../trip-routes.js'),'utf8'),{window});
 const api=window.PlacesTripRoutes;
 assert.equal(api.DEFAULT_MODE,null);
 assert.equal(JSON.stringify(api.legsFor([A,B])),JSON.stringify([configured(A,B,null)]));
 assert.equal(api.polygonContains(p(0,180),[p(-5,175),p(-5,-175),p(5,-175),p(5,175)]),true);
});

test('area estimates latitude/longitude selection consistently across antimeridian',()=>{
 const one=[p(0,0),p(0,1),p(1,1),p(1,0)];
 const expected=R.EARTH_RADIUS_KM**2*(Math.PI/180)*Math.sin(Math.PI/180);
 assert.ok(Math.abs(R.polygonAreaKm2(one)-expected)<0.001);
 const ring=[p(-10,170),p(-10,-170),p(10,-170),p(10,170)];
 const normal=[p(-10,-10),p(-10,10),p(10,10),p(10,-10)];
 const area=R.polygonAreaKm2(ring);
 assert.ok(Math.abs(area-R.polygonAreaKm2(normal))<0.001);
 assert.ok(Math.abs(area-R.polygonAreaKm2(ring.slice().reverse()))<0.001);
 assert.ok(Math.abs(area-R.polygonAreaKm2([...ring,ring[0]]))<0.001);
 assert.equal(R.polygonAreaKm2([p(0,0),p(0,120),p(10,-120)]),null);
 assert.equal(R.polygonAreaKm2([p(0,0),p(0,1),p(0,2)]),0);
 assert.equal(R.polygonAreaKm2([p(0,0),p(0,181),p(1,2)]),null);
 assert.equal(R.polygonAreaKm2([p(0,0),p(8,8),p(0,8),p(10,0)]),null); // self-intersection
 assert.equal(R.polygonAreaKm2([p(0,0),p(0,1),p(0,1),p(1,1)]),null); // repeated edge
});
