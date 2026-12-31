const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');const ctx={window:{}};vm.runInNewContext(fs.readFileSync('category-library.js','utf8'),ctx);vm.runInNewContext(fs.readFileSync('cloud-profiles.js','utf8'),ctx);const c=ctx.window.PlacesCategories;const tower={id:'custom_12345678',label:'Towers',emoji:'🗼',keywords:['man made tower','observation deck']};const data={countries:{},customCategories:[tower]};assert.equal(c.matchCustom('Tokyo Tower',data),tower.id);assert.equal(c.matchCustom('Skytree man_made=tower',data),tower.id);assert.equal(c.matchCustom('Towering waterfall',data),null);assert.equal(c.matchCustom('observation deck',data),tower.id);assert.equal(c.meta('sight',data).label,'Sights');assert.equal(c.sanitize({id:'__proto__',label:'X'}),null);assert.equal(c.meta(tower.id,data).label,'Towers');const shared={countries:{Japan:{spots:[{category:tower.id,categoryDefinition:tower}]}},customCategories:[tower,{id:'custom_87654321',label:'Private',keywords:[]}]};assert.equal(c.shareCategories(shared).customCategories.length,1);assert.equal(ctx.window.PlacesCloud.mergePlaces({countries:{}},shared).customCategories.length,2);console.log('PASS: custom category matching, metadata matching, plural handling, safe sharing and additive merge.');

// Updating a personal category keeps its ID and never mutates the stored input.
{
  const vmContext={window:{}};require('node:vm').runInNewContext(require('node:fs').readFileSync('category-library.js','utf8'),vmContext);
  const cat=vmContext.window.PlacesCategories, data={countries:{Japan:{spots:[{id:'spot',category:'custom_12345678'}]}},customCategories:[{id:'custom_12345678',label:'Towers',emoji:'🗼',keywords:['tower']}]};
  const original=JSON.stringify(data),out=cat.upsertCustomCategory(data,{id:'custom_12345678',label:'Observation towers',emoji:'🗼',keywords:['lookout','tower']});
  require('node:assert/strict').equal(out.length,1);require('node:assert/strict').equal(out[0].id,'custom_12345678');require('node:assert/strict').equal(out[0].label,'Observation towers');require('node:assert/strict').equal(JSON.stringify(data),original);
}
{
  const c={window:{}};require('node:vm').runInNewContext(require('node:fs').readFileSync('category-library.js','utf8'),c);
  const raw={id:'custom_12345678',label:'Towers',emoji:'🗼',keywords:[],color:'#A0BEDC'};
  require('node:assert/strict').equal(c.window.PlacesCategories.sanitize(raw).color,'#a0bedc');
  require('node:assert/strict').equal(c.window.PlacesCategories.sanitize({...raw,color:'invalid'}).color,'#b0d881');
}
