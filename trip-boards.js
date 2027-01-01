/* Private, account-scoped planning preview. Stores references/dates only via PlacesPlanning. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.PlacesTripBoards=api;
})(typeof window!=='undefined'?window:null,function(){
  'use strict';
  const STATUSES=['planned','completed'];
  const validDate=value=>{
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const [y,m,d]=value.split('-').map(Number);
    if(y<1000||m<1||m>12||d<1||d>31)return false;
    const n=new Date(Date.UTC(y,m-1,d));
    return n.getUTCFullYear()===y&&n.getUTCMonth()+1===m&&n.getUTCDate()===d;
  };
  const todayISO=()=>{const d=new Date();return [String(d.getFullYear()).padStart(4,'0'),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
  const refKey=ref=>JSON.stringify([ref?.country,ref?.spotId]);
  function validRef(ref){return !!ref&&typeof ref.country==='string'&&ref.country.length>0&&typeof ref.spotId==='string'&&ref.spotId.length>0;}
  function makeRef(item){return {country:item.countryName,spotId:item.spot.id};}
  function uniqueRefs(refs){
    const seen=new Set();
    return (Array.isArray(refs)?refs:[]).filter(ref=>{if(!validRef(ref))return false;const k=refKey(ref);if(seen.has(k))return false;seen.add(k);return true;}).map(ref=>({country:ref.country,spotId:ref.spotId}));
  }
  function tripDraft(form,previous){
    const name=String(form?.name||'').trim();
    const startDate=String(form?.startDate||''),endDate=String(form?.endDate||'');
    if(!name||name.length>80)return {ok:false,error:'Enter a trip name (up to 80 characters).'};
    if(!STATUSES.includes(form.status))return {ok:false,error:'Choose a trip status.'};
    if((startDate&&!validDate(startDate))||(endDate&&!validDate(endDate)))return {ok:false,error:'Enter valid calendar dates.'};
    if(startDate&&endDate&&endDate<startDate)return {ok:false,error:'The end date must be on or after the start date.'};
    return {ok:true,trip:{id:previous?.id||form.id,name,status:form.status,startDate,endDate,places:uniqueRefs(previous?.places||[])}};
  }
  // Only explicit modes and waypoints survive on still-adjacent directed pairs.
  // Leave pre-existing records untouched if the optional route module is unavailable.
  function pruneTripLegs(trip,routeTools){
    if(!trip||!routeTools?.explicitLegs||!Object.hasOwn(trip,'legs'))return trip;
    return {...trip,legs:routeTools.explicitLegs(trip.places,trip.legs)};
  }
  function safeTrips(records,routeTools){
    return (Array.isArray(records)?records:[]).filter(t=>t&&typeof t.id==='string'&&t.id&&typeof t.name==='string'&&t.name.trim()).map(t=>pruneTripLegs({...t,places:uniqueRefs(t.places),startDate:validDate(t.startDate)?t.startDate:'',endDate:validDate(t.endDate)?t.endDate:'',status:STATUSES.includes(t.status)?t.status:'planned'},routeTools));
  }
  function indexPlaces(items){
    const map=new Map();
    for(const item of Array.isArray(items)?items:[]){
      if(!item||!item.spot||!validRef(makeRef(item)))continue;
      const r=makeRef(item);if(!map.has(refKey(r)))map.set(refKey(r),item);
    }
    return map;
  }
  function moveRef(refs,ref,delta){
    const out=uniqueRefs(refs),i=out.findIndex(r=>refKey(r)===refKey(ref)),j=i+delta;
    if(i>=0&&j>=0&&j<out.length)[out[i],out[j]]=[out[j],out[i]];
    return out;
  }
  function setVisitDate(records,ref,date){
    if(!validRef(ref)||date&&(!validDate(date)||date>todayISO()))return null;
    const out=(Array.isArray(records)?records:[]).filter(v=>!validRef(v)||refKey(v)!==refKey(ref));
    if(date)out.push({...ref,visitedOn:date});
    return out;
  }
  function getTimeline(items,records){
    const dates=new Map();
    for(const r of (Array.isArray(records)?records:[]))if(validRef(r)&&validDate(r.visitedOn)&&r.visitedOn<=todayISO())dates.set(refKey(r),r.visitedOn);
    const groups=new Map(),undated=[];
    for(const [key,item] of indexPlaces(items)){
      if(item.spot.visited!==true)continue;
      const date=dates.get(key)||'';
      const entry={...item,date};
      if(!date){undated.push(entry);continue;}
      const month=date.slice(0,7);if(!groups.has(month))groups.set(month,[]);groups.get(month).push(entry);
    }
    const byName=(a,b)=>String(a.spot.name||'').localeCompare(String(b.spot.name||''))||a.countryName.localeCompare(b.countryName);
    return {months:[...groups].sort((a,b)=>b[0].localeCompare(a[0])).map(([month,entries])=>({month,entries:entries.sort((a,b)=>b.date.localeCompare(a.date)||byName(a,b))})),undated:undated.sort(byName)};
  }
  const dateText=value=>validDate(value)?new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z')):'';
  const monthText=value=>new Intl.DateTimeFormat(undefined,{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(value+'-01T00:00:00Z'));
  const tripDates=t=>[dateText(t.startDate),dateText(t.endDate)].filter(Boolean).join(' – ');
  const nameOf=item=>String(item?.spot?.name||'Unnamed place');
  function create(options){
    const {mount,getApprovedUserId,getPlaces,showMap,showRoute,openPlace,onError,categoryGlyph}=options;
    const sections=new Set(Array.isArray(options.sections)?options.sections:['trips','visits']);
    const store=options.store||window.PlacesPlanning;
    const routeTools=options.routes||(typeof window!=='undefined'?window.PlacesTripRoutes:null);
    if(!mount||typeof getApprovedUserId!=='function'||typeof getPlaces!=='function')throw TypeError('Trip board mount and account/place providers are required');
    let owner=null,mode='home',selectedTrip=null,activeEdit=null,renderVersion=0;
    const doc=mount.ownerDocument,scroll=mount.closest('.profile-scroll'),page=mount.closest('.profile-page');
    const id=()=>options.makeId?.()||globalThis.crypto?.randomUUID?.()||('trip-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
    const node=(tag,cls='',text='')=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text!=='')e.textContent=text;return e;};
    const icon=name=>{const e=node('i','fa-solid fa-'+name);e.setAttribute('aria-hidden','true');return e;};
    function categoryOf(item){
      const spot=item?.spot||{},provided=categoryGlyph?.(spot)?.label;
      if(typeof provided==='string'&&provided.trim())return provided.trim();
      const categories=typeof window!=='undefined'?window.PlacesCategories:null;
      const fallback=categories?.meta?.(spot.category,{customCategories:spot.categoryDefinition?[spot.categoryDefinition]:[]})?.label;
      return typeof fallback==='string'&&fallback.trim()?fallback:'Other';
    }
    function thumbnail(item){
      const frame=node('span','plan-thumbnail');frame.setAttribute('aria-hidden','true');
      const glyph=categoryGlyph?.(item?.spot);
      frame.append(glyph?.icon?icon(glyph.icon):glyph?.emoji?node('span','plan-category-emoji',glyph.emoji):icon('location-dot'));
      const src=Array.isArray(item?.spot?.photos)?item.spot.photos.find(v=>typeof v==='string'&&v.trim()):null;
      if(src){
        const img=node('img');img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';img.width=44;img.height=44;
        img.addEventListener('error',()=>img.remove(),{once:true});img.src=src;frame.append(img);
      }
      return frame;
    }
    function bind(el,type,handler){
      const capturedOwner=owner,capturedVersion=renderVersion;
      el.addEventListener(type,event=>{
        if(!capturedOwner||capturedOwner!==owner||capturedVersion!==renderVersion||!mount.contains(el)||!verified()){if(type==='submit')event.preventDefault();return;}
        handler(event);
      });
    }
    const button=(label,handler,cls='',glyph='')=>{const e=node('button','glass-btn plan-btn '+cls);e.type='button';if(glyph)e.append(icon(glyph));e.append(node('span','',label));bind(e,'click',handler);return e;};
    const iconButton=(label,glyph,handler,disabled=false)=>{const e=node('button','glass-btn plan-icon-btn');e.type='button';e.setAttribute('aria-label',label);e.title=label;e.append(icon(glyph));e.disabled=disabled;bind(e,'click',handler);return e;};
    function clear(){
      ++renderVersion;owner=null;mode='home';selectedTrip=null;activeEdit=null;mount.replaceChildren();scroll?.classList.remove('profile-planning-open');page?.classList.remove('profile-planning-page');
    }
    function verified(){
      let now=null;try{now=getApprovedUserId();}catch{}
      if(!now||now!==owner){clear();return false;}
      return true;
    }
    function begin(next){
      if(!verified())return false;
      ++renderVersion;mode=next;mount.replaceChildren();scroll?.classList.toggle('profile-planning-open',next!=='home');page?.classList.toggle('profile-planning-page',next!=='home');
      if(scroll)scroll.scrollTop=0;
      return true;
    }
    function read(section){if(!verified())return null;try{return store?.get(section,owner)??null;}catch{return null;}}
    function change(section,update){
      if(!verified())return false;
      let result;try{result=store?.update(section,owner,update);}catch{}
      if(!result?.ok){showError('Could not save planning data on this device. Try again after checking browser storage.');return false;}
      return true;
    }
    function showError(msg,container=mount){
      let error=container.querySelector('.plan-error');
      if(!error){error=node('p','plan-error');error.setAttribute('role','alert');container.append(error);}
      error.textContent=msg;onError?.(msg);
    }
    function places(){return verified()?indexPlaces(getPlaces()):new Map();}
    function renderedTrips(){const value=read('trips');return value===null?null:safeTrips(value,routeTools);}
    function findTrip(id){return renderedTrips()?.find(t=>t.id===id)||null;}
    function header(title,back,action){
      const e=node('div','plan-subheader');
      e.append(iconButton('Back','chevron-left',back));
      e.append(node('h4','plan-title',title));
      if(action)e.append(action);
      return e;
    }
    function hint(text='Private planning · sync in Account'){
      return node('p','plan-device-note',text);
    }
    function listRow(title,subtitle,handler,glyph='chevron-right'){
      const e=node('button','glass-btn plan-list-row');e.type='button';
      const text=node('span','plan-row-text');text.append(node('strong','',title));if(subtitle)text.append(node('small','',subtitle));
      e.append(text,icon(glyph));bind(e,'click',handler);return e;
    }
    function focusFirst(){
      mount.querySelector('.plan-subheader button:not([disabled])')?.focus({preventScroll:true});
    }
    function renderHome(){
      let now=null;try{now=getApprovedUserId()}catch{}
      clear();
      if(!now)return;
      owner=now;
      const cards=node('section','plan-home');
      if(sections.has('trips')){
        const trips=renderedTrips();if(!verified())return;
        const tripBtn=listRow('Trips',trips===null?'Storage unavailable':trips.length+' '+(trips.length===1?'trip':'trips'),renderTrips);
        tripBtn.disabled=trips===null;cards.append(tripBtn);
      }
      if(sections.has('visits')){
        const visits=read('visits');if(!verified())return;
        const n=[...places().values()].filter(i=>i.spot.visited===true).length;
        const timelineBtn=listRow('Travel timeline',visits===null?'Storage unavailable':n+' '+(n===1?'visited place':'visited places'),renderTimeline);
        timelineBtn.disabled=visits===null;cards.append(timelineBtn);
      }
      cards.append(hint());mount.append(cards);
    }
    function home(){renderHome();mount.querySelector('.plan-home button')?.focus({preventScroll:true});}
    function goBackFromTrips(){if(typeof options.onBack==='function'){clear();options.onBack();}else home();}
    function renderTrips(){
      if(!sections.has('trips')||!begin('trips'))return;
      selectedTrip=null;activeEdit=null;
      const trips=renderedTrips();if(trips===null){mount.append(header('Trips',goBackFromTrips),hint('Planning storage unavailable on this device.'));return;}
      mount.append(header('Trips',goBackFromTrips,button('New trip',()=>renderForm(null),'plan-primary','plus')),hint());
      if(!trips.length)mount.append(node('p','plan-empty','Create a trip and gather places you want to visit.'));
      const list=node('div','plan-list');
      for(const trip of trips){
        const info=[trip.status==='completed'?'Completed':'Planned',trip.places.length+' '+(trip.places.length===1?'place':'places'),tripDates(trip)].filter(Boolean).join(' · ');
        list.append(listRow(trip.name,info,()=>renderTrip(trip.id)));
      }
      mount.append(list);focusFirst();
    }
    function labelInput(label,value='',type='text'){
      const wrap=node('label','plan-field');wrap.append(node('span','',label));
      const input=node('input','glass-input');input.type=type;input.value=value;
      wrap.append(input);return {wrap,input};
    }
    function renderForm(tripId,seedRefs=[]){
      if(!sections.has('trips'))return;
      const trip=tripId?findTrip(tripId):null;if(tripId&&!trip){renderTrips();return;}
      if(!begin('form'))return;
      activeEdit=tripId;
      mount.append(header(trip?'Edit trip':'New trip',trip?()=>renderTrip(trip.id):renderTrips),hint());
      const seed=trip?[]:uniqueRefs(seedRefs).filter(ref=>places().has(refKey(ref)));
      if(seed.length)mount.append(node('p','plan-summary',seed.length+' selected saved '+(seed.length===1?'place':'places')+' will be included.'));
      const form=node('form','plan-form');
      const name=labelInput('Trip name',trip?.name||'');name.input.maxLength=80;name.input.required=true;name.input.autocomplete='off';
      const start=labelInput('Start date (optional)',trip?.startDate||'','date'),end=labelInput('End date (optional)',trip?.endDate||'','date');
      const dates=node('div','plan-date-grid');dates.append(start.wrap,end.wrap);
      let status=trip?.status||'planned';const choices=node('div','plan-status');choices.setAttribute('role','group');choices.setAttribute('aria-label','Trip status');
      for(const option of STATUSES){
        const e=button(option==='planned'?'Planned':'Completed',()=>{status=option;for(const b of choices.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===e));});
        e.setAttribute('aria-pressed',String(option===status));choices.append(e);
      }
      const submit=node('button','glass-btn plan-btn plan-primary','Save trip');submit.type='submit';
      form.append(name.wrap,node('span','plan-field-caption','Dates'),dates,node('span','plan-field-caption','Status'),choices,submit);
      bind(form,'submit',event=>{
        event.preventDefault();if(!verified())return;
        const current=tripId?findTrip(tripId):null;if(tripId&&!current){showError('This trip no longer exists.',form);return;}
        const result=tripDraft({id:current?.id||id(),name:name.input.value,startDate:start.input.value,endDate:end.input.value,status},current);
        if(!result.ok){showError(result.error,form);return;}
        const fresh=places();
        const newTrip=seed.length?{...result.trip,places:seed.filter(ref=>fresh.has(refKey(ref)))}:result.trip;
        if(change('trips',old=>current?old.map(t=>t?.id===current.id?pruneTripLegs({...t,...result.trip,places:uniqueRefs(t.places)},routeTools):t):[...old,newTrip]))renderTrip(result.trip.id);
      });
      mount.append(form);focusFirst();
    }
    function updateTrip(tripId,updater){
      const current=findTrip(tripId);if(!current)return false;
      return change('trips',old=>old.map(t=>t?.id===tripId?pruneTripLegs({...t,places:uniqueRefs(updater(uniqueRefs(t.places)))},routeTools):t));
    }
    function openExisting(item){
      if(!verified())return;
      const latest=places().get(refKey(makeRef(item)));
      if(latest)openPlace?.(latest);
      else showError('That saved place is no longer available.');
    }
    function mapEntries(items,label){
      if(!verified())return;
      const latest=places(),resolved=items.map(i=>latest.get(refKey(makeRef(i)))).filter(Boolean);
      if(resolved.length)showMap?.(resolved,label);
      else showError('No saved places are available to show on the map.');
    }
    const legKey=(from,to)=>routeTools?.legKey?.(from,to)||JSON.stringify([refKey(from),refKey(to)]);
    const geocoded=item=>routeTools?.validPoint?routeTools.validPoint(item?.spot):Number.isFinite(item?.spot?.lat)&&Number.isFinite(item?.spot?.lng);
    function hasRoutePair(trip,indexed){
      return trip.places.some((ref,i)=>i+1<trip.places.length&&geocoded(indexed.get(refKey(ref)))&&geocoded(indexed.get(refKey(trip.places[i+1]))));
    }
    function previewRoute(tripId){
      if(!verified()||!routeTools||typeof showRoute!=='function')return;
      const latest=findTrip(tripId),indexed=places();
      if(!latest||!hasRoutePair(latest,indexed)){showError('Two consecutive saved places need map coordinates to preview a route.');return;}
      // Preserve reference order; the route renderer uses trip.places to keep gaps
      // across unavailable or unlocated saved places rather than joining across them.
      const resolved=latest.places.map(ref=>indexed.get(refKey(ref))).filter(Boolean);
      showRoute(tripId,latest,resolved);
    }
    function updateLegMode(tripId,from,to,mode){
      if(!verified()||!routeTools?.setMode)return false;
      const trip=findTrip(tripId);
      if(!trip)return false;
      const result=routeTools.setMode(trip.places,trip.legs,from,to,mode);
      if(!result){showError('This leg changed. Reopen the trip and try again.');return false;}
      // Re-read current persisted refs inside the store updater, preventing a stale
      // selector from changing a leg after another edit has changed adjacency.
      return change('trips',old=>old.map(t=>{
        if(t?.id!==tripId)return t;
        const legs=routeTools.setMode(uniqueRefs(t.places),t.legs,from,to,mode);
        if(legs===null)throw Error('Leg is no longer adjacent');
        return {...t,legs};
      }));
    }
    function renderLeg(tripId,leg,indexed,legControls){
      const key=legKey(leg.from,leg.to),row=node('div','plan-leg');
      const from=indexed.get(refKey(leg.from)),to=indexed.get(refKey(leg.to));
      const routeName='Transport from '+(from?nameOf(from):'unavailable place')+' to '+(to?nameOf(to):'unavailable place');
      const selected=routeTools.MODES.find(m=>m.id===leg.mode);
      const modeLabel=selected?.label||'Choose transport';
      const countLabel=leg.waypoints?.length?leg.waypoints.length+' '+(leg.waypoints.length===1?'waypoint':'waypoints'):'';
      const toggle=node('button','glass-btn plan-leg-toggle');
      toggle.type='button';toggle.setAttribute('aria-expanded','false');
      toggle.setAttribute('aria-label',[modeLabel,countLabel,routeName].filter(Boolean).join(' · '));
      const chooser=node('div','plan-leg-options');chooser.hidden=true;
      chooser.id='plan-transport-'+renderVersion+'-'+legControls.size;
      chooser.setAttribute('role','group');chooser.setAttribute('aria-label',routeName);
      toggle.setAttribute('aria-controls',chooser.id);
      const selectedIcon=selected?.icon||'route';
      toggle.append(icon(selectedIcon.replace(/^fa-/,'')||'route'),node('span','plan-leg-mode',modeLabel));
      if(countLabel)toggle.append(node('small','plan-leg-waypoint-count',countLabel));
      toggle.append(icon('chevron-down'));
      const close=()=>{chooser.hidden=true;toggle.setAttribute('aria-expanded','false');};
      const choices=[...routeTools.MODES,{id:null,label:'Not selected',icon:'minus'}];
      for(const choice of choices){
        const option=button(choice.label,()=>{
          if(updateLegMode(tripId,leg.from,leg.to,choice.id))renderTrip(tripId,key);
        },'plan-leg-option',choice.icon.replace(/^fa-/,'')||'route');
        option.setAttribute('aria-pressed',String((leg.mode||null)===choice.id));chooser.append(option);
      }
      bind(toggle,'click',()=>{
        const opening=chooser.hidden;
        for(const record of legControls.values())record.close();
        if(opening){chooser.hidden=false;toggle.setAttribute('aria-expanded','true');}
      });
      bind(row,'keydown',event=>{
        if(event.key==='Escape'&&!chooser.hidden){event.preventDefault();event.stopPropagation();close();toggle.focus();}
        if(!chooser.hidden&&['ArrowDown','ArrowUp','ArrowRight','ArrowLeft','Home','End'].includes(event.key)){
          const controls=[...chooser.querySelectorAll('button')],current=controls.indexOf(doc.activeElement);
          event.preventDefault();
          const n=controls.length,step=event.key==='ArrowUp'||event.key==='ArrowLeft'?-1:1;
          const target=event.key==='Home'?0:event.key==='End'?n-1:current<0?(step>0?0:n-1):(current+step+n)%n;
          controls[target]?.focus();
        }
      });
      legControls.set(key,{toggle,close});
      row.append(toggle,chooser);return row;
    }
    function renderTrip(tripId,restoreLegKey=null){
      const previousScroll=restoreLegKey?scroll?.scrollTop:null;
      if(!begin('detail'))return;selectedTrip=tripId;activeEdit=null;
      const trip=findTrip(tripId);if(!trip){renderTrips();return;}
      mount.append(header(trip.name,renderTrips,button('Edit',()=>renderForm(tripId),'','pen')),hint());
      const summary=node('p','plan-summary',[trip.status==='completed'?'Completed':'Planned',tripDates(trip),trip.places.length+' '+(trip.places.length===1?'place':'places')].filter(Boolean).join(' · '));
      mount.append(summary);
      const indexed=places(),resolved=trip.places.map(r=>indexed.get(refKey(r))).filter(Boolean);
      const actions=node('div','plan-actions');
      actions.append(button('Add places',()=>renderPicker(tripId),'plan-primary','plus'));
      const mapBtn=button('View on map',()=>mapEntries(resolved,trip.name),'','map-location-dot');mapBtn.disabled=!resolved.length;actions.append(mapBtn);
      const routesEnabled=!!(routeTools?.legsFor&&routeTools?.setMode&&Array.isArray(routeTools?.MODES));
      if(routesEnabled&&typeof showRoute==='function'&&trip.places.length>1){
        const routeBtn=button('Preview route',()=>previewRoute(tripId),'plan-preview-route','route');
        routeBtn.disabled=!hasRoutePair(trip,indexed);actions.append(routeBtn);
        actions.classList.add('plan-route-actions');
      }
      if(options.canShareTrip?.()&&typeof options.onShareTrip==='function'&&trip.places.length>=2){
        const shareBtn=button('Share trip',()=>{const latest=findTrip(tripId);if(verified()&&latest)options.onShareTrip(latest);},'plan-preview-route','share-nodes');
        shareBtn.dataset.circleShareTrip='';shareBtn.disabled=resolved.length!==trip.places.length||resolved.some(item=>!geocoded(item));actions.append(shareBtn);
      }
      mount.append(actions);
      const list=node('div','plan-list');
      const legControls=new Map(),legs=new Map((routesEnabled?routeTools.legsFor(trip.places,trip.legs):[]).map(leg=>[legKey(leg.from,leg.to),leg]));
      if(!trip.places.length)list.append(node('p','plan-empty','Add places to start your trip.'));
      trip.places.forEach((ref,index)=>{
        const item=indexed.get(refKey(ref)),row=node('div','plan-member');
        const ordinal=node('span','plan-order',String(index+1));ordinal.setAttribute('aria-hidden','true');
        const text=node('div','plan-member-text');text.append(node('strong','',item?nameOf(item):'Unavailable saved place'),node('small','',item?item.countryName:'Remove this reference if it is no longer saved.'));
        if(item){const open=button(nameOf(item),()=>openExisting(item),'plan-text-btn');open.append(node('small','',item.countryName));text.replaceChildren(open);}
        row.append(ordinal,thumbnail(item),text);
        const controls=node('div','plan-member-controls');
        const n=item?nameOf(item):'place '+(index+1);
        controls.append(iconButton('Move '+n+' up','chevron-up',()=>{if(updateTrip(tripId,refs=>moveRef(refs,ref,-1)))renderTrip(tripId);},index===0),iconButton('Move '+n+' down','chevron-down',()=>{if(updateTrip(tripId,refs=>moveRef(refs,ref,1)))renderTrip(tripId);},index===trip.places.length-1),iconButton('Remove '+n+' from trip','xmark',()=>{if(updateTrip(tripId,refs=>refs.filter(r=>refKey(r)!==refKey(ref))))renderTrip(tripId);}));
        row.append(controls);list.append(row);
        const nextRef=trip.places[index+1],leg=nextRef&&legs.get(legKey(ref,nextRef));
        if(leg)list.append(renderLeg(tripId,leg,indexed,legControls));
      });
      mount.append(list);
      let confirming=false;
      const deletion=node('div','plan-delete');
      const ask=button('Delete trip',()=>{if(!verified()||confirming)return;confirming=true;deletion.replaceChildren(node('p','','Delete this trip? Your saved places and photos will stay.'),button('Cancel',()=>renderTrip(tripId)),button('Delete trip',()=>{if(change('trips',old=>old.filter(t=>t?.id!==tripId)))renderTrips();},'plan-danger'));deletion.querySelector('button')?.focus();},'plan-danger');
      deletion.append(ask);mount.append(deletion);
      const restore=restoreLegKey&&legControls.get(restoreLegKey);
      if(restore){restore.toggle.focus({preventScroll:true});if(scroll&&previousScroll!==null)scroll.scrollTop=previousScroll;}
      else focusFirst();
    }
    function renderPicker(tripId){
      if(!begin('picker'))return;selectedTrip=tripId;
      const trip=findTrip(tripId);if(!trip){renderTrips();return;}
      mount.append(header('Add saved places',()=>renderTrip(tripId)),hint());
      const present=new Set(trip.places.map(refKey));
      const available=[...places().values()].filter(item=>!present.has(refKey(makeRef(item)))).sort((a,b)=>a.countryName.localeCompare(b.countryName)||nameOf(a).localeCompare(nameOf(b)));
      const input=node('input','glass-input plan-search');input.type='search';input.placeholder='Search saved places';input.setAttribute('aria-label','Search saved places');
      const selected=new Map();let limit=120;
      const list=node('div','plan-list plan-pick-list'),status=node('p','plan-pick-count');status.setAttribute('aria-live','polite');
      const add=button('Add selected',()=>{
        if(!verified())return;
        const fresh=places(),chosen=[...selected.values()].filter(r=>fresh.has(refKey(r)));
        if(updateTrip(tripId,refs=>[...refs,...chosen]))renderTrip(tripId);
      },'plan-primary');
      add.disabled=true;
      const recount=()=>{add.querySelector('span').textContent=selected.size?'Add '+selected.size+' '+(selected.size===1?'place':'places'):'Add selected';add.disabled=!selected.size;};
      function fill(){
        if(!verified())return;
        const q=input.value.trim().toLocaleLowerCase();const matches=available.filter(item=>!q||(nameOf(item)+' '+item.countryName+' '+categoryOf(item)).toLocaleLowerCase().includes(q));
        list.replaceChildren();status.textContent=matches.length+' '+(matches.length===1?'place':'places')+' available';
        if(!matches.length)list.append(node('p','plan-empty','No matching saved places.'));
        for(const item of matches.slice(0,limit)){
          const ref=makeRef(item),key=refKey(ref),row=node('label','plan-pick-row'),check=node('input');check.type='checkbox';check.checked=selected.has(key);
          const title=nameOf(item),detail=item.countryName+' · '+categoryOf(item);
          const text=node('span','plan-row-text');const name=node('strong','',title),subtitle=node('small','',detail);
          name.title=title;subtitle.title=detail;text.append(name,subtitle);
          check.setAttribute('aria-label',title+', '+detail+(item.spot.starred?', Favorite':''));
          row.append(thumbnail(item),text);
          if(item.spot.starred){const star=icon('star');star.classList.add('plan-pick-favorite');row.append(star);}
          row.append(check);bind(check,'change',()=>{if(!verified())return;if(check.checked)selected.set(key,ref);else selected.delete(key);recount();});
          list.append(row);
        }
        if(matches.length>limit)list.append(button('Show more',()=>{limit+=120;fill();}));
      }
      const toolbar=node('div','plan-picker-toolbar');toolbar.append(status,add);
      bind(input,'input',()=>{limit=120;fill();});mount.append(input,toolbar,list);fill();focusFirst();
    }
    function currentTimeline(){
      const visits=read('visits');return visits===null?null:getTimeline([...places().values()],visits);
    }
    function renderTimeline(){
      if(!sections.has('visits')||!begin('timeline'))return;selectedTrip=null;activeEdit=null;
      mount.append(header('Travel timeline',home),hint('Private planning · sync in Account'));
      const timeline=currentTimeline();
      if(!timeline){showError('Visit-date storage is unavailable.');return;}
      if(!timeline.months.length&&!timeline.undated.length)mount.append(node('p','plan-empty','Mark a place visited to start your timeline.'));
      for(const group of timeline.months){
        const section=node('section','plan-timeline-group'),heading=node('h5','plan-month',monthText(group.month));
        const mapLink=button('View on map',()=>mapEntries(group.entries,monthText(group.month)),'plan-small-link','map-location-dot');
        const head=node('div','plan-timeline-heading');head.append(heading,mapLink);section.append(head);
        for(const item of group.entries)section.append(timelineRow(item));mount.append(section);
      }
      if(timeline.undated.length){
        const section=node('section','plan-timeline-group');section.append(node('h5','plan-month','Undated visits'));
        for(const item of timeline.undated)section.append(timelineRow(item));mount.append(section);
      }
      focusFirst();
    }
    function timelineRow(item){
      const row=node('div','plan-timeline-row');
      row.append(listRow(nameOf(item),item.countryName,()=>openExisting(item)));
      const date=button(item.date?dateText(item.date):'Add date',()=>renderVisitEdit(makeRef(item),item.date),'plan-date-action',item.date?'pen':'calendar-days');
      date.setAttribute('aria-label',item.date?dateText(item.date)+' · Edit visit date for '+nameOf(item):'Add date for '+nameOf(item));row.append(date);return row;
    }
    function renderVisitEdit(ref,date){
      if(!begin('visit-edit'))return;activeEdit=ref;
      const item=places().get(refKey(ref));if(!item||item.spot.visited!==true){renderTimeline();return;}
      mount.append(header('Visit date',renderTimeline),hint('Private planning · sync in Account'),node('p','plan-summary',nameOf(item)+' · '+item.countryName));
      const form=node('form','plan-form');const field=labelInput('Visit date',validDate(date)?date:'','date');field.input.max=todayISO();
      const save=node('button','glass-btn plan-btn plan-primary','Save date');save.type='submit';
      function saveDate(value){
        if(!verified())return;
        const latest=places().get(refKey(ref));if(latest?.spot.visited!==true){showError('This place is no longer marked visited.',form);return;}
        if(value&&(!validDate(value)||value>todayISO())){showError('Choose a real date on or before today.',form);return;}
        if(change('visits',old=>setVisitDate(old,ref,value)))renderTimeline();
      }
      form.append(field.wrap,save);
      if(date)form.append(button('Clear date',()=>saveDate('')));
      bind(form,'submit',e=>{e.preventDefault();if(!field.input.value){showError('Choose a visit date, or clear the existing date.',form);return;}saveDate(field.input.value);});
      mount.append(form);focusFirst();
    }
    function refresh(){
      if(!verified())return; // never let a previous account's planning content remain visible
      if(mode==='home')renderHome();else if(mode==='trips')renderTrips();else if(mode==='detail')renderTrip(selectedTrip);else if(mode==='timeline')renderTimeline();
      // A form/picker can contain unsaved local form values. Leave it in place for the same account.
    }
    return {renderHome,clear,refresh,openTrips:()=>{if(!sections.has('trips'))return;renderHome();renderTrips();},openNewTrip:(refs=[])=>{if(!sections.has('trips'))return;renderHome();renderForm(null,refs);},openTimeline:()=>{if(!sections.has('visits'))return;renderHome();renderTimeline();}};
  }
  return {create,validDate,tripDraft,uniqueRefs,moveRef,setVisitDate,getTimeline,indexPlaces,makeRef,refKey,pruneTripLegs};
});
