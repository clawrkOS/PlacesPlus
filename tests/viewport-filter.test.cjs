const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeBounds,readMapBounds,contains,create}=require('../saved-viewport-filter.js');
const bounds=(west,east,south=-20,north=20)=>({west,east,south,north});
const spot=(lat,lng)=>({lat,lng});
const adapter=r=>({getWest:()=>r.west,getEast:()=>r.east,getSouth:()=>r.south,getNorth:()=>r.north});
test('normal extent, inclusive edges, invalid coordinates and no mutation',()=>{
 const b=normalizeBounds(bounds(-20,20));
 const record=Object.freeze(spot(10,15));assert.equal(contains(b,record),true);
 assert.equal(contains(b,spot(-20,-20)),true);assert.equal(contains(b,spot(20,20)),true);
 for(const x of [spot(21,0),spot(0,21),spot(0,NaN),spot(91,0),{lat:'1',lng:2},{},null])assert.equal(contains(b,x),false);
 assert.deepEqual(record,spot(10,15));assert.equal(normalizeBounds(bounds(0,Infinity)),null);
});
test('antimeridian and unwrapped world copies select identical pins',()=>{
 for(const b of [bounds(170,-170),bounds(170,190),bounds(-190,-170),bounds(530,550)]){
  const n=normalizeBounds(b);for(const lng of [170,175,180,-180,-175,-170,535])assert.equal(contains(n,spot(0,lng)),true);
  for(const lng of [0,165,-165])assert.equal(contains(n,spot(0,lng)),false);
 }
});
test('full-world extent includes all longitudes only inside latitude band',()=>{
 for(const b of [bounds(-180,180),bounds(-200,200),bounds(180,-180),bounds(-540,540)]){
  const n=normalizeBounds(b);assert.equal(n.width,360);
  for(const lng of [-720,-180,0,180,900])assert.equal(contains(n,spot(0,lng)),true);
  assert.equal(contains(n,spot(25,0)),false);
 }
});
test('works with native MapLibre and Leaflet bounds, unavailable and collapsed map',()=>{
 const b=adapter(bounds(1,2,3,4));
 assert.deepEqual(readMapBounds({gl:{getBounds:()=>b},getSize:()=>({x:100,y:100})}),normalizeBounds(bounds(1,2,3,4)));
 assert.deepEqual(readMapBounds({getBounds:()=>b}),normalizeBounds(bounds(1,2,3,4)));
 assert.equal(readMapBounds({getSize:()=>({x:0,y:100}),getBounds:()=>b}),null);
 assert.equal(readMapBounds({getBounds:()=>{throw Error('not ready')}}),null);
});
test('controller ignores in-flight movement and invalid resizes, resets session safely',()=>{
 let current=null,moving=false;
 const map={gl:{getBounds:()=>current?adapter(current):null,isMoving:()=>moving},getSize:()=>({x:100,y:100})};
 const f=create(map);
 assert.equal(f.available,false);assert.equal(f.set(true),false);assert.equal(f.matches(spot(0,0)),true);
 current=bounds(0,10);assert.ok(f.refresh());assert.equal(f.set(true),true);
 assert.ok(f.matches(spot(0,5)));assert.equal(f.matches(spot(0,30)),false);
 f.start();moving=true;current=bounds(20,40);
 assert.equal(f.refresh(),false);assert.ok(f.matches(spot(0,5)));
 moving=false;assert.ok(f.refresh(true));assert.ok(f.matches(spot(0,30)));assert.equal(f.matches(spot(0,5)),false);
 current=null;assert.equal(f.refresh(),false);assert.ok(f.matches(spot(0,30)));
 assert.equal(f.set(false),true);assert.ok(f.matches({}));assert.equal(create(map).enabled,false);
});
