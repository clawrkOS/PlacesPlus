/* Keep geocoder relevance, but disambiguate adjacent objects with the same name.
 * No extra network requests, no guessed location data and no mutation of results. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.PlacesSearch=api;
})(typeof window!=='undefined'?window:globalThis,function(){
 const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
 const name=place=>place?.name||String(place?.display_name||'').split(',')[0]||'Place';
 const category=place=>String(place?.class||place?.category||'').toLowerCase();
 const kind=place=>String(place?.type||place?.addresstype||'place').toLowerCase();
 const country=place=>normalize(place?.address?.country_code||place?.address?.country);
 const isRoadQuery=query=>/\b(street|road|avenue|boulevard|lane|highway|pedestrian|footpath|path|square|plaza|via|rue|straße|strasse|strada|calle)\b/i.test(query);
 const specific=new Set(['historic','tourism','amenity','shop','leisure','man_made','natural','railway','office','craft','aeroway']);
 function priority(place){
   const cat=category(place),type=kind(place);
   if(cat==='historic'||['monument','memorial','archaeological_site','museum','attraction','tower','castle','ruins'].includes(type))return 3;
   if(specific.has(cat))return 2;
   if(cat==='highway'||['pedestrian','footway','path','service','residential','road','cycleway'].includes(type))return -2;
   if(cat==='building'||type==='building')return -1;
   return 0;
 }
 function close(a,b){
   if(country(a)!==country(b))return false;
   const coords=[a?.lat,a?.lon,b?.lat,b?.lon].map(Number);
   if(!coords.every(Number.isFinite))return false;
   const [lat1,lon1,lat2,lon2]=coords;
   const dlat=(lat2-lat1)*111,dlon=((lon2-lon1+540)%360-180)*111*Math.cos((lat1+lat2)*Math.PI/360);
   return Math.hypot(dlat,dlon)<1;
 }
 function rank(results,query=''){
   const found=[],seen=new Set();
   for(const place of Array.isArray(results)?results:[]){
     if(!place||typeof place!=='object')continue;
     const key=place.osm_type&&place.osm_id?
       'osm:'+place.osm_type+':'+place.osm_id:
       [normalize(name(place)),category(place),kind(place),country(place),String(place.lat),String(place.lon)].join('|');
     if(seen.has(key))continue;seen.add(key);found.push(place);
   }
   if(isRoadQuery(query))return found;
   const visited=new Set();
   for(let i=0;i<found.length;i++){
     if(visited.has(i))continue;
     const indexes=[i];visited.add(i);
     for(let j=i+1;j<found.length;j++)if(!visited.has(j)&&normalize(name(found[i]))===normalize(name(found[j]))&&close(found[i],found[j])){
       indexes.push(j);visited.add(j);
     }
     if(indexes.length<2)continue;
     const group=indexes.map((index,order)=>({place:found[index],order})).sort((a,b)=>priority(b.place)-priority(a.place)||a.order-b.order);
     indexes.forEach((index,i)=>{found[index]=group[i].place;});
   }
   return found;
 }
 function typeLabel(place){
   const cat=category(place),type=kind(place);
   const labels={historic:'Landmark',archaeological_site:'Archaeological site',attraction:'Attraction',pedestrian:'Pedestrian area',footway:'Walking path',road:'Road',residential:'Residential road',cafe:'Café',fast_food:'Fast food',place_of_worship:'Place of worship',man_made:'Landmark',railway_station:'Train station',train_station:'Train station',city:'City',town:'Town',village:'Village',municipality:'Town',administrative:'Administrative area',yes:cat==='historic'?'Landmark':cat==='building'?'Building':'Place'};
   if(labels[type])return labels[type];
   if(cat==='historic'&&type==='building')return 'Landmark';
   const readable=type.replace(/[_-]/g,' ').trim();
   return readable?readable.charAt(0).toUpperCase()+readable.slice(1):'Place';
 }
 function locationLabel(place){
   const addr=place?.address||{},title=normalize(name(place));
   const parts=[addr.city||addr.town||addr.village||addr.municipality||addr.city_district,addr.state||addr.region,addr.country];
   const used=new Set();return parts.filter(part=>{const key=normalize(part);if(!key||key===title||used.has(key))return false;used.add(key);return true;}).join(', ');
 }
 return {rank,name,typeLabel,locationLabel};
});
