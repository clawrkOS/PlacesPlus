const {test}=require('node:test'),assert=require('node:assert/strict');
const D=require('../place-duplicates.js');
const spot=(id,name,lat,lng,mapsUrl)=>({id,name,lat,lng,mapsUrl,notes:'Preserve me',tags:['#memory'],photos:['existing-photo'],photoCredits:{'existing-photo':{source:'fixture'}}});
const db=(...spots)=>({countries:{Japan:{spots}}});
test('name normalization and proximity detect the existing place without mutating it',()=>{
  const original=spot('saved','Café Étoile!',35,139);
  const data=db(original),snapshot=JSON.stringify(data);
  const hit=D.findDuplicate(data,{name:'Cafe Etoile',lat:35.0001,lng:139});
  assert.equal(hit.spot.id,'saved');assert.equal(hit.confidence,'strong');assert.equal(JSON.stringify(data),snapshot);
});
test('distance alone, same-chain distant branches and missing coordinates do not match',()=>{
  const data=db(spot('one','Central Cafe',35,139));
  assert.equal(D.findDuplicate(data,{name:'Another business',lat:35,lng:139}),null);
  assert.equal(D.findDuplicate(data,{name:'Central Cafe',lat:35.1,lng:139}),null);
  assert.equal(D.findDuplicate(data,{name:'Central Cafe',lat:null,lng:null}),null);
});
test('similar multiword names need very close proximity and are marked tentative',()=>{
  const s=spot('one','Tokyo Tower',35,139);
  assert.equal(D.match({name:'Tokyo Tower Entrance',lat:35.0001,lng:139},s).confidence,'possible');
  assert.equal(D.match({name:'Tokyo Tower Entrance',lat:35.0005,lng:139},s),null);
  assert.equal(D.match({name:'Tower',lat:35,lng:139},s),null);
});
test('stable provider identity outranks differences in names or coordinates; query noise ignored',()=>{
  const a='https://www.google.com/maps/search/?api=1&query=Example&query_place_id=ChIJ123456789&utm_source=test';
  const b='https://maps.google.com/maps?place_id=ChIJ123456789&q=Other';
  const c='https://maps.google.com/maps?place_id=ChIJ987654321';
  assert.equal(D.match({name:'Other name',mapsUrl:b},spot('one','Example',35,139,a)).confidence,'strong');
  assert.equal(D.match({name:'Example',lat:35,lng:139,mapsUrl:c},spot('one','Example',35,139,a)),null);
  assert.equal(D.placeIdentity('https://www.google.com/maps/search/?api=1&query=35,139'),null);
  assert.equal(D.placeIdentity('https://example.com/maps?query_place_id=ChIJ123456789'),null);
  assert.equal(D.placeIdentity('javascript:alert(1)'),null);
});
test('short Google links, OSM object IDs and distinct ID namespaces',()=>{
  assert.equal(D.match({mapsUrl:'https://maps.app.goo.gl/Abcd1234?g_st=ic'},spot('one','Saved',35,139,'https://maps.app.goo.gl/Abcd1234')).reason,'Same map link');
  assert.ok(D.match({mapsUrl:'https://www.openstreetmap.org/node/12345#map=12/35/139'},spot('one','Saved',35,139,'https://openstreetmap.org/node/12345')));
  assert.equal(D.match({name:'Same',lat:35,lng:139,mapsUrl:'https://openstreetmap.org/way/12345'},spot('one','Same',35,139,'https://openstreetmap.org/node/12345')),null);
  assert.equal(D.placeIdentity('https://maps.app.goo.gl/'),null);
});
test('ranks strongest and nearest match, supports exclusion, validates coordinates, crosses date line',()=>{
  const a=spot('a','Same name',0,179.9999),b=spot('b','Same name',0,-179.9998);
  assert.equal(D.findDuplicate(db(a,b),{name:'Same name',lat:0,lng:-179.9999}).spot.id,'b');
  assert.equal(D.findDuplicate(db(a,b),{name:'Same name',lat:0,lng:-179.9999},{excludeId:'b'}).spot.id,'a');
  assert.ok(D.distanceMeters(a,b)<40);
  assert.equal(D.match({name:'Same name',lat:91,lng:0},a),null);
  assert.ok(D.detailText({countryName:'Japan',spot:a},'Sights').includes('Preserve me'));
  assert.ok(D.detailText({countryName:'Japan',spot:a},'Sights').includes('1 saved photo'));
});
