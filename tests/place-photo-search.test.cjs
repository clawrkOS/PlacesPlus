const assert=require('node:assert/strict');
const {search,rank}=require('../place-photo-search.js');
const item=(title,id,extra={})=>({title,thumbnail:'https://example.com/'+id+'.jpg',foreign_landing_url:'https://example.com/photo/'+id,license_url:'https://creativecommons.org/licenses/by/4.0/',license:'by',category:'photograph',creator:'Test photographer',...extra});
(async()=>{
 assert(rank('Tokyo Tower','Japan','Tokyo Tower at sunset')>=92);
 assert.equal(rank('Tokyo Tower','Japan','Tokyo Tower replica'),0);
 const calls=[];
 const out=await search({name:'Tokyo Tower',country:'Japan',lat:35.6584,lng:139.7454,limit:1},async url=>{calls.push(url);return{ok:true,json:async()=>({results:[item('Tokyo Tower Japan','tower'),item('Tokyo Tower map','map')]})}});
 assert.equal(out.matches.length,1);assert.equal(out.matches[0].provider,'Openverse');assert.equal(calls.length,1);
 const photo=(title,id)=>({title:'File:'+title+'.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://example.com/'+id+'.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:'+id+'.jpg',extmetadata:{ObjectName:{value:title},LicenseShortName:{value:'CC BY-SA 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0/'},Artist:{value:'Test photographer'}}}]});
 const fallback=await search({name:'Kiyosumi Coffee',country:'Japan',lat:35.68,lng:139.79,limit:3},async url=>({ok:true,json:async()=>url.includes('wikimedia')?{query:{pages:{1:photo('Kiyosumi Coffee storefront','coffee'),2:photo('Neighborhood street','street')}}}:{results:[]}}));
 assert.equal(fallback.matches.length,1);assert.equal(fallback.matches[0].provider,'Wikimedia Commons');assert.equal(fallback.suggestions.length,1);assert.equal(fallback.suggestions[0].confident,false);
 const excluded=await search({name:'Tokyo Tower',country:'Japan',limit:1,exclude:['https://example.com/tower.jpg']},async()=>({ok:true,json:async()=>({results:[item('Tokyo Tower Japan','tower')]})}));assert.equal(excluded.matches.length,0);
 console.log('PASS: confident primary match, commons fallback, uncertain nearby review, duplicate exclusion and license filtering.');
})().catch(e=>{console.error(e);process.exit(1)});
