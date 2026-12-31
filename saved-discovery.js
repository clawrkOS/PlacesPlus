/* Saved Places views derived from the existing map. No extra data or permissions. */
(() => {
  const flatten = entries => entries.flatMap(({countryName, spots}) => spots.map(spot=>({countryName,spot})));
  const radians = degrees => degrees*Math.PI/180;
  function distanceKm(a,b) {
    if(![a.lat,a.lng,b.lat,b.lng].every(Number.isFinite))return Infinity;
    const dLat=radians(b.lat-a.lat),dLng=radians(b.lng-a.lng);
    const h=Math.sin(dLat/2)**2+Math.cos(radians(a.lat))*Math.cos(radians(b.lat))*Math.sin(dLng/2)**2;
    return 6371*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
  }
  function nearby(entries,center,limit=30){
    return flatten(entries).map(item=>({...item,distance:distanceKm(center,item.spot)})).filter(item=>Number.isFinite(item.distance)).sort((a,b)=>a.distance-b.distance || String(a.spot.name).localeCompare(String(b.spot.name))).slice(0,limit);
  }
  function collections(entries) {
    const all=flatten(entries), tags=new Map();
    const smart=[
      {key:'must-visit',label:'Must-visit',icon:'★',items:all.filter(x=>x.spot.starred)},
      {key:'untagged',label:'Without tags',icon:'·',items:all.filter(x=>!Array.isArray(x.spot.tags)||!x.spot.tags.some(t=>String(t).trim()))}
    ].filter(g=>g.items.length);
    for(const item of all){
      const seen=new Set();
      for(const raw of Array.isArray(item.spot.tags)?item.spot.tags:[]){
        const tag=String(raw).trim().replace(/^#+/,'').trim(); if(!tag)continue;
        const key=tag.toLowerCase();if(seen.has(key))continue;seen.add(key);
        if(!tags.has(key))tags.set(key,{key:'tag:'+key,label:'#'+tag,icon:'#',items:[]});
        tags.get(key).items.push(item);
      }
    }
    return [...smart,...[...tags.values()].sort((a,b)=>b.items.length-a.items.length||a.label.localeCompare(b.label))];
  }
  window.PlacesDiscovery={distanceKm,nearby,collections};
})();
