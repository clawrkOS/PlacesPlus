/* In-memory map tools; only an explicit Save trip writes to the private planning sidecar. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.PlacesMapTools=api;})(typeof window!=='undefined'?window:null,function(){
 'use strict';
 const MODES=['routes','measure','area','compare'],LIMIT=80;
 const refKey=r=>JSON.stringify([r?.country,r?.spotId]);
 const ref=p=>({country:p.country,spotId:p.id});
 const placePoint=p=>({lat:p.lat,lng:p.lng});
 const same=(a,b)=>a.lat===b.lat&&a.lng===b.lng;
 function create(options){
  const {mount,trigger,map,getOwner,getPlaces,store,onOpen,onClose,onBack,onAreaPlaces,onAreaTrip,onAreaCollection,onPlace,notify}=options;
  const R=options.model||window.PlacesTripRoutes;
  const overlay=options.overlay||window.PlacesMapToolsOverlay.create({map,container:map.getContainer()});
  const panel=window.PlacesMapToolsPanel.create({mount,onAction:action,getPlaces:()=>places()});
  let owner=null,mode='routes',points=[],storedLegs=[],closed=false,editingLeg=null,notice='',trip=null,initialRevision=null;
  let playbackSignature='';
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const playback=window.PlacesRoutePlayback?.create({
   requestFrame:fn=>requestAnimationFrame(fn),cancelFrame:id=>cancelAnimationFrame(id),
   onFrame:state=>overlay.setPlayback?.(state),onState:()=>{if(owner)view();},
   canContinue:()=>!!owner&&validOwner()&&!reducedMotion.matches&&!document.hidden
  });
  reducedMotion.addEventListener?.('change',()=>{if(reducedMotion.matches)playback?.stop(false);if(owner&&validOwner())view();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&playback?.getState().status==='playing')playback.pause();});
  function places(){const source=getPlaces()||[];return source.filter(p=>p&&typeof p.id==='string'&&typeof p.country==='string'&&R.validPoint(p));}
  function lookup(r){return places().find(p=>refKey(ref(p))===refKey(r));}
  function validOwner(){const now=getOwner();if(!owner||now!==owner){if(owner)close(false);return false;}return true;}
  function routeRefs(){return points.map(ref);}
  function currentLegs(){return R.legsFor(routeRefs(),storedLegs);}
  function routeGeometry(){const byKey=new Map(points.map(p=>[refKey(ref(p)),p]));return currentLegs().map(leg=>{
   const a=byKey.get(refKey(leg.from)),b=byKey.get(refKey(leg.to));
   return {mode:leg.mode,points:[placePoint(a),...(leg.waypoints||[]),placePoint(b)]};
  });}
  function matched(){return closed&&points.length>=3?places().filter(p=>R.polygonContains(p,points)):[];}
  function view(){
   if(!validOwner())return;
   const geometry=mode==='routes'?routeGeometry():[];
   const legs=mode==='routes'?currentLegs().map((l,i)=>({...l,distanceKm:R.pathDistanceKm(geometry[i]?.points||[])})):[];
   const canPlay=!!playback&&mode==='routes'&&points.length>=2&&legs.every(l=>!!l.mode)&&legs.some(l=>l.distanceKm>1e-6)&&!trip?.missing&&editingLeg===null;
   const signature=canPlay?JSON.stringify({refs:routeRefs(),geometry}):'';
   if(signature!==playbackSignature||!canPlay||reducedMotion.matches){
    playbackSignature=signature;
    if(playback?.getState().status!=='idle')playback?.stop(false);
   }
   const distance=mode==='routes'?legs.reduce((sum,l)=>sum+(l.distanceKm||0),0):mode==='measure'||mode==='compare'?R.pathDistanceKm(points):0;
   const matches=mode==='area'?matched():[];
   panel.render({mode,points,legs,distanceKm:distance,closed,matchedCount:matches.length,comparison:mode==='compare'?points:[],notice,editingLeg,tripId:trip?.id||null,tripName:trip?.name||'',canSelectPlaces:mode==='routes'||mode==='compare',areaKm2:mode==='area'&&closed?R.polygonAreaKm2(points):null,canShareTrail:!!options.canShareTrail?.()&&mode==='routes'&&points.length>=2&&!trip?.missing&&editingLeg===null,canPlay,playback:playback?.getState().status||'idle',playbackReduced:reducedMotion.matches,canSaveTrip:mode==='routes'&&points.length>=2&&legs.every(l=>!!l.mode)&&!trip?.missing,dirty:!trip||JSON.stringify({places:routeRefs(),legs:R.explicitLegs(routeRefs(),storedLegs)})!==trip.originalRoute});
   overlay.render({routes:geometry,measure:mode==='measure'||mode==='compare'?points:[],polygon:mode==='area'?points:[],closed});
   markSelected();
  }
  function markSelected(){
   const selected=new Set((mode==='routes'||mode==='compare'?points:mode==='area'&&closed?matched():[]).map(p=>refKey(ref(p))));
   map.getContainer().querySelectorAll('[data-map-tools-place]').forEach(el=>el.classList.toggle('map-tool-selected',selected.has(el.dataset.mapToolsPlace)));
  }
  function fit(){
   if(!validOwner())return;
   const raw=mode==='routes'?routeGeometry().flatMap(l=>l.points):points;
   const unwrapped=R.unwrapPath(raw);
   if(!unwrapped||!unwrapped.length)return;
   const size=map.getSize(),panelRect=mount.getBoundingClientRect(),container=map.getContainer().getBoundingClientRect(),phone=innerWidth<768;
   const top=phone?Math.min(105,Math.max(65,panelRect.top-container.top-100)):110;
   const left=phone?36:Math.min(size.x-150,Math.max(36,panelRect.right-container.left+38));
   const bottom=phone?Math.max(28,size.y-(panelRect.top-container.top)+14):40;
   const bounds=unwrapped.map(p=>[p.lat,p.lng]);
   const opts={paddingTopLeft:[left,top],paddingBottomRight:[36,bottom],maxZoom:14,duration:.6,animate:!matchMedia('(prefers-reduced-motion:reduce)').matches};
   try{if(opts.animate&&map.flyToBounds)map.flyToBounds(bounds,opts);else map.fitBounds(bounds,opts);}catch{notice='Could not fit this route.';view();}
  }
  function reset(){playback?.stop(false);playbackSignature='';points=[];storedLegs=[];closed=false;editingLeg=null;notice='';trip=null;initialRevision=null;}
  function open(next='routes',existing=null){
   if(!getOwner())return false;
   if(owner)close(false);
   if(onOpen?.()===false)return false;
   owner=getOwner();if(!owner)return false;
   reset();mode=MODES.includes(next)?next:'routes';
   if(existing){
    const read=store.read('trips',owner);
    const latest=read?.ok&&read.value.find(t=>t.id===existing.id);
    if(!latest){notify?.('That trip is unavailable.');close(false);return false;}
    if(latest){const refs=R.safeRefs(latest.places);points=refs.map(lookup).filter(Boolean);trip={id:latest.id,name:latest.name,original:JSON.stringify(latest),originalRoute:JSON.stringify({places:refs,legs:R.explicitLegs(refs,latest.legs)}),missing:points.length!==refs.length};initialRevision=read.revision;storedLegs=R.explicitLegs(routeRefs(),latest.legs);if(trip.missing)notice='Some saved stops are unavailable. Remove them in Trips before saving.';}
   }
   mount.hidden=false;trigger.setAttribute('aria-expanded','true');document.body.classList.add('map-tools-open');
   map.closePopup();view();if(existing&&points.length>=2)fit();return true;
  }
  function close(focus=true){
   if(!owner&&mount.hidden)return;
   owner=null;reset();panel.clear();overlay.clear();mount.hidden=true;trigger.setAttribute('aria-expanded','false');document.body.classList.remove('map-tools-open');
   map.getContainer().querySelectorAll('.map-tool-selected').forEach(e=>e.classList.remove('map-tool-selected'));
   onClose?.();if(focus&&trigger.getClientRects().length)trigger.focus({preventScroll:true});
  }
  function tapPoint(point){
   if(!validOwner())return false;
   notice='';
   const p=R.normalizePoint(point);
   if(!p)return true;
   if(mode==='routes'){
    if(editingLeg===null){notice='Tap a saved pin to add a stop.';view();return true;}
    const leg=currentLegs()[editingLeg];if(!leg)return true;
    const next=R.setWaypoints(routeRefs(),storedLegs,leg.from,leg.to,[...(leg.waypoints||[]),p]);
    if(next)storedLegs=next;else notice='This leg cannot accept another waypoint.';
   }else if(mode==='measure'||mode==='area'){
    if(closed){notice='Reset the area to draw another.';view();return true;}
    if(points.length>=LIMIT){notice='Point limit reached.';view();return true;}
    if(!points.length||!same(points.at(-1),p))points.push(p);
   }else{notice='Tap two saved pins to compare.';}
   view();return true;
  }
  function tapPlace(reference){
   if(!validOwner())return false;
   const p=lookup(reference);if(!p)return true;
   if(mode==='measure'||mode==='area'||editingLeg!==null)return tapPoint(p);
   notice='';
   if(mode==='routes'||mode==='compare'){
    if(points.some(x=>refKey(ref(x))===refKey(reference)))return true;
    if(mode==='compare'&&points.length===2)points.shift();
    else if(points.length>=LIMIT){notice='Stop limit reached.';view();return true;}
    points.push(p);storedLegs=currentLegs().filter(l=>l.mode!==null);
   }
   view();return true;
  }
  function save(name){
   if(!validOwner()||mode!=='routes')return;
   if(trip?.missing){notice='Some saved stops are unavailable. Remove them in Trips before saving.';view();return;}
   name=String(name||trip?.name||'').trim();
   const refs=routeRefs(),legs=currentLegs();
   if(refs.length<2||legs.some(l=>!l.mode)){notice='Choose transport for every leg.';view();return;}
   if(!name||name.length>80){notice='Enter a trip name (up to 80 characters).';view();return;}
   const id=trip?.id||globalThis.crypto?.randomUUID?.()||(globalThis.crypto?.getRandomValues?Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''):null);
   if(!id){notice='Could not create trip.';view();return;}
   let conflict=false;
   const result=store.update('trips',owner,rows=>{
    if(trip){
     const latest=rows.find(t=>t.id===trip.id);
     if(!latest||JSON.stringify(latest)!==trip.original){conflict=true;throw Error('conflict');}
     return rows.map(t=>t.id===id?{...t,name,places:refs,legs}:t);
    }
    return [...rows,{id,name,status:'planned',startDate:'',endDate:'',places:refs,legs}];
   },trip?initialRevision:undefined);
   if(!result?.ok){notice=conflict||result?.error==='conflict'?'Trip changed elsewhere. Reopen it before saving.':'Could not save route on this device.';view();return;}
   const saved=result.value.find(t=>t.id===id);trip={id,name,original:JSON.stringify(saved),originalRoute:JSON.stringify({places:refs,legs:R.explicitLegs(refs,legs)})};initialRevision=result.revision;
   notice='Route saved. Sync status in Account.';notify?.('Route saved');view();
  }
  function action(a){
   if(!a||!validOwner())return;
   notice='';
   if(a.type==='close'){close();return;}
   if(a.type==='back'){close(false);onBack?.();return;}
   if(a.type==='fit'){fit();return;}
   if(a.type==='playRoute'){
    if(mode!=='routes'||points.length<2||trip?.missing||editingLeg!==null||reducedMotion.matches||!playback)return;
    const geometry=routeGeometry(),legs=currentLegs().map((l,i)=>({...l,distanceKm:R.pathDistanceKm(geometry[i]?.points||[])}));
    if(legs.every(l=>!!l.mode)&&legs.some(l=>l.distanceKm>1e-6))playback.play(legs);return;
   }
   if(a.type==='pauseRoute'){playback?.pause();return;}
   if(a.type==='stopRoute'){playback?.stop();return;}
   if(a.type==='selectPlace'){const p=places().find(x=>x.id===a.id&&(!a.country||x.country===a.country));if(p)tapPlace(ref(p));return;}
   if(a.type==='mode'){if(MODES.includes(a.mode)&&a.mode!==mode){reset();mode=a.mode;}}
   if(a.type==='reset'){const currentTrip=trip,revision=initialRevision;reset();if(mode==='routes'&&currentTrip){trip=currentTrip;initialRevision=revision;}}
   if(a.type==='undo'){
    if(editingLeg!==null){const leg=currentLegs()[editingLeg];if(leg){const next=R.setWaypoints(routeRefs(),storedLegs,leg.from,leg.to,leg.waypoints.slice(0,-1));if(next)storedLegs=next;}}
    else if(mode==='area'&&closed)closed=false;
    else{points.pop();storedLegs=currentLegs().filter(l=>l.mode!==null);}
   }
   if(a.type==='legMode'&&mode==='routes'){
    const leg=currentLegs()[a.index];if(leg){const next=R.setMode(routeRefs(),storedLegs,leg.from,leg.to,a.mode||null);if(next){storedLegs=next;editingLeg=null;}}
   }
   if(a.type==='editWaypoints'&&mode==='routes'){
    const leg=currentLegs()[a.index];if(leg?.mode&&['car','bus','train','walk'].includes(leg.mode)){editingLeg=a.index;notice='Tap the map to shape this leg.';}
   }
   if(a.type==='finishWaypoints')editingLeg=null;
   if(a.type==='clearWaypoints'&&mode==='routes'){
    const leg=currentLegs()[a.index];if(leg){const next=R.setWaypoints(routeRefs(),storedLegs,leg.from,leg.to,[]);if(next)storedLegs=next;}
   }
   if(a.type==='closeArea'&&mode==='area'&&points.length>=3){const area=R.polygonAreaKm2(points);if(Number.isFinite(area)&&area>0)closed=true;else notice='Draw a valid area with at least three non-collinear points.';}
   if(['showAreaPlaces','createAreaTrip','createAreaCollection'].includes(a.type)&&mode==='area'&&closed){
    const matches=matched();if(matches.length){
     const selected=matches.map(p=>({...p}));close(false);
     if(a.type==='showAreaPlaces')onAreaPlaces?.(selected);
     else if(a.type==='createAreaTrip')onAreaTrip?.(selected);
     else onAreaCollection?.(selected);
     return;
    }
   }
   if(a.type==='shareTrail'){
    if(mode==='routes'&&points.length>=2&&!trip?.missing&&editingLeg===null&&options.canShareTrail?.()){
     const trail={name:String(a.name||trip?.name||'Trail').trim().slice(0,80),places:routeRefs(),legs:R.explicitLegs(routeRefs(),storedLegs)};
     options.onShareTrail?.(trail);
    }
    return;
   }
   if(a.type==='saveTrip'){save(a.name);return;}
   if(a.type==='openPlace'){const p=points.find(x=>x.id===a.id&&x.country===a.country);if(p){close(false);onPlace?.(p);return;}}
   view();
  }
  function refresh(){
   if(!owner||!validOwner())return;
   if(mode==='routes'||mode==='compare'){
    const count=points.length;points=points.map(p=>lookup(ref(p))).filter(Boolean);
    if(points.length!==count){editingLeg=null;if(trip)trip.missing=true;notice='A saved place is no longer available.';}
    storedLegs=currentLegs().filter(l=>l.mode!==null);
   }
   view();
  }
  if(options.bindTrigger!==false)trigger.addEventListener('click',()=>owner?close():open());
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&owner){event.preventDefault();event.stopPropagation();close();}});
  map.on('moveend zoomend resize',()=>{if(owner)markSelected();});
  return{open,close,refresh,tapPoint,tapPlace,active:()=>!!owner&&validOwner(),getMode:()=>mode};
 }
 return {create};
});
