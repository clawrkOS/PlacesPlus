const test=require('node:test'),assert=require('node:assert/strict');
const {fragment,suggest,replaceFragment}=require('../tag-autocomplete.js');
test('tag suggestions match case-insensitive prefixes and prefer commonly used labels',()=>{
 const tags=['#architecture','#art','#architecture','#Art','#architecture','#night','#night-cat'];
 assert.deepEqual(suggest('AR',2,tags),['#architecture','#art']);
 assert.deepEqual(suggest('#N',2,tags),['#night','#night-cat']);
 assert.deepEqual(suggest('',0,tags),[]);
});
test('tags already elsewhere in the field are excluded',()=>{
 assert.deepEqual(suggest('#night #NI',10,['#night','#nightlife']),['#nightlife']);
});
test('selection replaces only current token and preserves separators',()=>{
 assert.deepEqual(replaceFragment('#night, ar #coffee',10,'#architecture'),{value:'#night, #architecture #coffee',caret:21});
 assert.deepEqual(replaceFragment('arch',4,'architecture'),{value:'#architecture ',caret:14});
 assert.deepEqual(replaceFragment('#night ar',9,'architecture'),{value:'#night #architecture ',caret:21});
});
test('no unsafe or non-token suggestions, and limits are respected',()=>{
 assert.deepEqual(suggest('#',1,['#abc','#b c','#d,e','#','##ABC','#z'],1),['#abc']);
 assert.deepEqual(suggest('xyz',3,['#abc']),[]);
});
test('Unicode tags preserve display label and use normalized case-insensitive key',()=>{
 assert.deepEqual(suggest('é',1,['#Été','#été','#espresso']),['#Été']);
});
