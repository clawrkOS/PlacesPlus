// Parse and simplify the public country geometry off the UI thread. The overlay
// fades out before street level, so sub-pixel detail need not be sent to the map.
const SOURCES=[
 'https://raw.githubusercontent.com/datasets/geo-countries/master/data/countries.geojson',
 'https://raw.githubusercontent.com/holtzy/D3-graph-gallery/master/DATA/world.geojson'
];
// At the final visible country zoom, 0.008° is sub-pixel at the equator.
const ERROR_SQUARED=0.008*0.008;
function distanceSquared(p,a,b){
 const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
 const t=length?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0;
 return (p[0]-a[0]-t*dx)**2+(p[1]-a[1]-t*dy)**2;
}
function simplifyRing(ring){
 const round=pts=>pts.map(p=>[Math.round(p[0]*1e5)/1e5,Math.round(p[1]*1e5)/1e5]);
 if(ring.length<8)return round(ring);
 // Keep the closing coordinate and the extrema so country fit bounds and
 // antimeridian geometry have the same extent; never remove a small island.
 const last=ring.length-1,keep=new Uint8Array(ring.length);keep[0]=keep[last]=1;
 const extrema=[0,0,0,0];
 for(let i=1;i<last;i++){
  const p=ring[i];
  if(p[0]<ring[extrema[0]][0])extrema[0]=i;
  if(p[0]>ring[extrema[1]][0])extrema[1]=i;
  if(p[1]<ring[extrema[2]][1])extrema[2]=i;
  if(p[1]>ring[extrema[3]][1])extrema[3]=i;
 }
 const seeds=[...new Set([0,...extrema,last])].sort((a,b)=>a-b),work=[];
 for(let i=1;i<seeds.length;i++){keep[seeds[i]]=1;work.push([seeds[i-1],seeds[i]])}
 while(work.length){
  const [a,b]=work.pop();let max=ERROR_SQUARED,split=-1;
  for(let i=a+1;i<b;i++){const d=distanceSquared(ring[i],ring[a],ring[b]);if(d>max){max=d;split=i}}
  if(split>=0){keep[split]=1;work.push([a,split],[split,b])}
 }
 const reduced=ring.filter((_,i)=>keep[i]);return round(reduced.length>=4?reduced:ring);
}
self.onmessage=async event=>{
 const simplify=event.data?.simplify!==false;
 for(const url of SOURCES){
  try{
   const res=await fetch(url,{signal:AbortSignal.timeout(12000)});if(!res.ok)throw Error('Boundary request failed');
   const data=await res.json();if(!Array.isArray(data.features))throw Error('Invalid country geometry');
   if(simplify)for(const f of data.features){
    const g=f.geometry;if(!g)continue;
    if(g.type==='Polygon')g.coordinates=g.coordinates.map(simplifyRing);
    else if(g.type==='MultiPolygon')g.coordinates=g.coordinates.map(polygon=>polygon.map(simplifyRing));
   }
   self.postMessage({data});return;
  }catch(error){console.warn('Country geometry:',error.message)}
 }
 self.postMessage({error:'Country geometry unavailable'});
};
