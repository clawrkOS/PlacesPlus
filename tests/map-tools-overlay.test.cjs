const {test}=require('node:test');
const assert=require('node:assert/strict');
const G=require('../map-tools-overlay.js').geometry;
const p=(lat,lng)=>({lat,lng});
const xy=(x,y)=>({x,y});
test('unwrap paths continuously through the dateline and nearest world copy',()=>{
 const input=[p(1,179),p(2,-179),p(3,-176),p(4,179)];
 assert.deepEqual(G.unwrapPath(input,175).map(q=>q.lng),[179,181,184,179]);
 assert.deepEqual(G.unwrapPath(input,-175).map(q=>q.lng),[-181,-179,-176,-181]);
 assert.deepEqual(G.unwrapPath(input,535).map(q=>q.lng),[539,541,544,539]);
 assert.deepEqual(input,[p(1,179),p(2,-179),p(3,-176),p(4,179)]);
 assert.deepEqual(G.unwrapPath([p(91,0)],0),[]);
});
test('manual ground legs stay straight; flights visibly rise and reverse consistently',()=>{
 const a=xy(0,100),b=xy(200,100);
 const c=G.flightControl(a,b),reverse=G.flightControl(b,a),mid=G.curveMid(a,c,b);
 assert.deepEqual(c,reverse);assert.equal(c.x,100);assert.ok(c.y<100);assert.ok(mid.y<90);
 const ground=G.geometry([a,xy(110,140),b]),flight=G.geometry([a,b],true);
 assert.equal(ground.d,'M0 100 L110 140 L200 100');assert.match(flight.d,/ Q/);
 assert.ok(G.flightControl(xy(100,0),xy(100,150)).x>100);
 assert.deepEqual(G.flightControl(a,a),a);
});
test('area closes only when requested and bounds include flight control point',()=>{
 const points=[xy(10,20),xy(30,20),xy(30,40)];
 assert.equal(G.geometry(points,false,false).d,'M10 20 L30 20 L30 40');
 assert.equal(G.geometry(points,false,true).d,'M10 20 L30 20 L30 40 Z');
 assert.equal(G.geometry([xy(1,2),xy(2,3)],false,true).d,'M1 2 L2 3');
 const g=G.geometry([xy(0,100),xy(200,100)],true);assert.ok(g.minY<100);assert.equal(g.maxY,100);
});
test('wrapped projection gets corrected to the continuous route world',()=>{
 const width=1024,center=179;
 const wrap=lng=>((lng+180)%360+360)%360-180;
 const map={project:([lat,lng])=>xy(lng*width/360,-lat),latLngToContainerPoint:([lat,lng])=>xy(400+(wrap(lng)-center)*width/360,250-lat)};
 const P=G.projector(map,{center:p(0,center),w:800,h:500,zoom:2});
 assert.equal(P.width,width);const a=P.project(p(0,179)),b=P.project(p(0,181));
 assert.ok(Math.abs(a.x-400)<.001);assert.ok(Math.abs(b.x-a.x-width*2/360)<.001);
});
test('world-copy culling shows all nearby copies without drawing offscreen geometry',()=>{
 const g=G.geometry([xy(100,100),xy(200,100)]);
 assert.deepEqual(G.copyOffsets(g,500,800,400),[0,500]);
 assert.deepEqual(G.copyOffsets(g,500,1600,400),[0,500,1000,1500]);
 assert.deepEqual(G.copyOffsets({...g,minY:-100,maxY:-50},500,800,400),[]);
 const wrapped=G.geometry([xy(-450,100),xy(-350,100)]);assert.deepEqual(G.copyOffsets(wrapped,500,800,400),[500,1000]);
 assert.ok(G.copyOffsets(g,2,2000,400).length<=11);
});
test('snapshot uses safe local copies and chooses actual mode icon families',()=>{
 assert.equal(G.modeOf('bus'),'bus');assert.equal(G.modeOf('drive'),'car');assert.equal(G.modeOf('airplane'),'flight');assert.equal(G.modeOf(null),'ground');
 const raw={closed:false,routes:[{mode:'flight',points:[p(0,179),p(1,-179)]},{mode:'car',points:[p(1,NaN)]}],measure:[p(0,1)],polygon:[p(0,0),p(1,0),p(1,1)]};
 const data=G.snapshot(raw);assert.equal(data.routes.length,1);assert.equal(data.closed,false);
 raw.routes[0].points[0].lat=40;assert.equal(data.routes[0].points[0].lat,0);
 assert.equal(G.snapshot({polygon:[p(0,0)]}).closed,true);
});
