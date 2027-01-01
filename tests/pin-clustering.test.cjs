const test=require('node:test'),assert=require('node:assert/strict');
test('distance clustering crosses cell boundaries and separates on zoom',async()=>{
 const {groupNearbyPins}=await import('../pin-clustering.js');
 const points=[{x:41,y:41},{x:43,y:43},{x:84,y:44},{x:200,y:200}];
 assert.deepEqual(groupNearbyPins(points,42).map(g=>g.length),[3,1]);
 for(let offset=-50;offset<=50;offset++)assert.deepEqual(groupNearbyPins(points.map(p=>({x:p.x+offset,y:p.y-offset})),42).map(g=>g.length),[3,1]);
 assert.deepEqual(groupNearbyPins(points.map(p=>({x:p.x*32,y:p.y*32})),42).map(g=>g.length),[1,1,1,1]);
 assert.deepEqual(groupNearbyPins([{x:0,y:0},{x:0,y:0}],42).map(g=>g.length),[2]);
});
