/* Scoped, additive private sharing. No network, storage or automatic merges. */
(function(root,factory){
  const api=factory(typeof module==='object'&&module.exports?require('./place-duplicates.js'):root.PlacesDuplicates);
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PlacesSharing=api;
})(typeof globalThis==='object'?globalThis:this,function(dups){
  'use strict';
  const badKey=k=>['__proto__','prototype','constructor'].includes(k);
  const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
  const clone=value=>JSON.parse(JSON.stringify(value));
  const string=(v,max=5000)=>typeof v==='string'?v.slice(0,max):'';
  const limit=(v,max)=>Array.isArray(v)?v.slice(0,max):[];
  const key=ref=>JSON.stringify([ref?.country,ref?.spotId]);
  function allRefs(data){
    const refs=[],seen=new Set();
    for(const [country,record] of Object.entries(object(data?.countries)?data.countries:{})){
      if(badKey(country))continue;
      for(const spot of Array.isArray(record?.spots)?record.spots:[]){
        if(typeof spot?.id!=='string'||!spot.id||!spot.name)continue;
        const ref={country,spotId:spot.id},k=key(ref);if(!seen.has(k)){seen.add(k);refs.push(ref);}
      }
    }
    return refs;
  }
  function safeUrl(raw){
    if(typeof raw!=='string'||!raw)return '';
    try{const u=new URL(raw);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?raw:'';}catch{return '';}
  }
  function safePhoto(raw,owner){
    if(typeof raw!=='string')return '';
    if(raw.startsWith('places-photo:')){
      const path=raw.slice('places-photo:'.length);
      if(!/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(path))return '';
      return !owner||path.startsWith(owner+'/')?raw:'';
    }
    if(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw)&&raw.length<=7340032&&!owner)return raw;
    // Only ordinary public HTTPS/HTTP links are kept; stored photo references are canonicalized first.
    const url=safeUrl(raw);if(!url)return '';
    const parsed=new URL(url);if(parsed.pathname.includes('/storage/v1/object/sign/'))return '';
    return url;
  }
  function cleanSpot(spot,photoOwner){
    const id=string(spot?.id,300),name=string(spot?.name,600).trim();
    if(!id||!name)return null;
    const photos=[],photoCredits={};
    for(const [i,raw] of limit(spot.photos,100).entries()){
      const url=safePhoto(raw,photoOwner);if(!url)continue;
      photos.push(url);
      const credit=Array.isArray(spot.photoCredits)?spot.photoCredits[i]:spot.photoCredits?.[raw];
      if(object(credit))photoCredits[url]=Object.fromEntries(Object.entries(credit).filter(([k,v])=>['source','licenseUrl','title','creator','license','provider'].includes(k)&&typeof v==='string').map(([k,v])=>[k,v.slice(0,2000)]));
    }
    const cleaned={id,name,category:string(spot.category,120)||'other',notes:string(spot.notes,50000),
      tags:limit(spot.tags,200).filter(v=>typeof v==='string').map(v=>v.slice(0,500)),
      lat:dups.hasCoordinates(spot)?spot.lat:null,lng:dups.hasCoordinates(spot)?spot.lng:null,photos,photoCredits};
    const url=safeUrl(spot.mapsUrl);if(url)cleaned.mapsUrl=url;
    if(object(spot.categoryDefinition)&&!badKey(spot.categoryDefinition.id))cleaned.categoryDefinition=clone(spot.categoryDefinition);
    return cleaned;
  }
  function scopePayload(data,refs,{photoOwner,categories}={}){
    const requested=new Set((refs||[]).map(key)),countries={},usedCategories=new Set(),seen=new Set();
    for(const [country,record] of Object.entries(object(data?.countries)?data.countries:{})){
      if(badKey(country))continue;
      for(const spot of Array.isArray(record?.spots)?record.spots:[]){
        const k=key({country,spotId:spot?.id});if(!requested.has(k)||seen.has(k))continue;
        const clean=cleanSpot(spot,photoOwner);if(!clean)continue;
        seen.add(k);if(!Object.hasOwn(countries,country))countries[country]={code:string(record.code,8),status:'none',spots:[]};
        if(categories?.sanitize){const d=categories.sanitize(clean.categoryDefinition);if(d&&d.id===clean.category)clean.categoryDefinition=d;else delete clean.categoryDefinition;}
        else delete clean.categoryDefinition;
        countries[country].spots.push(clean);usedCategories.add(clean.category);
      }
    }
    const customCategories=(categories?.library?.(data)||[]).filter(c=>usedCategories.has(c.id));
    return {countries,customCategories};
  }
  function entries(payload){
    const list=[];
    for(const [country,record] of Object.entries(payload?.countries||{})){
      for(const [index,spot] of (Array.isArray(record?.spots)?record.spots:[]).entries()){
        list.push({country,code:record.code,spot,key:JSON.stringify([country,spot.id,index])});
      }
    }
    return list;
  }
  function similar(a,b){
    const x=dups.normalize(a),y=dups.normalize(b);
    if(!x||!y)return false;
    if(x===y)return true;
    const ax=new Set(x.split(' ')),bx=new Set(y.split(' '));
    const overlap=[...ax].filter(t=>bx.has(t)&&t.length>2).length;
    if(overlap>0&&overlap/Math.min(ax.size,bx.size)>=.66)return true;
    if(Math.max(x.length,y.length)>200||Math.min(x.length,y.length)<5)return false;
    let previous=Array.from({length:y.length+1},(_,i)=>i);
    for(let i=1;i<=x.length;i++){
      const row=[i];for(let j=1;j<=y.length;j++)row[j]=Math.min(row[j-1]+1,previous[j]+1,previous[j-1]+(x[i-1]===y[j-1]?0:1));previous=row;
    }
    return previous[y.length]/Math.max(x.length,y.length)<=.25;
  }
  function classify(existing,entry){
    let best=null;
    for(const [country,record] of Object.entries(existing?.countries||{})){
      for(const saved of Array.isArray(record?.spots)?record.spots:[]){
        if(!saved?.name||!saved.id)continue;
        const spot=entry.spot,distance=dups.distanceMeters(spot,saved),sameName=dups.normalize(spot.name)===dups.normalize(saved.name),sameId=spot.id===saved.id&&country===entry.country;
        const hit=dups.match(spot,saved);
        const exact=sameName&&(distance<=2||sameId&&!dups.hasCoordinates(spot)&&!dups.hasCoordinates(saved));
        // Nearby pins alone are only a POSSIBLE match: adjacent POIs can be different.
        const possible=sameId||!!hit||distance<=20||distance<=150&&similar(spot.name,saved.name);
        if(!exact&&!possible)continue;
        const rank=exact?4:hit?.score>=3?3:sameId?2:distance<=20?1.5:1;
        const match={status:exact?'already':'possible',country,spot:clone(saved),distance,reason:exact?'Same name and location':hit?.reason|| (sameId?'Matching place reference':distance<=20?'Very close location':'Similar name nearby'),rank};
        if(!best||rank>best.rank||rank===best.rank&&distance<best.distance)best=match;
      }
    }
    return best||{status:'new'};
  }
  function review(existing,payload){
    const previous={countries:{}};
    return entries(payload).map(entry=>{
      let match=classify(existing,entry);
      if(match.status==='new'){
        const within=classify(previous,entry);
        if(within.status!=='new')match={...within,status:'possible',withinShare:true,reason:'Another nearby place in this share'};
      }
      if(!Object.hasOwn(previous.countries,entry.country))previous.countries[entry.country]={spots:[]};
      previous.countries[entry.country].spots.push(entry.spot);
      return {...entry,match};
    });
  }
  function matchKey(match){return JSON.stringify([match.status,match.country,match.spot?.id,match.spot?.name,match.spot?.lat,match.spot?.lng,match.spot?.notes,match.spot?.category,match.spot?.tags,match.spot?.photos?.length,match.withinShare]);}
  function chosen(reviewRows,decisions){
    return reviewRows.filter(row=>decisions.get(row.key)===(row.match.status==='new'?'add':'copy'));
  }
  function selectedPayload(payload,rows){
    const allowed=new Set(rows.map(r=>r.key)),countries={};
    for(const row of entries(payload)){
      if(!allowed.has(row.key))continue;
      if(!Object.hasOwn(countries,row.country))countries[row.country]={code:row.code,status:'none',spots:[]};
      countries[row.country].spots.push(clone(row.spot));
    }
    const used=new Set(Object.values(countries).flatMap(c=>c.spots.map(s=>s.category)));
    return {countries,customCategories:clone((payload.customCategories||[]).filter(c=>used.has(c.id)))};
  }
  // Every imported record receives a new ID. Never replace an existing record or travel status.
  function append(existing,payload,{newId,categories}={}){
    const out=clone(existing),ids=new Set(allRefs(existing).map(r=>r.spotId));
    for(const {country,code,spot} of entries(payload)){
      if(badKey(country))continue;
      if(!Object.hasOwn(out.countries,country))out.countries[country]={code:code||'',status:'none',spots:[]};
      const record=out.countries[country];
      if(!Array.isArray(record.spots))record.spots=[];
      let id;for(let i=0;i<20&&!id;i++){const next=newId();if(typeof next==='string'&&next&&!ids.has(next))id=next;}
      if(!id)throw Error('Could not create a unique place ID.');
      ids.add(id);record.spots.push({...clone(spot),id,starred:false,visited:false});
    }
    if(categories?.mergeCategories)out.customCategories=categories.mergeCategories(existing,payload);
    return out;
  }
  return {allRefs,key,scopePayload,entries,review,matchKey,chosen,selectedPayload,append,similar};
});
