/* Presentation only. Controller owns map, measurements and persistence. */
(function(root){
  'use strict';
  const TOOLS=[['routes','Routes'],['measure','Measure'],['area','Draw area'],['compare','Compare']];
  const MODES=[['','Choose transport'],['car','Car'],['bus','Bus'],['train','Train'],['walk','Walk'],['flight','Flight'],['boat','Boat']];
  const str=v=>String(v??'');
  const esc=v=>str(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num=v=>Number.isFinite(v)?v:null;
  const distance=v=>num(v)===null?'—':v<1?Math.round(v*1000).toLocaleString()+' m':v.toLocaleString(undefined,{maximumFractionDigits:v<10?2:1})+' km';
  const area=v=>num(v)===null?'—':v<1?Math.round(v*1e6).toLocaleString()+' m²':v.toLocaleString(undefined,{maximumFractionDigits:2})+' km²';
  const title=(p,i)=>p?.name||'Point '+(i+1);
  const icon=(name)=>({
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    back:'<path d="m15 5-7 7 7 7"/>',
    undo:'<path d="M9 7 4 12l5 5M4 12h10a5 5 0 0 1 5 5"/>',
    down:'<path d="m7 10 5 5 5-5"/>',
    pin:'<path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>'
  })[name]||'';
  const glyph=n=>'<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+icon(n)+'</svg>';
  const button=(action,label,disabled=false,cls='',extra='')=>'<button type="button" class="mtp-btn '+cls+'" data-mtp-action="'+action+'" '+(disabled?'disabled ':'')+extra+'>'+label+'</button>';
  const placeId=p=>p?.id??p?.spotId??'';
  function photoSrc(value){
    if(typeof value!=='string')return '';
    if(/^data:image\/(?:jpeg|png|webp);base64,/i.test(value)||/^blob:/i.test(value)||/^https:\/\//i.test(value))return value;
    return '';
  }
  function create({mount,onAction,getPlaces=()=>[]}){
    if(!mount||typeof onAction!=='function')throw new TypeError('Map Tools mount and action handler required');
    let state=null,alive=true,tripName='',tripKey=undefined;
    const searchText=v=>str(v).normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase().trim();
    const refKey=p=>JSON.stringify([str(p?.countryName||p?.country),str(placeId(p))]);
    mount.classList.add('map-tools-panel');
    function resolve(p){
      if(!p)return null;
      const id=typeof p==='string'?p:placeId(p);
      const list=getPlaces();
      const country=typeof p==='object'?(p.countryName||p.country):null;
      const found=Array.isArray(list)?list.find(x=>String(placeId(x))===String(id)&&(!country||String(x.countryName||x.country)===String(country))):null;
      return found?{...p,...found}:typeof p==='object'?p:{id,name:'Saved place'};
    }
    function legMarkup(leg,i){
      const selected=MODES.find(([key])=>key===(leg?.mode||''))||MODES[0];
      const ground=['car','bus','train','walk'].includes(leg?.mode);
      const active=state.editingLeg===i;
      const waypoint=ground?'<div class="mtp-waypoint">'+(active?button('finishWaypoints','Finish leg',false,'mtp-secondary'):button('editWaypoints','Draw leg',false,'mtp-secondary','data-leg="'+i+'"'))+button('clearWaypoints','Clear leg',!(leg?.waypoints?.length),'mtp-secondary','data-leg="'+i+'"')+'</div>':'';
      return '<div class="mtp-leg"><span class="mtp-line" aria-hidden="true"></span><details class="mtp-leg-picker" data-leg-picker="'+i+'"><summary data-focus="leg-'+i+'" aria-label="Transport for leg '+(i+1)+': '+selected[1]+'">'+selected[1]+glyph('down')+'</summary><div class="mtp-options">'+MODES.map(([key,label])=>button('legMode',label+(key===selected[0]?'<span aria-hidden="true">✓</span>':''),false,'','data-focus="leg-choice-'+i+'-'+key+'" data-leg="'+i+'" data-mode="'+key+'" aria-pressed="'+(key===selected[0])+'"')).join('')+'</div></details><span class="mtp-leg-distance">'+distance(leg?.distanceKm)+'</span></div>'+waypoint;
    }
    function pointsMarkup(points,legs,route){
      return '<ol class="mtp-points">'+points.map((p,i)=>'<li><div class="mtp-point"><span class="mtp-number">'+(i+1)+'</span><span class="mtp-point-name">'+esc(title(p,i))+'</span></div>'+(route&&i<points.length-1?legMarkup(legs[i],i):'')+'</li>').join('')+'</ol>';
    }
    function compareCard(p,i){
      if(!p)return '<div class="mtp-compare-card mtp-empty-card"><span class="mtp-number">'+(i+1)+'</span><span>Select saved place</span></div>';
      const src=photoSrc(p.photos?.[0]);
      const info=[p.categoryLabel||p.category,p.countryName||p.country].filter(v=>typeof v==='string'&&v);
      const status=p.visited?'Visited':p.starred?'Favorite':'Saved';
      return '<div class="mtp-compare-card">'+(src?'<img class="mtp-photo" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="'+esc(src)+'">':'<span class="mtp-photo mtp-photo-placeholder">'+glyph('pin')+'</span>')+'<div class="mtp-compare-text"><strong>'+esc(p.name||'Saved place')+'</strong><span>'+esc(info.join(' · '))+'</span><span>'+status+'</span></div>'+button('openPlace','Open',!placeId(p),'mtp-mini','data-id="'+esc(placeId(p))+'" data-country="'+esc(p.countryName||p.country||'')+'"')+'</div>';
    }
    function picker(){
      const list=getPlaces();if(!Array.isArray(list)||!list.length)return '';
      const chosen=new Set((state.points||[]).map(refKey)),editing=state.editingLeg!==null&&state.editingLeg!==undefined;
      return '<details class="mtp-place-picker"><summary data-focus="saved-picker">Saved places '+glyph('down')+'</summary><div class="mtp-picker-content"><input type="search" class="mtp-place-search" data-mtp-search data-focus="saved-search" placeholder="Search saved places" aria-label="Search saved places" autocomplete="off"><div class="mtp-picker-status" data-mtp-picker-status role="status"></div><div class="mtp-place-options" role="group" aria-label="Saved places">'+list.map(p=>{
        const name=p.name||'Saved place',country=p.countryName||p.country||'',category=p.categoryLabel||p.category||'',selected=!editing&&chosen.has(refKey(p));
        const symbol=/^[a-z0-9-]+$/.test(p.glyph||'')?'<i class="fa-solid fa-'+esc(p.glyph)+'" aria-hidden="true"></i>':glyph('pin');
        const star=p.starred?'<i class="fa-solid fa-star mtp-place-star" aria-hidden="true" title="Favorite"></i>':'';
        return button('selectPlace','<span class="mtp-place-glyph" aria-hidden="true">'+symbol+'</span><span class="mtp-place-info"><span class="mtp-place-title"><strong>'+esc(name)+'</strong>'+star+'</span><small>'+esc([country,category].filter(Boolean).join(' · '))+'</small></span><span class="mtp-place-action" aria-hidden="true">'+(selected?'✓':'+')+'</span>',!placeId(p)||selected,'mtp-place-row'+(selected?' is-picked':''),'data-id="'+esc(placeId(p))+'" data-country="'+esc(country)+'" data-search-text="'+esc(searchText([name,country,category].join(' ')))+'" title="'+esc(name)+'" aria-label="'+esc([name,country,category,p.starred?'Favorite':'',selected?'Already selected':''].filter(Boolean).join(', '))+'"');
      }).join('')+'</div><p class="mtp-picker-empty" data-mtp-picker-empty hidden>No matching places.</p></div></details>';
    }
    function filterPicker(query){
      const q=searchText(query),terms=q.split(/\s+/).filter(Boolean);let count=0;
      for(const row of mount.querySelectorAll('.mtp-place-row')){row.hidden=!terms.every(term=>row.dataset.searchText.includes(term));if(!row.hidden)count++;}
      const status=mount.querySelector('[data-mtp-picker-status]'),empty=mount.querySelector('[data-mtp-picker-empty]');
      if(status)status.textContent=count+' '+(count===1?'place':'places');
      if(empty)empty.hidden=count!==0;
    }
    function render(next){
      if(!alive)return;
      const previous=state;
      const oldPicker=mount.querySelector('.mtp-place-picker'),oldSearch=oldPicker?.querySelector('[data-mtp-search]'),oldList=oldPicker?.querySelector('.mtp-place-options');
      const samePicker=previous&&previous.mode===next?.mode&&(previous.tripId||null)===(next?.tripId||null);
      const pickerOpen=!!samePicker&&!!oldPicker?.open,query=pickerOpen?oldSearch?.value||'':'',pickerScroll=pickerOpen?oldList?.scrollTop||0:0;
      const focusedRow=mount.contains(document.activeElement)&&document.activeElement?.matches('.mtp-place-row')?{id:document.activeElement.dataset.id,country:document.activeElement.dataset.country}:null;
      const selection=oldSearch===document.activeElement?[oldSearch.selectionStart,oldSearch.selectionEnd]:null;
      state=next||{};
      const focus=mount.contains(document.activeElement)?document.activeElement?.getAttribute('data-focus')||document.activeElement?.getAttribute('data-mtp-action'):null;
      const scroll=mount.querySelector('.mtp-body')?.scrollTop||0;
      const key=state.tripId||null;if(key!==tripKey){tripKey=key;tripName=str(state.tripName);}
      const mode=TOOLS.some(x=>x[0]===state.mode)?state.mode:'routes';
      const points=Array.isArray(state.points)?state.points:[],legs=Array.isArray(state.legs)?state.legs:[];
      const closed=!!state.closed;
      const comparisons=(Array.isArray(state.comparison)?state.comparison:points).slice(0,2).map(resolve);
      let content='',primary='';
      if(mode==='routes'){
        const playing=state.playback==='playing',paused=state.playback==='paused',complete=state.playback==='complete';
        const playback=state.canPlay?'<div class="mtp-playback" role="group" aria-label="Route playback">'+(state.playbackReduced?'<small>Playback unavailable with reduced motion.</small>':button(playing?'pauseRoute':'playRoute',playing?'Ⅱ Pause route':paused?'▶ Resume route':complete?'▶ Replay route':'▶ Play route',false,'mtp-secondary','data-focus="route-playback"')+((playing||paused||complete)?button('stopRoute','Stop',false,'mtp-secondary','data-focus="route-stop"'):'')+(complete?'<small role="status">Route complete.</small>':''))+'</div>':'';
        content='<div class="mtp-stat"><strong>'+distance(state.distanceKm)+'</strong><span>Planning route · '+points.length+' stops</span></div>'+playback+(state.canShareTrail?'<div class="mtp-share-trail">'+button('shareTrail','Share trail',false,'mtp-secondary')+'</div>':'')+(points.length?pointsMarkup(points.map(resolve),legs,true):'<p class="mtp-empty">Tap pins on the map or choose saved places.</p>');
        primary=button('saveTrip',state.tripId?'Save route':'Save trip',points.length<2||state.canSaveTrip===false||!!(state.tripId&&state.dirty===false&&tripName===state.tripName)||!tripName.trim(),'mtp-primary');
        content+='<label class="mtp-name-field">Trip name<input data-focus="trip-name" data-mtp-trip-name maxlength="80" value="'+esc(tripName)+'" placeholder="Name this trip" autocomplete="off"></label>';
      }else if(mode==='measure'){
        content='<div class="mtp-stat"><strong>'+distance(state.distanceKm)+'</strong><span>Straight-line distance · '+points.length+' points</span></div>'+(points.length?pointsMarkup(points,[],false):'<p class="mtp-empty">Tap the map or saved pins to measure distance.</p>');
      }else if(mode==='area'){
        content='<div class="mtp-stat"><strong>'+(closed?area(state.areaKm2):'—')+'</strong><span>'+(closed?esc(state.matchedCount??0)+' saved places inside':points.length+' boundary points')+'</span></div>'+(points.length?pointsMarkup(points,[],false):'<p class="mtp-empty">Tap boundary points, then close the area.</p>');
        primary=closed?button('showAreaPlaces','Show places',!Number(state.matchedCount),'mtp-primary'):button('closeArea','Close area',points.length<3,'mtp-primary');
        if(closed&&Number(state.matchedCount)>0)content+='<div class="mtp-area-handoff"><span>Use these saved places</span><div>'+button('createAreaCollection','New collection',false,'mtp-secondary')+button('createAreaTrip','New trip',false,'mtp-secondary')+'</div><small>Review and save before creating anything.</small></div>';
      }else{
        content='<div class="mtp-stat"><strong>'+distance(state.distanceKm)+'</strong><span>Straight-line distance</span></div><div class="mtp-comparison">'+compareCard(comparisons[0],0)+compareCard(comparisons[1],1)+'</div>';
        if(!comparisons.length)content+='<p class="mtp-empty">Tap two saved pins to compare.</p>';
      }
      if(points.length>=2)content=content.replace('<div class="mtp-stat">','<div class="mtp-stat"><button type="button" class="mtp-btn mtp-fit" data-mtp-action="fit" aria-label="Fit '+(mode==='routes'?'route':'selection')+' on map"><i class="fa-solid fa-expand" aria-hidden="true"></i> Fit map</button>');
      if(state.canSelectPlaces&&(mode==='routes'||mode==='compare'))content=picker()+content;
      mount.innerHTML='<header class="mtp-head"><div class="mtp-head-main">'+button('back',glyph('back'),false,'mtp-back','aria-label="Back to map tools"')+'<h2>'+TOOLS.find(x=>x[0]===mode)[1]+'</h2></div>'+button('close',glyph('close'),false,'mtp-close','aria-label="Close map tools"')+'</header>'+
        '<div class="mtp-modes" role="group" aria-label="Map tool">'+TOOLS.map(([id,label])=>button('mode',label,false,'mtp-mode','data-focus="mode-'+id+'" data-mode="'+id+'" aria-pressed="'+(mode===id)+'"')).join('')+'</div>'+
        '<div class="mtp-body">'+content+(state.notice?'<p class="mtp-notice" role="status">'+esc(state.notice)+'</p>':'')+'</div>'+
        '<footer class="mtp-footer">'+button('undo',glyph('undo')+' Undo',!points.length&&!comparisons.length,'mtp-secondary')+button('reset','Reset',!points.length&&!comparisons.length,'mtp-secondary')+primary+'</footer>';
      const newPicker=mount.querySelector('.mtp-place-picker'),newSearch=newPicker?.querySelector('[data-mtp-search]'),newList=newPicker?.querySelector('.mtp-place-options');
      if(newPicker){newPicker.open=pickerOpen;newSearch.value=query;filterPicker(query);if(pickerOpen)newList.scrollTop=pickerScroll;}
      mount.querySelector('.mtp-body').scrollTop=scroll;
      if(focus){let target=[...mount.querySelectorAll('[data-focus],[data-mtp-action]')].find(el=>!el.disabled&&(el.dataset.focus||el.dataset.mtpAction)===focus);if(focus.startsWith('leg-choice-'))target=mount.querySelector('[data-focus=leg-'+focus.split('-')[2]+']');if(focus==='selectPlace'&&newPicker){const rows=[...newList.querySelectorAll('.mtp-place-row')];const index=focusedRow?rows.findIndex(r=>r.dataset.id===focusedRow.id&&r.dataset.country===focusedRow.country):-1;target=pickerOpen?(rows[index]&&!rows[index].disabled&&!rows[index].hidden?rows[index]:rows.slice(index+1).find(r=>!r.disabled&&!r.hidden)||rows.slice(0,index).reverse().find(r=>!r.disabled&&!r.hidden)||newPicker.querySelector('summary')):newPicker.querySelector('summary');}if(focus==='route-stop'&&!target)target=mount.querySelector('[data-focus=route-playback]');target?.focus({preventScroll:true});if(selection&&target===newSearch)try{target.setSelectionRange(...selection)}catch{}}
    }
    function click(e){
      const el=e.target.closest?.('[data-mtp-action]');
      if(!alive||!state||!el||!mount.contains(el)||el.disabled)return;
      const type=el.dataset.mtpAction,action={type};
      if(type==='mode')action.mode=el.dataset.mode;
      if(type==='legMode'){action.index=Number(el.dataset.leg);action.mode=el.dataset.mode||null;}
      if(type==='openPlace'||type==='selectPlace')action.id=el.dataset.id;
      if(type==='openPlace'||type==='selectPlace')action.country=el.dataset.country;
      if(type==='editWaypoints'||type==='clearWaypoints')action.index=Number(el.dataset.leg);
      if(type==='saveTrip'){if(!tripName.trim())return;action.name=tripName.trim();}if(type==='shareTrail')action.name=tripName.trim();
      onAction(action);
    }
    function key(e){if(e.key==='Escape'){const details=e.target.closest?.('details[open]');if(details&&mount.contains(details)){e.preventDefault();e.stopPropagation();details.open=false;details.querySelector('summary')?.focus();}}}
    function input(e){if(!alive||!state||!mount.contains(e.target))return;if(e.target.matches('[data-mtp-search]')){filterPicker(e.target.value);return;}if(!e.target.matches('[data-mtp-trip-name]'))return;tripName=e.target.value;const b=mount.querySelector('[data-mtp-action=saveTrip]');if(b)b.disabled=!tripName.trim()||(state.points?.length||0)<2||state.canSaveTrip===false||!!(state.tripId&&state.dirty===false&&tripName===state.tripName);}
    function clear(){state=null;tripName='';tripKey=undefined;mount.replaceChildren();}
    function destroy(){alive=false;clear();mount.removeEventListener('click',click);mount.removeEventListener('keydown',key);mount.removeEventListener('input',input);mount.classList.remove('map-tools-panel');}
    mount.addEventListener('click',click);mount.addEventListener('keydown',key);mount.addEventListener('input',input);
    return {render,clear,destroy};
  }
  const api={create};if(typeof module==='object'&&module.exports)module.exports=api;else root.PlacesMapToolsPanel=api;
})(typeof window!=='undefined'?window:globalThis);
