/* Local, non-destructive duplicate detection. No network, storage writes or merging. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.PlacesDuplicates=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  function normalize(value){
    return String(value||'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'')
      .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  }
  function hasCoordinates(place){
    return Number.isFinite(place?.lat)&&Number.isFinite(place?.lng)&&Math.abs(place.lat)<=90&&Math.abs(place.lng)<=180;
  }
  function distanceMeters(a,b){
    if(!hasCoordinates(a)||!hasCoordinates(b))return Infinity;
    const rad=Math.PI/180,dLat=(b.lat-a.lat)*rad,dLng=(b.lng-a.lng)*rad;
    const h=Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLng/2)**2;
    return 12742000*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
  }
  // Only provider place identities, never generic search terms or bare map coordinates.
  // No link is visited: compare stable IDs or an identical short link locally.
  function placeIdentity(raw){
    if(typeof raw!=='string'||!raw.trim())return null;
    let u;try{u=new URL(raw.trim());}catch{return null;}
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return null;
    const host=u.hostname.toLowerCase(),path=u.pathname.replace(/\/+$/,'');
    const short=host==='maps.app.goo.gl'?path.match(/^\/([A-Za-z0-9_-]{4,})$/):
      host==='goo.gl'?path.match(/^\/maps\/([A-Za-z0-9_-]{4,})$/):null;
    if(short)return {kind:host==='maps.app.goo.gl'?'google-short':'google-legacy-short',value:short[1],stable:false};
    if(['openstreetmap.org','www.openstreetmap.org'].includes(host)){
      const osm=path.match(/^\/(node|way|relation)\/(\d+)$/);
      return osm?{kind:'osm-object',value:osm[1]+'/'+osm[2],stable:true}:null;
    }
    // Recognize common Google country domains without treating arbitrary URLs as Maps.
    const googleHost=/^(?:(?:maps|www)\.)?google\.(?:com|[a-z]{2}|(?:com|co)\.[a-z]{2})$/.test(host);
    if(!googleHost||(!path.startsWith('/maps')&&!host.startsWith('maps.')))return null;
    const queryId=u.searchParams.get('query_place_id')||u.searchParams.get('place_id');
    if(queryId&&/^[A-Za-z0-9_-]{8,150}$/.test(queryId))return {kind:'google-place',value:queryId,stable:true};
    const cid=u.searchParams.get('cid')||u.searchParams.get('ludocid');
    if(cid&&/^\d+$/.test(cid))return {kind:'google-cid',value:cid,stable:true};
    let decoded=path;try{decoded=decodeURIComponent(path);}catch{}
    const ftid=u.searchParams.get('ftid')||decoded.match(/!1s(0x[\da-f]+:0x[\da-f]+)/i)?.[1];
    if(ftid&&/^0x[\da-f]+:0x[\da-f]+$/i.test(ftid))return {kind:'google-ftid',value:ftid.toLowerCase(),stable:true};
    return null;
  }
  const containsWords=(shorter,longer)=>shorter.length>=8&&shorter.split(' ').length>=2&&(' '+longer+' ').includes(' '+shorter+' ');
  function match(place,spot){
    const a=placeIdentity(place?.mapsUrl),b=placeIdentity(spot?.mapsUrl);
    const comparable=a&&b&&a.kind===b.kind;
    if(comparable&&a.value===b.value)return {confidence:'strong',reason:'Same map link',score:3,distance:distanceMeters(place,spot)};
    // Different known IDs from the same provider can identify two neighboring businesses.
    if(comparable&&a.stable&&b.stable)return null;
    const first=normalize(place?.name),second=normalize(spot?.name);
    if(!first||!second)return null;
    const distance=distanceMeters(place,spot);
    if(first===second&&distance<=100)return {confidence:'strong',reason:'Same name nearby',score:2,distance};
    if(distance<=35&&(containsWords(first,second)||containsWords(second,first)))return {confidence:'possible',reason:'Similar name nearby',score:1,distance};
    return null;
  }
  function findDuplicate(data,place,{excludeId}={}){
    let best=null;
    for(const [countryName,country] of Object.entries(data?.countries||{})){
      for(const spot of Array.isArray(country?.spots)?country.spots:[]){
        if(!spot?.id||(excludeId&&spot.id===excludeId))continue;
        const hit=match(place,spot);
        if(!hit)continue;
        const candidate={countryName,spot,...hit};
        if(!best||candidate.score>best.score||(candidate.score===best.score&&candidate.distance<best.distance))best=candidate;
      }
    }
    return best;
  }
  function detailText(duplicate,categoryLabel){
    const {spot,countryName}=duplicate;
    const lines=[spot.name,[countryName,categoryLabel,spot.visited?'Visited':'',spot.starred?'Favorite':''].filter(Boolean).join(' · ')];
    if(spot.notes)lines.push(String(spot.notes));
    if(Array.isArray(spot.tags)&&spot.tags.length)lines.push(spot.tags.join(' '));
    const count=Array.isArray(spot.photos)?spot.photos.filter(Boolean).length:0;
    if(count)lines.push(count+' saved photo'+(count===1?'':'s'));
    return lines.filter(Boolean).join('\n');
  }
  // Reuse the site's non-blocking dialog. Viewing an existing record is read-only;
  // the explicit "Show on map" option returns without committing or clearing the draft.
  function choose(duplicate,{categoryLabel=''}={}){
    const dialog=document.getElementById('placesConfirmDialog');
    if(!dialog||dialog.open)return Promise.resolve('cancel');
    const title=document.getElementById('placesConfirmTitle'),message=document.getElementById('placesConfirmMessage'),
      accept=document.getElementById('placesConfirmAccept'),cancel=dialog.querySelector('button[value=cancel]'),
      actions=dialog.querySelector('.places-confirm-actions');
    if(!title||!message||!accept||!cancel||!actions)return Promise.resolve('cancel');
    const original={title:title.textContent,message:message.textContent,accept:accept.textContent,value:accept.value,cancel:cancel.textContent,hidden:accept.hidden};
    let reviewing=false,lockObserver=null;
    const open=document.createElement('button');open.type='button';open.id='placesConfirmOpenExisting';open.textContent='Open existing';
    const cleanup=()=>{
      lockObserver?.disconnect();open.remove();title.textContent=original.title;message.textContent=original.message;
      accept.textContent=original.accept;accept.value=original.value;accept.hidden=original.hidden;
      cancel.textContent=original.cancel;dialog.classList.remove('places-duplicate-dialog','places-duplicate-detail');
    };
    const review=()=>{
      reviewing=true;title.textContent='Saved place';message.textContent=detailText(duplicate,categoryLabel);
      dialog.classList.add('places-duplicate-detail');open.hidden=true;cancel.textContent='Back to draft';
      accept.textContent='Show on map';accept.value='open';
      accept.hidden=!hasCoordinates(duplicate.spot);cancel.focus({preventScroll:true});
    };
    title.textContent=duplicate.confidence==='strong'?'Possible duplicate':'Similar place nearby';
    message.textContent=duplicate.spot.name+' · '+duplicate.countryName+'\n'+duplicate.reason+'. Your current draft stays intact unless you save it.';
    dialog.classList.add('places-duplicate-dialog');actions.insertBefore(open,accept);
    accept.textContent='Save separately';accept.value='confirm';dialog.returnValue='cancel';
    open.addEventListener('click',review);
    return new Promise(resolve=>{
      const done=()=>{
        const value=dialog.returnValue,decision=reviewing?(value==='open'?'open':'cancel'):(value==='confirm'?'save':'cancel');
        cleanup();resolve(decision);
      };
      dialog.addEventListener('close',done,{once:true});
      try{
        dialog.showModal();
        // A sign-out or access lock must not leave a private place on screen.
        lockObserver=new MutationObserver(()=>{if(dialog.open&&document.body.classList.contains('access-locked'))dialog.close('cancel');});
        lockObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
        if(document.body.classList.contains('access-locked'))dialog.close('cancel');
      }catch{dialog.removeEventListener('close',done);cleanup();resolve('cancel');}
    });
  }
  return {normalize,hasCoordinates,distanceMeters,placeIdentity,match,findDuplicate,detailText,choose};
});
