/* Browser-only manual collection and Inbox planning. Never mutate or clone
 * the cloud travel payload. All references resolve against the active map. */
(function(root){
  'use strict';
  const label=value=>String(value||'').trim();
  const normalized=value=>label(value).normalize('NFKC').toLocaleLowerCase();
  const unique=values=>[...new Set(values)];
  const validId=value=>typeof value==='string'&&value.length>0&&value.length<=240;
  const validName=value=>typeof value==='string'&&value.trim().length>0&&value.length<=48;
  const validTime=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
  const validCollections=value=>Array.isArray(value)&&value.every(item=>item&&validId(item.id)&&validName(item.name)&&Array.isArray(item.spotIds)&&item.spotIds.every(validId)&&validTime(item.createdAt)&&validTime(item.updatedAt))&&new Set(value.map(item=>item.id)).size===value.length;
  const validInbox=value=>Array.isArray(value)&&value.every(item=>item&&validId(item.spotId)&&validTime(item.createdAt))&&new Set(value.map(item=>item.spotId)).size===value.length;
  const validators={collections:validCollections,inbox:validInbox};
  const failed=error=>({ok:false,error});
  const flatEntries=entries=>entries.flatMap(entry=>(entry.spots||[]).map(spot=>({countryName:entry.countryName,spot})));
  function indexPlaces(items){
    const byId=new Map(),ambiguous=new Set();
    for(const item of items||[]){const id=item?.spot?.id;if(!validId(id))continue;
      if(byId.has(id)){ambiguous.add(id);continue;}byId.set(id,item);}
    for(const id of ambiguous)byId.delete(id);
    return byId;
  }
  function newId(){
    return 'collection_'+(root.crypto?.randomUUID?.()||Date.now().toString(36)+'_'+Math.random().toString(36).slice(2));
  }
  function restoreSelection(current,recovered,availableIds){
    if(!current||!recovered||!Array.isArray(recovered.initialCollectionIds)||!Array.isArray(recovered.collectionIds)||recovered.initialCollectionIds.length>200||recovered.collectionIds.length>200||!recovered.initialCollectionIds.every(validId)||!recovered.collectionIds.every(validId)||typeof recovered.inbox!=='boolean'||typeof recovered.initialInbox!=='boolean')return current;
    const allowed=new Set(availableIds),initial=new Set(recovered.initialCollectionIds),desired=new Set(recovered.collectionIds);
    const selected=new Set(current.collectionIds);
    // Restore the pending changes, not stale membership snapshots from another tab.
    for(const id of initial)if(!desired.has(id))selected.delete(id);
    for(const id of desired)if(!initial.has(id)&&allowed.has(id))selected.add(id);
    return {...current,collectionIds:[...selected].filter(id=>allowed.has(id)),inbox:recovered.inbox!==recovered.initialInbox?recovered.inbox:current.inbox};
  }
  function createModel({planning,getApprovedUserId,getPlaces,now=Date.now,idFactory=newId}){
    const account=()=>{const id=getApprovedUserId?.();return validId(id)?id:null;};
    const all=()=>indexPlaces(getPlaces?.()||[]);
    function get(section,id=account()){
      if(!id||id!==account()||!planning)return null;
      const value=planning.get(section,id);
      return validators[section](value)?value:null;
    }
    function state(id=account()){
      const collections=get('collections',id),inbox=get('inbox',id);
      return collections&&inbox?{accountId:id,collections,inbox}:null;
    }
    function update(section,id,fn){
      if(!id||id!==account()||!planning||get(section,id)===null)return failed('Planning data unavailable on this browser.');
      let problem=null;
      const result=planning.update(section,id,current=>{
        if(!validators[section](current)){problem='Planning data unavailable on this browser.';throw Error(problem);}
        try{return fn(current);}catch(err){problem=err.message;throw err;}
      });
      return result?.ok?result:failed(problem||'Could not save planning changes on this browser.');
    }
    function saveCollection(id,name,addIds=[],removeIds=[],owner=account()){
      name=label(name);
      if(!validName(name))return failed('Enter a collection name (1–48 characters).');
      const known=all(),adds=unique(addIds).filter(key=>known.has(key)),removes=new Set(removeIds);
      if(adds.length!==unique(addIds).length)return failed('A selected place is no longer available. Reopen the collection.');
      const targetId=id||idFactory(),stamp=now();
      const result=update('collections',owner,current=>{
        if(current.some(c=>normalized(c.name)===normalized(name)&&c.id!==targetId))throw Error('A collection with this name already exists.');
        const prior=current.find(c=>c.id===targetId);
        if(id&&!prior)throw Error('This collection is no longer available.');
        if(!id&&prior)throw Error('Could not create a unique collection. Try again.');
        if(!id&&current.length>=200)throw Error('This browser already has 200 collections.');
        const spotIds=unique([...(prior?.spotIds||[]).filter(key=>!removes.has(key)),...adds]);
        const next={id:targetId,name,spotIds,createdAt:prior?.createdAt??stamp,updatedAt:stamp};
        return prior?current.map(c=>c.id===targetId?next:c):[...current,next];
      });
      return result.ok?{...result,id:targetId}:result;
    }
    function deleteCollection(id,owner=account()){
      return update('collections',owner,items=>items.filter(item=>item.id!==id));
    }
    function groups(filteredEntries,stateValue=state()){
      if(!stateValue)return [];
      const known=all(),filtered=indexPlaces(flatEntries(filteredEntries));
      const match=ids=>unique(ids).filter(id=>known.has(id)&&filtered.has(id)).map(id=>filtered.get(id));
      const inboxRefs=stateValue.inbox.slice().sort((a,b)=>b.createdAt-a.createdAt).map(ref=>ref.spotId);
      const inboxTotal=inboxRefs.filter(id=>known.has(id)).length;
      const result=inboxTotal?[{key:'local-inbox',label:'Inbox',icon:'↳',kind:'inbox',items:match(inboxRefs),total:inboxTotal}]:[];
      for(const collection of stateValue.collections.slice().sort((a,b)=>a.name.localeCompare(b.name))){
        result.push({key:'manual:'+collection.id,label:collection.name,icon:'▱',kind:'manual',id:collection.id,items:match(collection.spotIds),total:unique(collection.spotIds).filter(id=>known.has(id)).length});
      }
      return result;
    }
    function snapshot(spotId){
      const s=state();if(!s)return null;
      const ids=s.collections.filter(c=>c.spotIds.includes(spotId)).map(c=>c.id);
      const needsReview=!!spotId&&s.inbox.some(item=>item.spotId===spotId);
      return {accountId:s.accountId,spotId:spotId||null,initialCollectionIds:ids,collectionIds:ids.slice(),initialInbox:needsReview,inbox:needsReview};
    }
    function applySnapshot(draft,spotId){
      if(!draft)return {ok:true,changed:false};
      const initial=new Set(draft.initialCollectionIds),desired=new Set(draft.collectionIds);
      const adds=[...desired].filter(id=>!initial.has(id)),removes=[...initial].filter(id=>!desired.has(id));
      const inboxChanged=!!draft.inbox!==!!draft.initialInbox;
      if(!adds.length&&!removes.length&&!inboxChanged)return {ok:true,changed:false};
      if(draft.accountId!==account()||!all().has(spotId)||(draft.spotId&&draft.spotId!==spotId))return failed('Planning selection changed. Reopen the place editor.');
      let collectionResult={ok:true},inboxResult={ok:true};
      if(adds.length||removes.length){
        collectionResult=update('collections',draft.accountId,current=>{
          if(adds.some(id=>!current.some(c=>c.id===id)))throw Error('A selected collection has been removed.');
          return current.map(c=>{
            if(adds.includes(c.id))return {...c,spotIds:unique([...c.spotIds,spotId]),updatedAt:now()};
            if(removes.includes(c.id))return {...c,spotIds:c.spotIds.filter(id=>id!==spotId),updatedAt:now()};
            return c;
          });
        });
      }
      if(inboxChanged){
        inboxResult=update('inbox',draft.accountId,current=>{
          if(draft.inbox)return current.some(item=>item.spotId===spotId)?current:[...current,{spotId,createdAt:now()}];
          return current.filter(item=>item.spotId!==spotId);
        });
      }
      if(!collectionResult.ok||!inboxResult.ok)return failed('Place saved, but some planning changes could not be saved on this browser.');
      return {ok:true,changed:!!(adds.length||removes.length||inboxChanged),inboxAdded:inboxChanged&&!!draft.inbox,inboxCleared:inboxChanged&&!draft.inbox};
    }
    return{account,all,state,groups,snapshot,applySnapshot,saveCollection,deleteCollection};
  }
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  function create(options){
    const model=createModel(options);
    const panel=options.editorPanel;
    let editorDraft=null,owner=null,manager=null;
    function resetAccount(){
      const id=model.account();
      if(id!==owner){
        owner=id;editorDraft=null;manager=null;
        if(panel){panel.hidden=true;panel.replaceChildren();}
      }
    }
    function renderEditor(spotId,recovered=null){
      resetAccount();editorDraft=model.snapshot(spotId);
      const state=model.state();
      if(editorDraft&&state&&recovered)editorDraft=restoreSelection(editorDraft,recovered,state.collections.map(c=>c.id));
      const draft=editorDraft;
      if(!panel)return;
      panel.hidden=!editorDraft;
      panel.open=false;
      panel.replaceChildren();
      if(!editorDraft)return;
      if(!state){panel.hidden=true;editorDraft=null;return;}
      const choices=state.collections.slice().sort((a,b)=>a.name.localeCompare(b.name));
      panel.innerHTML='<summary>Planning <span class="planning-summary-note"></span></summary><div class="planning-editor-content"><label class="planning-check"><input type="checkbox" data-planning-inbox '+(editorDraft.inbox?'checked':'')+'><span>'+(editorDraft.initialInbox?'In Inbox':'Save to Inbox')+'</span></label>'+(choices.length?'<div class="planning-choice-label">Collections</div><div class="planning-memberships">'+choices.map(c=>'<label class="planning-check"><input type="checkbox" data-planning-member="'+esc(c.id)+'" '+(editorDraft.collectionIds.includes(c.id)?'checked':'')+'><span>'+esc(c.name)+'</span></label>').join('')+'</div>':'<p class="planning-hint">Create collections in Saved Places.</p>')+'<small class="planning-hint">Private planning · sync in Account.</small></div>';
      const current=control=>panel.isConnected&&control?.isConnected&&panel.contains(control)&&editorDraft===draft&&model.account()===draft.accountId;
      const updateLabel=()=>{
        const detail=panel.querySelector('.planning-summary-note');if(!detail||!current(detail))return;
        detail.textContent=[draft.inbox?'Inbox':'',draft.collectionIds.length?draft.collectionIds.length+' collection'+(draft.collectionIds.length===1?'':'s'):''].filter(Boolean).join(' · ');
      };
      panel.querySelector('[data-planning-inbox]').addEventListener('change',event=>{if(!current(event.currentTarget))return;draft.inbox=event.target.checked;updateLabel();});
      panel.querySelectorAll('[data-planning-member]').forEach(control=>control.addEventListener('change',event=>{
        if(!current(event.currentTarget))return;
        const selected=new Set(draft.collectionIds),id=event.target.dataset.planningMember;
        if(event.target.checked)selected.add(id);else selected.delete(id);
        draft.collectionIds=[...selected];updateLabel();
      }));
      updateLabel();
    }
    function markInboxDraft(){
      if(!editorDraft||editorDraft.accountId!==model.account())return false;
      const control=panel?.querySelector('[data-planning-inbox]');
      if(!control?.isConnected||!panel.contains(control))return false;
      control.checked=true;control.dispatchEvent(new Event('change',{bubbles:true}));return true;
    }
    function editorSnapshot(){
      if(!editorDraft||editorDraft.accountId!==model.account())return null;
      return {...editorDraft,token:editorDraft,initialCollectionIds:editorDraft.initialCollectionIds.slice(),collectionIds:editorDraft.collectionIds.slice()};
    }
    function editorDirty(){
      const d=editorSnapshot();
      return !!d&&(d.inbox!==d.initialInbox||d.collectionIds.length!==d.initialCollectionIds.length||d.collectionIds.some(id=>!d.initialCollectionIds.includes(id)));
    }
    function recoverySnapshot(){const d=editorSnapshot();return d?{collectionIds:d.collectionIds,initialCollectionIds:d.initialCollectionIds,inbox:!!d.inbox,initialInbox:!!d.initialInbox}:null;}
    function applyEditorSnapshot(snapshot,spotId,{asNewCopy=false}={}){
      if(snapshot&&snapshot.token!==editorDraft){
        // A detached or replaced editor must never write stale planning selections.
        if(snapshot.inbox===snapshot.initialInbox&&snapshot.collectionIds.length===snapshot.initialCollectionIds.length&&snapshot.collectionIds.every(id=>snapshot.initialCollectionIds.includes(id)))return {ok:true,changed:false};
        return failed('Place saved, but planning changed while editing. Open the place again.');
      }
      if(snapshot&&asNewCopy&&snapshot.spotId&&snapshot.spotId!==spotId)snapshot={...snapshot,spotId:null,initialCollectionIds:[],initialInbox:false};
      return model.applySnapshot(snapshot,spotId);
    }
    function getGroups(filteredEntries){
      resetAccount();const state=model.state();
      return {available:!!state,groups:model.groups(filteredEntries,state)};
    }
    function prefix(available){
      return available?'<div class="planning-collection-header"><span class="planning-local-note">Sync in Account</span><button type="button" class="glass-btn planning-small-action" data-planning-new><i class="fa-solid fa-plus" aria-hidden="true"></i> New collection</button></div><div data-planning-manager="new"></div>':model.account()?'<p class="planning-hint">Planning unavailable on this browser. Existing places are unchanged.</p>':'';
    }
    function groupAction(group){
      return group.kind==='manual'?'<button type="button" class="glass-btn saved-collection-share" data-planning-manage="'+esc(group.id)+'">Manage</button>':'';
    }
    function groupHost(group){
      return group.kind==='manual'?'<div data-planning-manager="'+esc(group.id)+'"></div>':'';
    }
    function rowAction(group,item,row){
      if(group.kind!=='inbox')return row;
      return '<div class="planning-inbox-row">'+row+'<button type="button" class="glass-btn planning-small-action" data-planning-review="'+esc(item.spot.id)+'" data-planning-country="'+esc(item.countryName)+'">Review</button></div>';
    }
    function managerForm(host,draft){
      if(!host?.isConnected||draft.accountId!==model.account()||manager!==draft)return;
      host.replaceChildren();
      const form=document.createElement('form');form.className='planning-manager';
      form.innerHTML='<label class="add-field-label">Collection name<input class="glass-input add-field" type="text" maxlength="48" required data-planning-name placeholder="e.g. Tokyo weekend"></label><div class="planning-choice-label">Places <span data-planning-count></span></div><input type="search" class="glass-input add-field" data-planning-search placeholder="Search saved places" aria-label="Search available places"><div class="planning-place-choices" data-planning-candidates></div><button class="glass-btn planning-small-action" type="button" data-planning-more hidden>Show more</button><p data-planning-message class="planning-error" role="status" aria-live="polite"></p><div class="planning-manager-actions"><button type="button" class="glass-btn" data-planning-cancel>Cancel</button><button type="submit" class="ui-primary-action">'+(draft.id?'Save changes':'Create collection')+'</button></div>'+(draft.id?'<button type="button" class="glass-btn planning-remove-button" data-planning-delete>Delete folder only</button>':'');
      host.append(form);
      const current=()=>host.isConnected&&form.isConnected&&host.contains(form)&&manager===draft&&model.account()===draft.accountId;
      const nameInput=form.querySelector('[data-planning-name]'),search=form.querySelector('[data-planning-search]'),list=form.querySelector('[data-planning-candidates]'),more=form.querySelector('[data-planning-more]'),message=form.querySelector('[data-planning-message]');
      nameInput.value=draft.name;search.value=draft.search;
      nameInput.addEventListener('input',()=>{if(current())draft.name=nameInput.value;});
      function renderChoices(){
        const query=normalized(draft.search);
        const known=model.all(),matches=[...known.values()].sort((a,b)=>(a.spot.name||'').localeCompare(b.spot.name||'')).filter(item=>!query||normalized((item.spot.name||'')+' '+item.countryName).includes(query));
        list.innerHTML=matches.slice(0,draft.limit).map(item=>'<label class="planning-check planning-place-choice"><span class="planning-thumb" aria-hidden="true">'+(options.categoryGlyph?.(item.spot)||'<i class="fa-solid fa-location-dot"></i>')+(Array.isArray(item.spot.photos)&&item.spot.photos.find(v=>typeof v==='string'&&v.trim())?'<img src="'+esc(item.spot.photos.find(v=>typeof v==='string'&&v.trim()))+'" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="40" height="40">':'')+'</span><span class="planning-place-text"><strong>'+esc(item.spot.name||'Saved place')+'</strong><small>'+esc(item.countryName)+'</small></span><input type="checkbox" data-id="'+esc(item.spot.id)+'" '+(draft.selected.has(item.spot.id)?'checked':'')+'></label>').join('')||'<p class="planning-hint">No matching saved places.</p>';
        list.querySelectorAll('img').forEach(img=>img.addEventListener('error',()=>img.remove(),{once:true}));
        form.querySelector('[data-planning-count]').textContent=[...draft.selected].filter(id=>known.has(id)).length+' selected';
        more.hidden=matches.length<=draft.limit;
      }
      renderChoices();
      search.addEventListener('input',()=>{if(!current())return;draft.search=search.value;draft.limit=80;renderChoices();});
      more.addEventListener('click',()=>{if(!current())return;draft.limit+=80;renderChoices();});
      list.addEventListener('change',event=>{
        if(!current())return;
        const control=event.target.closest('input[data-id]');if(!control?.isConnected||!list.contains(control))return;
        if(control.checked)draft.selected.add(control.dataset.id);else draft.selected.delete(control.dataset.id);
        form.querySelector('[data-planning-count]').textContent=[...draft.selected].filter(id=>model.all().has(id)).length+' selected';
      });
      const close=()=>{manager=null;host.replaceChildren();};
      form.querySelector('[data-planning-cancel]').addEventListener('click',()=>{if(!current())return;close();options.onChange?.();});
      form.addEventListener('submit',event=>{
        event.preventDefault();
        if(!current())return;
        const adds=[...draft.selected].filter(id=>!draft.initial.has(id)),removes=[...draft.initial].filter(id=>!draft.selected.has(id));
        const result=model.saveCollection(draft.id,nameInput.value,adds,removes,draft.accountId);
        if(!result.ok){message.textContent=result.error;return;}
        close();options.onChange?.('manual:'+result.id);options.notify?.(draft.id?'Collection updated':'Collection created');
      });
      form.querySelector('[data-planning-delete]')?.addEventListener('click',async()=>{
        if(!current())return;
        if(!await options.confirm?.('Delete this collection? All its saved places will remain.','Delete folder'))return;
        if(!current())return;
        const result=model.deleteCollection(draft.id,draft.accountId);
        if(!result.ok){message.textContent=result.error;return;}
        close();options.onChange?.();options.notify?.('Collection removed; places kept');
      });
    }
    function openCollectionDraft(container,refs){
      resetAccount();const state=model.state(),known=model.all();
      if(!state||!container?.isConnected||!Array.isArray(refs)||!refs.length)return false;
      const ids=new Set();
      for(const ref of refs){const item=known.get(ref?.spotId);if(!item||item.countryName!==ref.country)return false;ids.add(ref.spotId);}
      const host=container.querySelector('[data-planning-manager="new"]');if(!host)return false;
      manager={accountId:state.accountId,id:null,name:'',selected:ids,initial:new Set(),search:'',limit:80};
      container.querySelectorAll('[data-planning-manager]').forEach(el=>el.replaceChildren());
      managerForm(host,manager);host.querySelector('[data-planning-name]')?.focus({preventScroll:true});host.scrollIntoView({block:'nearest'});
      return true;
    }
    function wire(container){
      resetAccount();const renderOwner=model.account();
      const valid=control=>!!renderOwner&&model.account()===renderOwner&&container.isConnected&&control?.isConnected&&container.contains(control);
      function open(id,control){
        if(!valid(control))return;
        const state=model.state();if(!state)return;
        const collection=state.collections.find(item=>item.id===id);
        if(id!=='new'&&!collection)return;
        const known=model.all(),selected=(collection?.spotIds||[]).filter(key=>known.has(key));
        manager={accountId:state.accountId,id:collection?.id||null,name:collection?.name||'',selected:new Set(selected),initial:new Set(selected),search:'',limit:80};
        container.querySelectorAll('[data-planning-manager]').forEach(el=>el.replaceChildren());
        const host=[...container.querySelectorAll('[data-planning-manager]')].find(el=>el.dataset.planningManager===id);
        managerForm(host,manager);
        host?.querySelector('[data-planning-name]')?.focus();
      }
      container.querySelector('[data-planning-new]')?.addEventListener('click',event=>open('new',event.currentTarget));
      container.querySelectorAll('[data-planning-manage]').forEach(btn=>btn.addEventListener('click',()=>open(btn.dataset.planningManage,btn)));
      container.querySelectorAll('[data-planning-review]').forEach(btn=>btn.addEventListener('click',()=>{if(valid(btn)&&model.state())options.openPlace?.(btn.dataset.planningCountry,btn.dataset.planningReview);}));
      if(manager&&manager.accountId===model.account()){
        const host=[...container.querySelectorAll('[data-planning-manager]')].find(el=>el.dataset.planningManager===(manager.id||'new'));
        if(host)managerForm(host,manager);else manager=null;
      }
    }
    return {model,resetAccount,renderEditor,markInboxDraft,editorSnapshot,recoverySnapshot,restoreEditor:renderEditor,editorDirty,applySnapshot:applyEditorSnapshot,getGroups,prefix,groupAction,groupHost,rowAction,wire,openCollectionDraft,available:()=>!!model.state()};
  }
  const api={createModel,create,indexPlaces,restoreSelection};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.PlacesLibraryPlanning=api;
})(typeof window!=='undefined'?window:globalThis);
