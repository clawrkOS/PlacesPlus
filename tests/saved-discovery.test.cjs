const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const context={window:{}};vm.runInNewContext(fs.readFileSync('saved-discovery.js','utf8'),context);
const {nearby,collections,distanceKm}=context.window.PlacesDiscovery;
const entries=[{countryName:'Japan',spots:[{id:'a',name:'A',lat:35,lng:139,starred:true,visited:true,tags:['#Coffee','#coffee']},{id:'b',name:'B',lat:36,lng:139,tags:['coffee','#View']},{id:'c',name:'C',tags:[]}]},{countryName:'France',spots:[{id:'d',name:'D',lat:48,lng:2,tags:['#view']}]}];
const before=JSON.stringify(entries);
assert.equal(nearby(entries,{lat:35,lng:139})[0].spot.id,'a');
assert.equal(nearby(entries,{lat:35,lng:139}).length,3);
assert.ok(distanceKm({lat:0,lng:179},{lat:0,lng:-179})<230);
assert.equal(collections(entries).find(g=>g.key==='tag:coffee').items.length,2);
assert.equal(collections(entries).find(g=>g.key==='must-visit').items.length,1);
assert.equal(collections(entries).find(g=>g.key==='visited-places').items.length,1);
assert.equal(collections(entries).find(g=>g.key==='untagged').items.length,1);
assert.equal(JSON.stringify(entries),before);
console.log('PASS: nearby distance, antimeridian, tag deduplication, smart collection, nonmutation.');
{
 const {findDuplicate}=context.window.PlacesDiscovery;
 const data={countries:{Japan:{spots:[{id:'tokyo',name:'Tokyo Tower',lat:35.6584,lng:139.7454}]} }};
 assert.equal(findDuplicate(data,{name:'TOKYO Tower',lat:35.6584,lng:139.7454}).spot.id,'tokyo');
 assert.equal(findDuplicate(data,{name:'Tokyo Tower',lat:35.7,lng:139.75}),null);
 assert.equal(findDuplicate(data,{name:'Another place',lat:35.6584,lng:139.7454}),null);
}
