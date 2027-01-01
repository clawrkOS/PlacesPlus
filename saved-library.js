/* Presentation preferences and ephemeral selection. Never writes saved data. */
(function(root){
 'use strict';
 const layouts=['list','grid-2','grid-3'];
 const names={'list':'List','grid-2':'Two columns','grid-3':'Three columns'};
 const refKey=(country,spotId)=>JSON.stringify([country,spotId]);
 function create({container,controls,getOwner,getItems,onMap,onShare,onCollection,onTrip,notify,storage=root.localStorage}){
 let owner=null,layout='list',selecting=false,selected=new Map(),destroyed=false;
 const layoutBtn=controls.querySelector('#savedLayoutBtn'),selectBtn=controls.querySelector('#savedSelectBtn'),bar=controls.querySelector('#savedSelectionBar');
 const allBtn=bar.querySelector('[data-library-all]'),mapBtn=bar.querySelector('[data-library-map]'),shareBtn=bar.querySelector('[data-library-share]'),collectionBtn=bar.querySelector('[data-library-collection]'),tripBtn=bar.querySelector('[data-library-trip]'),doneBtn=bar.querySelector('[data-library-done]'),count=bar.querySelector('[data-library-count]');
 const key=()=>owner?'placesplus.library-layout.'+encodeURIComponent(owner):null;
 const knownRefs=()=>new Set((getItems()||[]).map(({countryName,spot})=>refKey(countryName,spot.id)));
 function refs(){
  const current=getOwner()||null;
  if(!owner||current!==owner)return [];
  const items=knownRefs();
  return [...selected.entries()].filter(([id])=>items.has(id)).map(([,r])=>({...r}));
 }
 function syncOwner(){
  const now=getOwner()||null;if(now===owner)return;
  owner=now;selecting=false;selected.clear();layout='list';
  if(owner)try{const saved=storage.getItem(key());if(layouts.includes(saved))layout=saved;}catch{}
 }
 const rowRef=row=>({country:row.dataset.sidebarCountry,spotId:row.dataset.sidebarSpot});
 const visibleRows=()=>[...container.querySelectorAll('[data-sidebar-country][data-sidebar-spot]')];
 const countryRows=()=>[...container.querySelectorAll('[data-sidebar-open-country]')];
 function countryRefs(row,known=knownRefs()){
  const country=row.dataset.sidebarOpenCountry;if(!country||!row.hasAttribute('data-country-select-ids'))return [];
  let ids;try{ids=JSON.parse(row.dataset.countrySelectIds);}catch{return [];}
  if(!Array.isArray(ids))return [];
  return [...new Set(ids)].filter(spotId=>typeof spotId==='string'&&known.has(refKey(country,spotId))).map(spotId=>({country,spotId}));
 }
 function visibleRefs(known=knownRefs()){
  const unique=new Map();
  for(const row of visibleRows()){const r=rowRef(row),k=refKey(r.country,r.spotId);if(known.has(k))unique.set(k,r);}
  for(const row of countryRows())for(const r of countryRefs(row,known))unique.set(refKey(r.country,r.spotId),r);
  return [...unique.values()];
 }

 function refresh(){
  if(destroyed)return;syncOwner();
  const valid=refs();selected=new Map(valid.map(r=>[refKey(r.country,r.spotId),r]));
  container.dataset.libraryLayout=layout;container.classList.toggle('library-selecting',selecting);
  layoutBtn.title='Layout: '+names[layout]+' (change layout)';layoutBtn.setAttribute('aria-label',layoutBtn.title);layoutBtn.dataset.layout=layout;
  selectBtn.setAttribute('aria-pressed',String(selecting));bar.hidden=!selecting;selectBtn.disabled=!owner;
  const known=knownRefs(),visible=visibleRefs(known);layoutBtn.hidden=container.dataset.libraryTask!=='places'&&!visibleRows().length;selectBtn.hidden=container.dataset.libraryTask!=='places'&&!visible.length&&!selecting;
  const shownKeys=new Set(visible.map(r=>refKey(r.country,r.spotId)));const hidden=valid.reduce((n,r)=>n+Number(!shownKeys.has(refKey(r.country,r.spotId))),0);
  count.textContent=valid.length+' selected'+(hidden?' · '+hidden+' hidden':'');const allSelected=visible.length>0&&visible.every(r=>selected.has(refKey(r.country,r.spotId)));
  allBtn.textContent=allSelected?'Clear shown':'Select shown';allBtn.disabled=!visible.length;mapBtn.disabled=!valid.length;shareBtn.disabled=!valid.length;collectionBtn.disabled=!valid.length;if(tripBtn)tripBtn.disabled=!valid.length;
  for(const row of countryRows()){
    if(!row.dataset.countryBaseLabel)row.dataset.countryBaseLabel=row.getAttribute('aria-label')||'';
    const list=countryRefs(row,known);
    if(selecting&&list.length){
      const n=list.filter(r=>selected.has(refKey(r.country,r.spotId))).length;
      row.disabled=false;row.setAttribute('aria-pressed',n===list.length?'true':n?'mixed':'false');
      row.setAttribute('aria-label',(n===list.length?'Clear selection for ':n?'Select remaining places in ':'Select all places in ')+row.dataset.sidebarOpenCountry+' ('+n+' of '+list.length+' selected)');
    }else{
      row.removeAttribute('aria-pressed');row.setAttribute('aria-label',row.dataset.countryBaseLabel);
      row.disabled=selecting&&!list.length;
    }
  }
  for(const row of visibleRows()){
    if(selecting){const r=rowRef(row),checked=selected.has(refKey(r.country,r.spotId));row.setAttribute('aria-pressed',String(checked));}
    else row.removeAttribute('aria-pressed');
  }
 }
 function clear(){selected.clear();selecting=false;refresh();}
 function beginSelection(seed){syncOwner();if(!owner)return false;if(seed!==undefined){if(!Array.isArray(seed))return false;const known=new Set((getItems()||[]).map(({countryName,spot})=>refKey(countryName,spot.id)));const next=new Map();for(const r of seed){if(!r||!known.has(refKey(r.country,r.spotId)))return false;next.set(refKey(r.country,r.spotId),{country:r.country,spotId:r.spotId});}selected=next;}selecting=true;refresh();selectBtn.focus({preventScroll:true});return true;}
 function live(el){return !destroyed&&el.isConnected&&controls.contains(el)&&owner&&getOwner()===owner;}
 layoutBtn.addEventListener('click',()=>{syncOwner();if(!live(layoutBtn))return;layout=layouts[(layouts.indexOf(layout)+1)%layouts.length];try{storage.setItem(key(),layout);}catch{}refresh();});
 selectBtn.addEventListener('click',()=>{syncOwner();if(!live(selectBtn))return;selecting=!selecting;if(!selecting)selected.clear();refresh();if(selecting)doneBtn.focus({preventScroll:true});});
 doneBtn.addEventListener('click',()=>{if(!live(doneBtn))return;clear();selectBtn.focus({preventScroll:true});});
 allBtn.addEventListener('click',()=>{if(!live(allBtn)||!selecting)return;const list=visibleRefs(),remove=list.every(r=>selected.has(refKey(r.country,r.spotId)));for(const r of list){const k=refKey(r.country,r.spotId);if(remove)selected.delete(k);else selected.set(k,r);}refresh();});
 mapBtn.addEventListener('click',()=>{if(live(mapBtn)&&selecting){const list=refs();if(list.length)onMap(list);}});
 shareBtn.addEventListener('click',()=>{if(live(shareBtn)&&selecting){const list=refs();if(list.length)onShare(list);}});
 collectionBtn.addEventListener('click',()=>{if(live(collectionBtn)&&selecting){const list=refs();if(list.length)onCollection?.(list);}});
 tripBtn?.addEventListener('click',()=>{if(live(tripBtn)&&selecting&&!tripBtn.disabled){const list=refs();if(list.length)onTrip?.(list);}});
 function intercept(row){
  syncOwner();if(!owner||!row.isConnected||!container.contains(row))return true;if(!selecting)return false;
  const r=rowRef(row),k=refKey(r.country,r.spotId);if(!r.country||!r.spotId)return true;
  if(selected.has(k))selected.delete(k);else selected.set(k,r);refresh();return true;
 }
 function interceptCountry(row){
  syncOwner();if(!owner||!row.isConnected||!container.contains(row))return true;if(!selecting)return false;
  const list=countryRefs(row);if(!list.length)return true;
  const remove=list.every(r=>selected.has(refKey(r.country,r.spotId)));
  for(const r of list){const k=refKey(r.country,r.spotId);if(remove)selected.delete(k);else selected.set(k,r);}
  refresh();return true;
 }
 function destroy(){destroyed=true;selected.clear();}
 return {refresh,intercept,interceptCountry,clear,beginSelection,getSelectedRefs:refs,destroy};
 }
 const api={create,refKey,layouts};if(typeof module==='object'&&module.exports)module.exports=api;else root.PlacesSavedLibrary=api;
})(typeof window==='object'?window:globalThis);
