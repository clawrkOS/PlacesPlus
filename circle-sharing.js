/* Private circle snapshots. Strict client validation mirrors the draft server; never authorization. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PlacesCircleSharing=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
// Client mirror of share-rpcs.DRAFT.sql. Never use as authorization.
const LIMITS=Object.freeze({points:200,waypoints:40,bytes:262144});
const kinds=new Set(['points','trip','trail']),modes=new Set(['walk','car','bus','train','flight','boat']);
const exact=(v,names)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)&&
 Reflect.ownKeys(v).length===names.length&&names.every(k=>Object.hasOwn(v,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value')&&Object.getOwnPropertyDescriptor(v,k).enumerable);
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const safeText=(v,n)=>typeof v==='string'&&Array.from(v).length>=1&&Array.from(v).length<=n&&v.trim().length>0&&!/[\x00-\x1f\x7f-\x9f]/.test(v);
const coords=v=>typeof v.lat==='number'&&Number.isFinite(v.lat)&&v.lat>=-90&&v.lat<=90&&typeof v.lng==='number'&&Number.isFinite(v.lng)&&v.lng>=-180&&v.lng<=180;
const arr=(v,min,max)=>Array.isArray(v)&&v.length>=min&&v.length<=max&&Array.from({length:v.length},(_,i)=>Object.hasOwn(v,i)).every(Boolean)&&Reflect.ownKeys(v).length===v.length+1;
function validShare(kind,v){
 try{
  if(!kinds.has(kind)||!exact(v,kind==='points'?['points']:['points','route'])||!arr(v.points,1,LIMITS.points))return false;
  const keys=new Set();
  for(const p of v.points){
   if(!exact(p,['key','country','name','category','lat','lng'])||!key(p.key)||keys.has(p.key)||!safeText(p.country,100)||!safeText(p.name,200)||!safeText(p.category,100)||!coords(p))return false;
   keys.add(p.key);
  }
  if(kind!=='points'){
   const r=v.route;
   if(!exact(r,['stops','legs'])||!arr(r.stops,2,LIMITS.points)||r.stops.length!==keys.size||!arr(r.legs,r.stops.length-1,r.stops.length-1))return false;
   const seen=new Set();
   for(const s of r.stops){if(!key(s)||!keys.has(s)||seen.has(s))return false;seen.add(s);}
   for(const [i,l] of r.legs.entries()){
    if(!exact(l,['from','to','mode','waypoints'])||l.from!==r.stops[i]||l.to!==r.stops[i+1]||
       !(l.mode===null||modes.has(l.mode))||!arr(l.waypoints,0,LIMITS.waypoints)||
       (l.waypoints.length&&(l.mode===null||l.mode==='flight'||l.mode==='boat')))return false;
    if(l.waypoints.some(p=>!exact(p,['lat','lng'])||!coords(p)))return false;
   }
  }
  // PostgreSQL jsonb::text adds separator spaces; reserve margin client-side.
  return new TextEncoder().encode(JSON.stringify(v)).length<=LIMITS.bytes-8192;
 }catch{return false;}
}
// This builder accepts only explicitly selected sanitized canonical coordinates
// and route stops, strips all unused metadata, and rejects unresolved refs.
function buildPoints(places){
 if(!Array.isArray(places)||places.length>LIMITS.points)return null;
 const points=places.map((p,i)=>({key:'p'+(i+1),country:p.country,name:p.name,category:p.category,lat:p.lat,lng:p.lng}));
 const result={points};return validShare('points',result)?result:null;
}
const refKey=r=>JSON.stringify([r?.country,r?.spotId]);
function resolve(data,refs){
 if(!Array.isArray(refs)||!refs.length||refs.length>LIMITS.points)return null;
 const seen=new Set(),out=[];
 for(const ref of refs){
  if(!ref||typeof ref.country!=='string'||typeof ref.spotId!=='string'||['__proto__','prototype','constructor'].includes(ref.country)||seen.has(refKey(ref)))return null;
  const records=data?.countries?.[ref.country]?.spots;
  const matches=Array.isArray(records)?records.filter(p=>p?.id===ref.spotId):[];
  if(matches.length!==1)return null;
  seen.add(refKey(ref));out.push({country:ref.country,spot:matches[0]});
 }
 return out;
}
function buildSnapshot(data,refs,{kind='points',legs=[],routes,categoryLabel}={}){
 const selected=resolve(data,refs);
 if(!selected)return null;
 const payload=buildPoints(selected.map(({country,spot})=>({country,name:spot.name,category:categoryLabel?.(spot.category,spot)||spot.category||'other',lat:spot.lat,lng:spot.lng})));
 if(!payload)return null;
 if(kind!=='points'){
  if(!routes||refs.length<2||!Array.isArray(legs))return null;
  const canonical=routes.legsFor(refs,legs),stops=payload.points.map(p=>p.key);
  // The route model prunes invalid legs and unknown references. Refuse any
  // supplied leg that was pruned rather than silently changing shared shape.
  if(canonical.length!==refs.length-1||legs.some(leg=>{
   const expected=canonical.find(c=>refKey(c.from)===refKey(leg?.from)&&refKey(c.to)===refKey(leg?.to));
   return !expected||expected.mode!==leg.mode||JSON.stringify(expected.waypoints)!==JSON.stringify(leg.waypoints||[]);
  }))return null;
  payload.route={stops,legs:canonical.map((leg,i)=>({from:stops[i],to:stops[i+1],mode:leg.mode,waypoints:leg.waypoints.map(p=>({lat:p.lat,lng:p.lng}))}))};
 }
 return validShare(kind,payload)?payload:null;
}
const virtualId=(id,pointKey)=>'circle_'+id+'_'+pointKey;
function toLegacy(row,categoryFor){
 if(!row||!key(row.id)||row.snapshot_version!==1||!validShare(row.kind,row.snapshot))return null;
 const countries={};
 for(const point of row.snapshot.points){
  if(['__proto__','prototype','constructor'].includes(point.country))return null;
  if(!Object.hasOwn(countries,point.country))countries[point.country]={status:'none',code:'',spots:[]};
  countries[point.country].spots.push({id:virtualId(row.id,point.key),name:point.name,category:categoryFor?.(point.category)||'other',lat:point.lat,lng:point.lng,notes:'',tags:[],photos:[],photoCredits:{}});
 }
 return {countries,customCategories:[]};
}
function makeTrip(row,mapping,tripId){
 if(!row||!['trip','trail'].includes(row.kind)||!validShare(row.kind,row.snapshot)||!tripId)return null;
 const places=row.snapshot.route.stops.map(k=>mapping[k]);
 if(places.some(p=>typeof p?.country!=='string'||typeof p?.spotId!=='string'||!p.country||!p.spotId)||new Set(places.map(refKey)).size!==places.length)return null;
 const legs=row.snapshot.route.legs.filter(l=>l.mode!==null).map(l=>({from:mapping[l.from],to:mapping[l.to],mode:l.mode,waypoints:l.waypoints.map(p=>({lat:p.lat,lng:p.lng}))}));
 return {id:tripId,name:(row.title||'Shared route').trim().slice(0,80)||'Shared route',status:'planned',startDate:'',endDate:'',places,legs};
}
function acceptedPeople(rows){
 if(!Array.isArray(rows))return [];
 const seen=new Set();return rows.filter(r=>r?.state==='accepted'&&typeof r.user_id==='string'&&r.user_id&&!seen.has(r.user_id)&&seen.add(r.user_id));
}
function importPlan(row,review,decisions,newId){
 if(!row?.snapshot?.route||!Array.isArray(review)||typeof newId!=='function')return null;
 const mapping={},expected=[],additions=[];
 for(const p of row.snapshot.points){
  const entry=review.find(r=>r.spot.id===virtualId(row.id,p.key));
  if(!entry)return null;
  const decision=decisions.get(entry.key);
  if(decision==='link'&&entry.match.status!=='new'&&!entry.match.withinShare){
   const own=entry.match.spot;mapping[p.key]={country:entry.match.country,spotId:own.id};
   expected.push({key:p.key,country:entry.match.country,spotId:own.id,name:own.name,lat:own.lat,lng:own.lng,created:false});
  }else if(decision===(entry.match.status==='new'?'add':'copy')){
   const id=newId();if(typeof id!=='string'||!id)return null;
   mapping[p.key]={country:entry.country,spotId:id};
   expected.push({key:p.key,country:entry.country,spotId:id,name:entry.spot.name,lat:entry.spot.lat,lng:entry.spot.lng,created:true});
   additions.push({entry,id});
  }else return null;
 }
 const trip=makeTrip(row,mapping,newId());
 return trip?{mapping,expected,additions,trip}:null;
}
function matchingPlace(data,e){
 const current=data?.countries?.[e.country]?.spots?.find(p=>p.id===e.spotId);
 return !!current&&current.name===e.name&&(current.lat??null)===(e.lat??null)&&(current.lng??null)===(e.lng??null);
}
function validateJournal(row,journal,owner){
 if(!journal||journal.owner!==owner||journal.shareId!==row.id||!['prepared','pointsWritten','complete'].includes(journal.phase)||!journal.mapping||!Array.isArray(journal.expected)||journal.expected.length!==row.snapshot.points.length)return false;
 const trip=makeTrip(row,journal.mapping,journal.trip?.id);
 if(!trip||JSON.stringify(trip)!==JSON.stringify(journal.trip))return false;
 return row.snapshot.points.every(p=>{
  const e=journal.expected.find(q=>q?.key===p.key),ref=journal.mapping[p.key];
  return e&&typeof e.created==='boolean'&&e.country===ref?.country&&e.spotId===ref?.spotId&&typeof e.name==='string'&&(!e.created||e.country===p.country&&e.name===p.name&&e.lat===p.lat&&e.lng===p.lng);
 });
}
return {validShare,buildPoints,buildSnapshot,resolve,toLegacy,makeTrip,acceptedPeople,virtualId,importPlan,matchingPlace,validateJournal,LIMITS};
});
