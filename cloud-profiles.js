/* Additive PlacesPlus account layer. The map itself remains framework-free. */
(() => {
  const config = window.PLACESPLUS_CLOUD || {};
  const refPrefix = 'places-photo:';
  function usernameIdentity(value) {
    const username=String(value||'').trim().toLowerCase();
    if(!/^[a-z][a-z0-9_]{2,23}$/.test(username))throw Error('Use 3–24 letters, numbers or underscores, starting with a letter.');
    return username+'@accounts.placesplus.invalid';
  }
  const clone = value => JSON.parse(JSON.stringify(value));
  const empty = () => ({countries:{}});
  const photoEntries = data => Object.values(data.countries || {}).flatMap(country =>
    Array.isArray(country.spots) ? country.spots : []);
  const unwrap = ({data,error}) => { if(error) throw error; return data; };
  const validData = data => data && data.countries && typeof data.countries === 'object' && !Array.isArray(data.countries);
  function mergePlaces(base, incoming) {
    if (!validData(base) || !validData(incoming)) throw Error('Invalid place data');
    const out = clone(base);
    for (const [name, country] of Object.entries(incoming.countries)) {
      if (!country || ['__proto__','constructor','prototype'].includes(name)) continue;
      if (!Object.hasOwn(out.countries,name)) {
        Object.defineProperty(out.countries,name,{value:clone(country), enumerable:true, writable:true, configurable:true});
        continue;
      }
      const target = out.countries[name];
      if (!Array.isArray(target.spots)) target.spots=[];
      if (!target.status || target.status === 'none') target.status=country.status || 'none';
      for (const spot of country.spots || []) {
        if (target.spots.some(s => s.id === spot.id ||
          (s.name === spot.name && s.lat === spot.lat && s.lng === spot.lng))) continue;
        target.spots.push(clone(spot));
      }
    }
    if(window.PlacesCategories)out.customCategories=window.PlacesCategories.mergeCategories(base,incoming);
    return out;
  }
  window.PlacesCloud = {
    mergePlaces,usernameIdentity,
    install(hooks) {
      const panel=document.getElementById('cloudProfilesPanel');
      if (!panel) return null;
      const msg=panel.querySelector('[data-status]');
      const login=panel.querySelector('[data-login]');
      const account=panel.querySelector('[data-account]');
      const sharePanel=document.getElementById('directShareDialog');
      const recipient=sharePanel.querySelector('[data-recipient]');
      const inbox=sharePanel.querySelector('[data-inbox]');
      let client=null, user=null, revision=0, epoch=0, pending=null, timer=null, busy=false, conflict=false;
      let legacy=null, base=null, photoRefs=new Map(), inboxSignature=null, inboxLoading=null, requestsSignature=null,requestsGeneration=0;
      const importingShares=new Set();
      let sendingShare=false,shareSource=null;
      const sharing=window.PlacesSharing, categories=window.PlacesCategories,circle=window.PlacesCircleSharing;
      const circleEnabled=()=>window.PLACES_PRIVATE_CIRCLE_ENABLED===true&&!!circle;
      let friends=[],friendOwner=null,peopleLoad=null,friendReady=false,peopleSignature=null;
      let circleCursor=null,circleNext=null,circlePaging=false,outboxCursor=null,outboxNext=null,outboxSequence=0;
      function resetFriendState(){friends=[];friendOwner=null;peopleLoad=null;friendReady=false;peopleSignature=null;circleCursor=null;circleNext=null;circlePaging=false;outboxCursor=null;outboxNext=null;outboxSequence++;sharePanel.querySelector('[data-outbox]').replaceChildren();}
      async function circleFriends(){
        if(!circleEnabled()||!user)return [];
        const owner=user.id,e=epoch;
        if(peopleLoad&&friendOwner===owner)return peopleLoad;
        friendOwner=owner;
        const load=(async()=>{
          try{
            const rows=await controller.circleRPC('circle_people',{});
            if(epoch!==e||user?.id!==owner)return [];
            friends=circle.acceptedPeople(rows);friendReady=true;return friends;
          }catch{if(epoch===e&&user?.id===owner){friends=[];friendReady=false;}return [];}
        })();
        peopleLoad=load;
        try{return await load;}finally{if(peopleLoad===load)peopleLoad=null;}
      }
      let pendingSession=null, requestMode=false, deferredRemoteRevision=null;
      const setStatus = text => {msg.textContent=text;if(sharePanel.open)sharePanel.querySelector('[data-direct-status]').textContent=text;};
      const planningMount=panel.querySelector('[data-planning-sync]');
      let planningEnabled=false,planningSync=null,planningState=[],planningChoice=null,planningPreference=null,planningLegacySections=new Set(),planningMigrationOwner=null;
      function consentKey(owner){return 'placesplus.planning-sync-consent.v1.'+owner;}
      function readPlanningPreference(owner){try{return localStorage.getItem(consentKey(owner));}catch{return null;}}
      function preparePlanningPreference(){
        if(!user)return;
        planningPreference=readPlanningPreference(user.id);
        planningMigrationOwner=user.id;
        const authorized=planningPreference==='enabled'||planningPreference==='paused';
        const migration=authorized?{sections:[]}:window.PlacesPlanningSync?.prepareMigration({storage:localStorage,store:window.PlacesPlanning,owner:user.id})||{sections:window.PlacesPlanningSync?.SECTIONS||[]};
        planningLegacySections=new Set(migration.sections);
      }
      function allowPlanningMigration(section,owner){
        return owner===planningMigrationOwner&&(planningPreference==='enabled'||!planningLegacySections.has(section));
      }
      function renderPlanning(){
        if(!planningMount)return;
        const toggle=planningMount.querySelector('[data-planning-toggle]'),summary=planningMount.querySelector('[data-planning-status]'),list=planningMount.querySelector('[data-planning-conflicts]');
        toggle.textContent=planningEnabled?'Pause sync':'Resume sync';toggle.disabled=!user;
        summary.textContent=!planningEnabled?'Planning sync paused on this device.':
          planningState.some(x=>x.state==='conflict')?'Planning conflict. Choose which copy to keep.':
          planningState.some(x=>x.state==='migration')?'Existing device-only planning needs a one-time import. Other planning syncs automatically.':
          planningState.some(x=>x.state==='local-error')?'Local planning storage unavailable. Copies are retained.':
          planningState.some(x=>x.state==='invalid')?'Cloud planning needs attention. Local copies are retained.':
          planningState.some(x=>x.state==='denied')?'Planning sync access unavailable. Local copies are retained.':
          planningState.some(x=>x.state==='unavailable')?'Planning sync is not available yet. Local changes remain saved.':
          planningState.some(x=>x.state==='offline')?'Offline or sync unavailable. Local changes are retained.':
          planningState.some(x=>x.state==='deferred')?'Close planning editors to receive cloud changes.':
          planningState.length&&planningState.every(x=>x.state==='synced')?'Planning synced across devices.':'Planning sync pending…';
        list.replaceChildren();
        if(!planningEnabled)return;
        const migrations=planningState.filter(x=>x.state==='migration');
        if(migrations.length){
          const card=document.createElement('div');card.className='planning-sync-conflict';
          const detail=document.createElement('small');detail.textContent=migrations.map(x=>x.label+' ('+x.localCount+')').join(' · ')+' will be uploaded to your private account. Existing cloud copies are not replaced.';card.append(detail);
          const approve=document.createElement('button');approve.type='button';approve.className='glass-btn';approve.dataset.planningImport='';approve.textContent='Import local planning';
          const migrationOwner=user?.id;approve.addEventListener('click',()=>{if(!user||user.id!==migrationOwner||!planningEnabled||!card.isConnected)return;
            try{localStorage.setItem(consentKey(user.id),'enabled');}catch{hooks.notify?.('Could not save import approval.');return;}
            preparePlanningPreference();planningSync?.requestSync();renderPlanning();
          });card.append(approve);list.append(card);
        }
        for(const item of planningState.filter(x=>x.state==='conflict')){
          const card=document.createElement('div');card.className='planning-sync-conflict';
          const title=document.createElement('strong');title.textContent=item.label;card.append(title);
          const detail=document.createElement('small');detail.textContent=item.localCount+' on this device · '+item.remoteCount+' in cloud';card.append(detail);
          const buttons=document.createElement('div');buttons.className='planning-sync-actions';
          for(const [choice,label] of [['local','Keep this device'],['cloud','Use cloud']]){
            const btn=document.createElement('button');btn.type='button';btn.className='glass-btn';btn.textContent=label;
            btn.addEventListener('click',()=>{if(!user||!planningEnabled||!card.isConnected)return;planningChoice={owner:user.id,section:item.section,choice};renderPlanning();});
            buttons.append(btn);
          }
          card.append(buttons);
          if(planningChoice?.owner===user?.id&&planningChoice.section===item.section){
            const warning=document.createElement('small');warning.textContent='Replace the other copy with '+(planningChoice.choice==='local'?'this device':'the cloud')+'? Both copies will be kept in a local conflict backup.';card.append(warning);
            const confirm=document.createElement('button');confirm.type='button';confirm.className='glass-btn';confirm.textContent='Confirm replacement';
            confirm.addEventListener('click',async()=>{const chosen=planningChoice;if(!chosen||chosen.owner!==user?.id||!card.isConnected)return;confirm.disabled=true;const result=await planningSync.resolve(chosen.section,chosen.choice);if(user?.id!==chosen.owner)return;planningChoice=null;renderPlanning();if(!result.ok)hooks.notify?.(result.error);});card.append(confirm);
            const cancel=document.createElement('button');cancel.type='button';cancel.className='glass-btn';cancel.textContent='Cancel';cancel.addEventListener('click',()=>{planningChoice=null;renderPlanning();});card.append(cancel);
          }
          list.append(card);
        }
        if(window.PlacesPlanningSync)for(const section of window.PlacesPlanningSync.SECTIONS){
          const backup=planningSync?.backup(section);if(!backup)continue;
          const button=document.createElement('button');button.type='button';button.className='glass-btn planning-sync-backup';button.textContent='Export '+window.PlacesPlanningSync.labels[section].toLowerCase()+' conflict backup';
          button.addEventListener('click',()=>{const raw=planningSync.backup(section);if(!raw||!user||!button.isConnected)return;const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='placesplus-'+section+'-conflict-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});list.append(button);
        }
      }
      function ensurePlanning(){
        if(planningSync||!window.PlacesPlanningSync||!window.PlacesPlanning)return;
        planningSync=window.PlacesPlanningSync.create({
          store:window.PlacesPlanning,getOwner:()=>planningEnabled?user?.id||null:null,storage:localStorage,validate:(records,section)=>window.PlacesPlanningSync.validateSection(section,records,window.PlacesPlanningValidate),
          readRemote:async(section,owner)=>{if(!user||user.id!==owner)throw Error('Account changed');const value=unwrap(await client.from('places_planning').select('schema_version,revision,records').eq('owner_id',owner).eq('section',section).maybeSingle());return value===null?null:value;},
          saveRemote:async(section,records,expectedRevision,owner)=>{if(!user||user.id!==owner)throw Error('Account changed');const value=unwrap(await client.rpc('save_places_planning',{p_section:section,p_schema_version:1,p_records:records,p_expected_revision:expectedRevision}));const row=Array.isArray(value)?value[0]:value;return {revision:row?.revision};},
          canApplyRemote:section=>!hooks.hasPlanningDraft?.(section),
          canMigrate:allowPlanningMigration,
          onStatus:state=>{planningState=state;renderPlanning();},
          onApplied:section=>hooks.planningChanged?.(section)
        });
      }
      function startPlanning(){
        ensurePlanning();planningChoice=null;preparePlanningPreference();planningEnabled=!!user&&!['paused','paused-auto'].includes(planningPreference);planningState=[];
        if(planningEnabled){planningState=planningSync?.state()||[];planningSync?.sync();}else planningSync?.stop();renderPlanning();
      }
      planningMount?.querySelector('[data-planning-toggle]').addEventListener('click',()=>{
        if(!user)return;ensurePlanning();if(!planningSync)return;
        const explicit=planningPreference==='enabled'||planningPreference==='paused';
        const next=planningEnabled?(explicit?'paused':'paused-auto'):(explicit?'enabled':'auto');
        try{localStorage.setItem(consentKey(user.id),next);}catch{hooks.notify?.('Could not save your sync preference.');return;}
        startPlanning();
      });
      let canReviewAccounts=false, accountSection='identity';
      function showAccountSection(section){
        if(section==='admin'&&!canReviewAccounts)section='identity';
        accountSection=section;
        for(const tab of panel.querySelectorAll('[data-account-tab]')){
          const selected=tab.dataset.accountTab===section;
          tab.setAttribute('aria-pressed',String(selected));
          tab.classList.toggle('tonal-pill-selected',selected);
        }
        for(const area of panel.querySelectorAll('[data-account-section]'))area.hidden=area.dataset.accountSection!==section;
      }
      panel.querySelectorAll('[data-account-tab]').forEach(tab=>tab.addEventListener('click',()=>showAccountSection(tab.dataset.accountTab)));

      const draftKey = () => 'placesplus.cloud.pending.'+user.id;
      function replacePhoto(spot,i,next){
        const prior=spot.photos[i];if(prior===next)return;
        if(spot.photoCredits&&Object.hasOwn(spot.photoCredits,prior)){
          spot.photoCredits[next]=spot.photoCredits[prior];delete spot.photoCredits[prior];
        }
        spot.photos[i]=next;
      }
      const canonical = data => {const output=clone(data);for(const spot of photoEntries(output)) if(Array.isArray(spot.photos)) spot.photos.forEach((src,i)=>{if(photoRefs.has(src))replacePhoto(spot,i,refPrefix+photoRefs.get(src));});return output;};
      const fail = error => setStatus((error?.message || String(error)).includes('SYNC_CONFLICT') ?
        'Another device changed your map. Your edits are retained. Export a backup, then reload or merge.' :
        'Cloud: '+(error?.message || String(error)));
      const keepDraft = () => {
        if(!user || !pending) return false;
        try { localStorage.setItem(draftKey(),JSON.stringify({revision,data:canonical(pending)}));return true; }
        catch { setStatus('Local backup is full. Export JSON before closing this tab.');return false; }
      };
      function clearDraft() {try{localStorage.removeItem(draftKey());}catch{}}
      async function uploadPhoto(src, owner, guard=()=>true) {
        if(!guard())throw Error("Account changed");
        const blob = await (await fetch(src)).blob();
        const extension = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[blob.type];
        if(!extension || blob.size>5242880) throw Error('Photo must be JPEG, PNG or WebP, under 5 MB');
        if(!guard())throw Error('Account changed');
        const path=owner+'/'+crypto.randomUUID()+'.'+extension;
        unwrap(await client.storage.from('place-photos').upload(path,blob,{contentType:blob.type,upsert:false}));
        return path;
      }
      async function stored(data,owner,guard=()=>true) {
        if(!guard())throw Error("Account changed");
        const output=clone(data);
        for(const spot of photoEntries(output)) {
          if(!Array.isArray(spot.photos)) continue;
          for(let i=0;i<spot.photos.length;i++){
            const src=spot.photos[i];
            if(typeof src!=='string') continue;
            const ref=photoRefs.get(src) || (src.startsWith(refPrefix) ? src.slice(refPrefix.length):null);
            if(ref && ref.startsWith(owner+'/')) {replacePhoto(spot,i,refPrefix+ref); continue;}
            if(ref || src.startsWith('data:image/')){
              const resolved=ref ? await signed(ref) : src;
              const path=await uploadPhoto(resolved,owner,guard);
              if(!guard())throw Error('Account changed');
              photoRefs.set(src,path); replacePhoto(spot,i,refPrefix+path);
            }
          }
        }
        return output;
      }
      async function signed(path) {
        const result=unwrap(await client.storage.from('place-photos').createSignedUrl(path,3600));
        photoRefs.set(result.signedUrl,path);
        return result.signedUrl;
      }
      async function hydrate(data) {
        const output=clone(data),refs=[];
        for(const spot of photoEntries(output))if(Array.isArray(spot.photos)){
          for(let i=0;i<spot.photos.length;i++){const src=spot.photos[i];if(typeof src==='string'&&src.startsWith(refPrefix))refs.push({spot,i,path:src.slice(refPrefix.length)});}
        }
        if(!refs.length)return output;
        const paths=[...new Set(refs.map(r=>r.path))],resolved=new Map(),bucket=client.storage.from('place-photos');
        // Batch signed URLs where the SDK supports it, instead of waiting for
        // every saved image sequentially before revealing the approved map.
        if(typeof bucket.createSignedUrls==='function'){
          for(let i=0;i<paths.length;i+=50){
            try{const rows=unwrap(await bucket.createSignedUrls(paths.slice(i,i+50),3600));for(const row of rows||[])if(row.path&&row.signedUrl){resolved.set(row.path,row.signedUrl);photoRefs.set(row.signedUrl,row.path);}}catch{}
          }
        }
        const missing=paths.filter(path=>!resolved.has(path));
        for(let i=0;i<missing.length;i+=6)await Promise.all(missing.slice(i,i+6).map(async path=>{try{resolved.set(path,await signed(path));}catch{}}));
        for(const {spot,i,path} of refs)if(resolved.has(path))replacePhoto(spot,i,resolved.get(path));
        return output;
      }
      async function flush() {
        if(!user || !pending || busy || conflict) return;
        busy=true;
        const sessionEpoch=epoch, owner=user.id, snapshot=pending;
        setStatus('Saving your map…');
        try {
          const data=await stored(snapshot,owner);
          if(epoch!==sessionEpoch) return;
          revision=Number(unwrap(await client.rpc('save_travel_data',{p_data:data,p_revision:revision})));
          base=data;
          if(pending===snapshot){pending=null;clearDraft();setStatus('All changes synced');hooks.saved?.(owner);}
          else {keepDraft();setStatus('More changes waiting…');}
        } catch(error) {
          if(epoch===sessionEpoch){
            conflict=(error.message||'').includes('SYNC_CONFLICT');
            if(keepDraft()){
              fail(error);hooks.notify?.(conflict?'Cloud changed on another device. Your edits are kept locally.':'Cloud save failed. Your edits are kept locally. Open Account.');
            }else{
              setStatus('Cloud save failed and the local backup is full. Export JSON before closing.');
              hooks.notify?.('Cloud save failed. Export JSON before closing.');
            }
          }
        } finally {busy=false;if(pending && pending!==snapshot && !conflict && epoch===sessionEpoch) schedule();}
      }
      function schedule(){clearTimeout(timer);timer=setTimeout(flush,500);}
      async function readRemote(owner=user.id){
        return unwrap(await client.from('travel_data').select('data,revision').eq('owner_id',owner).maybeSingle());
      }
      function holdRemoteForDraft(remote){
        if(!hooks.hasDraft?.())return false;
        const incoming=Number(remote.revision);
        setStatus('New cloud changes are waiting. Finish or cancel your place draft before refreshing.');
        if(deferredRemoteRevision===null||incoming>deferredRemoteRevision){deferredRemoteRevision=incoming;hooks.notify?.('Cloud updates waiting. Your place draft is unchanged.');}
        return true;
      }
      async function refreshRemote(){
        if(!user||busy||pending||conflict)return;
        const e=epoch, remote=await readRemote();
        if(epoch!==e||busy||pending||!remote)return;
        if(Number(remote.revision)>revision){
          if(holdRemoteForDraft(remote))return;
          const hydrated=await hydrate(remote.data);
          if(epoch!==e||busy||pending||Number(remote.revision)<=revision)return;
          if(holdRemoteForDraft(remote))return;
          revision=Number(remote.revision);base=remote.data;deferredRemoteRevision=null;
          hooks.replace(hydrated);updateShareSource();setStatus('Synced from another device');
        }
      }
      async function refreshPeople(){
        if(!user)return;
        const owner=user.id,sessionEpoch=epoch;
        const people=await circleFriends();
        if(epoch!==sessionEpoch||user?.id!==owner)return;
        const signature=JSON.stringify([circleEnabled(),friendReady,people.map(p=>[p.user_id,p.username,p.display_name])]);
        if(signature===peopleSignature){updateShareSource();return;}
        peopleSignature=signature;
        const previous=recipient.value;recipient.replaceChildren();
        const placeholder=document.createElement('option');placeholder.value='';
        placeholder.textContent=!circleEnabled()?'Private Circle not enabled':!friendReady?'Friend sharing unavailable':people.length?'Choose a friend':'No accepted friends';
        recipient.append(placeholder);
        for(const person of people){const opt=document.createElement('option');opt.value=person.user_id;opt.textContent=(person.display_name||person.username)+' (@'+person.username+')';recipient.append(opt);}
        recipient.disabled=sendingShare||!people.length;
        recipient.value=people.some(person=>person.user_id===previous)?previous:'';
        updateShareSource();
      }
      async function refreshInbox(){
        if(!user)return;
        if(inboxLoading)return inboxLoading;
        const load=loadInbox();inboxLoading=load;
        try{return await load;}finally{if(inboxLoading===load)inboxLoading=null;}
      }
      const routeJournalKey=(owner,shareId)=>'placesplus.circle-route-copy.v1.'+encodeURIComponent(owner)+'.'+encodeURIComponent(shareId);
      function readRouteJournal(row,owner){
        try{
          const value=JSON.parse(localStorage.getItem(routeJournalKey(owner,row.id))||'null');
          return circle.validateJournal(row,value,owner)?value:null;
        }catch{return null;}
      }
      function saveRouteJournal(row,owner,journal){
        try{localStorage.setItem(routeJournalKey(owner,row.id),JSON.stringify(journal));return true;}catch{return false;}
      }
      async function importCircleRoute(row,payload,review,decisions,owner,stillCurrent,changedDecisions){
        const store=window.PlacesPlanning;
        if(!store||!store.read('trips',owner)?.ok){setStatus('Trip storage is unavailable on this device.');return;}
        let journal=readRouteJournal(row,owner);
        if(journal?.phase==='complete'){setStatus('This route copy was already saved.');return;}
        if(busy||pending||conflict){setStatus('Wait for your map to finish syncing, then retry this route.');return;}
        let additions=[];
        if(!journal){
          if(changedDecisions()){inboxSignature=null;setStatus('Your places changed. Review updated matches first.');return;}
          const ids=new Set(sharing.allRefs(hooks.current()).map(r=>r.spotId));
          const uuid=()=>{let id;do{id='sp_'+crypto.randomUUID();}while(ids.has(id));ids.add(id);return id;};
          const plan=circle.importPlan(row,review,decisions,uuid);
          if(!plan){setStatus('Choose a distinct saved place or new copy for every route stop.');return;}
          journal={owner,shareId:row.id,phase:'prepared',mapping:plan.mapping,expected:plan.expected,trip:plan.trip};
          additions=plan.additions;
          if(!saveRouteJournal(row,owner,journal)){setStatus('Could not prepare a safe route-copy backup. No places changed.');return;}
        }
        const expected=journal.expected;
        if(expected.some(e=>!e.created&&!circle.matchingPlace(hooks.current(),e))){setStatus('A linked place changed or was removed. This route has not been saved.');return;}
        const created=expected.filter(e=>e.created),present=created.filter(e=>circle.matchingPlace(hooks.current(),e));
        if(present.length>0&&present.length!==created.length){setStatus('Some copied places changed. The route copy is paused; no additional places were added.');return;}
        if(created.length&&!present.length){
          if(journal.phase==='pointsWritten'){setStatus('Copied places are missing. The route copy is paused; no places were recreated.');return;}
          if(created.some(e=>hooks.current()?.countries?.[e.country]?.spots?.some(p=>p.id===e.spotId))){setStatus('A copied place changed. The route copy is paused.');return;}
          if(!additions.length)additions=created.map(e=>({entry:review.find(r=>r.spot.id===circle.virtualId(row.id,e.key)),id:e.spotId}));
          if(additions.some(a=>!a.entry)){setStatus('A route stop is no longer available.');return;}
          const scoped=sharing.selectedPayload(payload,additions.map(a=>a.entry));
          const byId=new Map(additions.map(a=>[a.entry.spot.id,a.id]));
          const allocated=sharing.entries(scoped).map(e=>byId.get(e.spot.id));
          if(allocated.some(id=>!id)){setStatus('Could not prepare route stop copies.');return;}
          if(!stillCurrent()||hooks.hasDraft?.())return;
          hooks.replace(sharing.append(hooks.current(),scoped,{categories,newId:()=>allocated.shift()}));
          controller.changed(hooks.current());
          journal.phase='pointsWritten';saveRouteJournal(row,owner,journal);
          await flush();
          if(!stillCurrent())return;
          if(pending||busy||conflict){inboxSignature=null;setStatus('Point copies are retained. Finish account sync, then resume this route copy.');return;}
        }
        // Do not write the trip sidecar before all copied/linked stops are confirmed in the account map.
        const remote=await readRemote(owner);
        if(!stillCurrent())return;
        if(!expected.every(e=>circle.matchingPlace(remote?.data,e)&&circle.matchingPlace(hooks.current(),e))){inboxSignature=null;setStatus('Waiting for the account map to confirm every route stop. Resume after syncing.');return;}
        const result=store.update('trips',owner,rows=>{
          const existing=rows.find(t=>t.id===journal.trip.id);
          if(existing){if(JSON.stringify(existing)!==JSON.stringify(journal.trip))throw Error('Route receipt conflict');return rows;}
          return [...rows,journal.trip];
        });
        if(!result?.ok){inboxSignature=null;setStatus('Point copies are safe. Could not save the trip on this device; resume from this share.');return;}
        journal.phase='complete';saveRouteJournal(row,owner,journal);
        inboxSignature=null;setStatus('Route copied to Trips on this device. Existing places are unchanged.');
      }
      async function loadInbox(){
        const owner=user.id,sessionEpoch=epoch,page=circleCursor;
        const [shares,people,newShares]=await Promise.all([
          client.from('place_shares').select('id,title,sender_id,payload,created_at').eq('recipient_id',owner).order('created_at',{ascending:false}),
          circleFriends(),
          circleEnabled()?controller.circleRPC('circle_share_list',{p_box:'inbox',p_before_time:page?.created_at||null,p_before_id:page?.id||null,p_limit:10}).catch(()=>[]):Promise.resolve([])
        ]);
        if(epoch!==sessionEpoch||user?.id!==owner||page!==circleCursor)return;
        const last=Array.isArray(newShares)&&newShares.length===10?newShares.at(-1):null;
        circleNext=last&&typeof last.id==='string'&&typeof last.created_at==='string'?{id:last.id,created_at:last.created_at}:null;
        const pagination=sharePanel.querySelector('[data-circle-pagination]');
        if(pagination)pagination.hidden=!circleEnabled()||(!circleCursor&&!circleNext);
        const older=sharePanel.querySelector('[data-circle-older]');if(older)older.hidden=!circleNext;
        const latest=sharePanel.querySelector('[data-circle-latest]');if(latest)latest.hidden=!circleCursor;
        const legacyRows=unwrap(shares)||[];
        const existing=hooks.current();
        const categoryFor=value=>{
          const registry=categories?.registry(existing)||[];
          return registry.find(c=>c.id===value||c.label===value)?.id||'other';
        };
        const newRows=(Array.isArray(newShares)?newShares:[]).filter(row=>row?.recipient_id===owner&&circle?.toLegacy(row,categoryFor));
        const rows=[...legacyRows.map(row=>({...row,isCircle:false})),...newRows.map(row=>({...row,isCircle:true}))].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
        const reviews=rows.map(row=>{
          const payload=row.isCircle?circle.toLegacy(row,categoryFor):sharing.scopePayload(row.payload,sharing.allRefs(row.payload),{photoOwner:row.sender_id,categories});
          return {row,payload,review:sharing.review(existing,payload),sender:people.find(p=>p.user_id===row.sender_id)?.display_name||people.find(p=>p.user_id===row.sender_id)?.username||'Private sender'};
        });
        const signature=JSON.stringify(reviews.map(({row,payload,review,sender})=>[row.id,row.title,row.created_at,row.kind,row.snapshot?.route,sender,payload,review.map(r=>sharing.matchKey(r.match))]));
        if(signature===inboxSignature)return;
        // Don't rebuild a card while somebody is applying a selection.
        if(importingShares.size)return;
        inboxSignature=signature;
        const previouslyOpen=new Set([...inbox.querySelectorAll('details[open][data-share-id]')].map(el=>el.dataset.shareId));
        const countBadge=sharePanel.querySelector('[data-inbox-count]');if(countBadge)countBadge.textContent=String(rows.length);const tabCount=panel.querySelector('[data-inbox-tab-count]');if(tabCount){tabCount.hidden=!rows.length;tabCount.textContent=String(rows.length);}
        inbox.replaceChildren();
        if(!rows.length){inbox.textContent='No shared places yet.';return;}
        for(const {row,payload,review,sender} of reviews){
          const card=document.createElement('article');card.className='cloud-share cloud-inbox-card';
          const title=document.createElement('strong');title.textContent=row.title;
          const meta=document.createElement('small');
          const date=new Date(row.created_at),isRoute=row.isCircle&&['trip','trail'].includes(row.kind);meta.textContent=sender+' · '+review.length+' '+(review.length===1?'place':'places')+(isRoute?' · '+row.kind:'')+(Number.isFinite(date.getTime())?' · '+date.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'');
          const label=document.createElement('div');label.className='cloud-inbox-title';label.append(title,meta);
          const preview=document.createElement('details');preview.dataset.shareId=row.id;preview.open=previouslyOpen.has(row.id);
          const summary=document.createElement('summary');
          const summaryLabel=document.createElement('span');summaryLabel.textContent='Review places';summary.append(summaryLabel);
          const matches=review.filter(entry=>entry.match.status!=='new').length;
          if(matches){const count=document.createElement('small');count.className='share-match-count';count.textContent=matches+' '+(matches===1?'match':'matches');summary.append(count);}
          preview.append(summary);
          const list=document.createElement('div');list.className='share-review-list';preview.append(list);
          const decisions=new Map(),controls=[];
          const journal=isRoute?readRouteJournal(row,owner):null;
          if(isRoute){const routeInfo=document.createElement('p');routeInfo.className='share-route-review-note';routeInfo.textContent='Choose a distinct saved or new place for every stop. Route copies go to Trips on this device.';preview.insertBefore(routeInfo,list);}
          function updateAdd(){
            const count=sharing.chosen(review,decisions).length;
            if(isRoute){
              const mapped=review.every(entry=>decisions.get(entry.key)===(entry.match.status==='new'?'add':'copy')||entry.match.status!=='new'&&decisions.get(entry.key)==='link');
              add.disabled=importingShares.has(row.id)||journal?.phase==='complete'||(!journal&&!mapped);
              add.textContent=journal?.phase==='complete'?'Route already copied':journal?'Resume route copy':'Save route copy';
            }else{add.disabled=!count||importingShares.has(row.id);add.textContent=count?'Add '+count+' '+(count===1?'place':'places'):'No places selected';}
          }
          function comparePlace(title,country,spot){
            const section=document.createElement('div');section.className='share-compare-place';
            const heading=document.createElement('small');heading.textContent=title;
            const name=document.createElement('strong');name.textContent=spot.name;
            const details=document.createElement('small');details.textContent=[country,categories?.meta(spot.category,existing)?.label,spot.photos?.length?spot.photos.length+' photos':''].filter(Boolean).join(' · ');
            section.append(heading,name,details);
            if(Number.isFinite(spot.lat)&&Number.isFinite(spot.lng)){
              const coords=document.createElement('small');coords.textContent=spot.lat.toFixed(5)+', '+spot.lng.toFixed(5);section.append(coords);
            }
            if(spot.notes){const note=document.createElement('p');note.textContent=spot.notes;section.append(note);}
            return section;
          }
          const ordered=isRoute?row.snapshot.route.stops.map(k=>review.find(entry=>entry.spot.id===circle.virtualId(row.id,k))).filter(Boolean):review;
          for(const [entryIndex,entry] of ordered.entries()){
            const item=document.createElement('section');item.className='share-review-place';item.dataset.shareReview=entry.match.status;
            const head=document.createElement('div');head.className='share-review-head';
            const name=document.createElement('strong');name.textContent=(isRoute?(entryIndex+1)+'. ':'')+entry.spot.name;head.append(name);
            const badge=document.createElement('span');badge.textContent=entry.match.status==='already'?'Already saved':entry.match.status==='possible'?'Possible duplicate':'New';head.append(badge);
            item.append(head);
            const sub=document.createElement('small');const leg=isRoute?row.snapshot.route.legs[entryIndex]:null;sub.textContent=entry.country+(leg?' · '+(leg.mode||'Unspecified transport'):'');item.append(sub);
            const decision=document.createElement('button');decision.type='button';decision.className='share-review-decision';
            const mode=entry.match.status==='new'?'add':'copy';decisions.set(entry.key,mode==='add'?'add':'skip');
            let link=null;
            function renderDecision(){
              const selected=decisions.get(entry.key)===mode;decision.setAttribute('aria-pressed',String(selected));
              if(link)link.setAttribute('aria-pressed',String(decisions.get(entry.key)==='link'));
              const glyph=document.createElement('span');glyph.className='share-review-check';glyph.setAttribute('aria-hidden','true');glyph.textContent=selected?'✓':'';
              const label=document.createElement('span');label.textContent=mode==='add'?'Add place':'Save separate copy';
              decision.replaceChildren(glyph,label);
              decision.setAttribute('aria-label',label.textContent+': '+entry.spot.name);
            }
            decision.addEventListener('click',()=>{
              if(epoch!==sessionEpoch||user?.id!==owner||!card.isConnected||importingShares.has(row.id)||journal)return;
              decisions.set(entry.key,decisions.get(entry.key)===mode?'skip':mode);renderDecision();updateAdd();
            });
            renderDecision();controls.push(decision);
            if(entry.match.status!=='new'){
              const details=document.createElement('details');details.className='share-comparison';
              const heading=document.createElement('summary');heading.textContent='Compare places';details.append(heading);
              const reason=document.createElement('small');reason.className='share-comparison-reason';
              const meters=entry.match.distance;
              const distance=Number.isFinite(meters)?(meters<1?'Same location':meters<1000?Math.round(meters)+' m apart':(meters/1000).toFixed(1)+' km apart'):'';
              reason.textContent=[entry.match.reason,distance].filter(Boolean).join(' · ');details.append(reason);
              const comparison=document.createElement('div');comparison.className='share-comparison-grid';
              comparison.append(comparePlace(entry.match.withinShare?'Earlier in share':'Yours',entry.match.country,entry.match.spot),comparePlace('Shared',entry.country,entry.spot));details.append(comparison);item.append(details);
            }
            item.append(decision);
            if(isRoute&&entry.match.status!=='new'&&!entry.match.withinShare){
              link=document.createElement('button');link.type='button';link.className='share-review-decision share-route-link';link.textContent='Use my saved place';link.setAttribute('aria-pressed','false');
              link.addEventListener('click',()=>{if(epoch!==sessionEpoch||user?.id!==owner||!card.isConnected||importingShares.has(row.id)||journal)return;decisions.set(entry.key,decisions.get(entry.key)==='link'?'skip':'link');renderDecision();updateAdd();});
              item.append(link);controls.push(link);
            }
            if(journal)controls.forEach(button=>button.disabled=true);
            list.append(item);
          }
          if(!review.length){const empty=document.createElement('p');empty.textContent='No shareable locations in this record.';list.append(empty);}
          const add=document.createElement('button');add.type='button';add.dataset.importShare=row.id;updateAdd();
          add.addEventListener('click',async()=>{
            if(epoch!==sessionEpoch||user?.id!==owner||!card.isConnected||importingShares.has(row.id))return;
            if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before importing.');return;}
            const selected=sharing.chosen(review,decisions);
            if(!selected.length&&!isRoute)return;
            const stillCurrent=()=>epoch===sessionEpoch&&user?.id===owner&&card.isConnected;
            const changedDecisions=()=>{
              const now=sharing.review(hooks.current(),payload),byKey=new Map(now.map(r=>[r.key,r]));
              return (isRoute?review.filter(r=>decisions.get(r.key)!=='skip'):selected).some(r=>!byKey.has(r.key)||sharing.matchKey(r.match)!==sharing.matchKey(byKey.get(r.key).match));
            };
            if(!journal&&changedDecisions()){inboxSignature=null;setStatus('Your places changed. Review the updated matches first.');await refreshInbox();return;}
            importingShares.add(row.id);updateAdd();controls.forEach(button=>button.disabled=true);
            try{
              if(isRoute){await importCircleRoute(row,payload,review,decisions,owner,stillCurrent,changedDecisions);return;}
              const scoped=sharing.selectedPayload(payload,selected);
              const copied=await stored(scoped,owner,stillCurrent);
              if(!stillCurrent())return;
              const imported=await hydrate(copied);
              if(!stillCurrent())return;
              if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft, then import again.');return;}
              if(changedDecisions()){inboxSignature=null;setStatus('Your places changed. Review the updated matches first.');return;}
              hooks.replace(sharing.append(hooks.current(),imported,{categories,newId:()=> 'sp_'+crypto.randomUUID()}));
              controller.changed(hooks.current());
              inboxSignature=null;
              setStatus(selected.length+' '+(selected.length===1?'place added':'places added')+'. Existing places unchanged.');
            }catch(e){if(stillCurrent())fail(e);}finally{
              importingShares.delete(row.id);
              if(stillCurrent()){
                controls.forEach(button=>button.disabled=!!journal);updateAdd();
                if(inboxSignature===null)refreshInbox().catch(fail);
              }
            }
          });
          preview.append(add);card.append(label,preview);inbox.append(card);
        }
      }
      async function refreshRequests(){
        if(!user)return;
        const owner=user.id,sessionEpoch=epoch,generation=++requestsGeneration;
        const admin=unwrap(await client.rpc('is_places_admin'));
        if(epoch!==sessionEpoch||user?.id!==owner||generation!==requestsGeneration)return;
        const section=panel.querySelector('[data-admin]');
        canReviewAccounts=!!admin;
        const adminTab=panel.querySelector('[data-account-tab="admin"]');if(adminTab)adminTab.hidden=!admin;
        if(!admin){requestsSignature=null;if(accountSection==='admin')showAccountSection('identity');return;}
        section.hidden=accountSection!=='admin';
        const list=panel.querySelector('[data-requests]');
        const rows=unwrap(await client.from('account_requests').select('user_id,display_name,username,requested_at').eq('state','pending').order('requested_at'));
        if(epoch!==sessionEpoch||user?.id!==owner||generation!==requestsGeneration)return;
        const signature=JSON.stringify(rows.map(row=>[row.user_id,row.display_name,row.username,row.requested_at]));
        if(signature===requestsSignature)return;
        requestsSignature=signature;list.replaceChildren();
        if(!rows.length){list.textContent='No pending requests.';return;}
        for(const row of rows){
          const card=document.createElement('div');card.className='cloud-share';
          const name=document.createElement('span');name.textContent=row.display_name+' · @'+row.username;
          card.append(name);
          const makeButton=(label,action,run)=>{
            const button=document.createElement('button');button.type='button';button.textContent=label;button.dataset.reviewAction=action;
            button.addEventListener('click',run);card.append(button);return button;
          };
          const prompt=document.createElement('span');prompt.hidden=true;prompt.setAttribute('role','status');card.append(prompt);
          const actions=()=>{
            prompt.hidden=true;prompt.textContent='';
            card.querySelectorAll('button').forEach(button=>button.remove());
            makeButton('Approve','approve',()=>confirmReview(true));
            makeButton('Decline','decline',()=>confirmReview(false));
          };
          function confirmReview(approve){
            card.querySelectorAll('button').forEach(button=>button.remove());
            prompt.hidden=false;prompt.textContent=(approve?'Approve':'Decline')+' this request?';
            const cancel=makeButton('Cancel','cancel',()=>{actions();card.querySelector('[data-review-action="'+(approve?'approve':'decline')+'"]')?.focus();});
            makeButton(approve?'Confirm approval':'Confirm decline',approve?'approve':'decline',async()=>{
              if(epoch!==sessionEpoch||user?.id!==owner||!canReviewAccounts||!card.isConnected)return;
              for(const button of card.querySelectorAll('button'))button.disabled=true;
              prompt.textContent=approve?'Approving…':'Declining…';
              try{
                unwrap(await client.rpc('review_places_access',{p_user:row.user_id,p_approve:approve}));
                await refreshRequests();await refreshPeople();
              }catch(e){if(epoch===sessionEpoch){fail(e);if(card.isConnected)actions();}}
            });
            cancel.focus();
          }
          actions();
          list.append(card);
        }
      }
      async function connect(sessionUser) {
        if(user?.id===sessionUser.id)return;
        const profile=unwrap(await client.from('profiles').select('id,display_name,username').eq('id',sessionUser.id).maybeSingle());
        if(!profile){
          pendingSession=sessionUser;
          const name=String(sessionUser.user_metadata?.display_name||'').trim()||'New member';
          const state=unwrap(await client.rpc('request_places_access',{p_name:name}));
          setStatus(state==='declined'?'Your access request was declined.':'Waiting for the owner to approve your account.');
          login.hidden=true;panel.querySelector('[data-account-heading]').textContent='Account request';panel.querySelector('[data-pending-logout]').hidden=false;
          return;
        }
        pendingSession=null;panel.querySelector('[data-pending-logout]').hidden=true;
        const remote=await readRemote(sessionUser.id);
        const restored=await hydrate(remote?.data||empty());
        legacy=clone(hooks.current());
        user=sessionUser;epoch++;if(sharePanel.open)sharePanel.close();shareSource=null;sendingShare=false;resetFriendState();deferredRemoteRevision=null;inboxSignature=null;inboxLoading=null;requestsSignature=null;importingShares.clear();revision=Number(remote?.revision||0);base=remote?.data||empty();
        try{
          preparePlanningPreference();
          hooks.mode(true);
          hooks.replace(restored);
          login.hidden=true;account.hidden=false;panel.querySelector('[data-account-heading]').textContent='Your account';showAccountSection('identity');updateShareSource();
          panel.querySelector('[data-name]').defaultValue=profile.display_name;
          panel.querySelector('[data-name]').value=profile.display_name;
          panel.querySelector('[data-email]').textContent='@'+(profile.username||user.email.split('@')[0]);
          panel.querySelector('[data-import]').disabled=!Object.keys(legacy.countries||{}).length;
          let draft=null;try{draft=JSON.parse(localStorage.getItem(draftKey())||'null');}catch{}
          if(draft && validData(draft.data)){
            pending=draft.data;
            hooks.replace(await hydrate(pending));
            conflict=Number(draft.revision)!==revision;
            if(conflict)setStatus('Unsynced edits recovered, but the server changed. Export a backup before resolving.');
            else schedule();
          }else setStatus(remote?'Your private map is synced':'Private map ready. Import existing local places if you want.');
          hooks.restoreDraft?.(user?.id);
          startPlanning();
          await Promise.all([refreshPeople(),refreshInbox(),refreshRequests()]);
        }catch(error){fail(error);}
      }
      const controller={
        active:()=>!!user,
        async circleRPC(name,args={}){
          const allowed=new Set(['circle_people','circle_request','circle_respond','circle_read_avatar','circle_save_avatar','circle_send','circle_share_list']);
          if(window.PLACES_PRIVATE_CIRCLE_ENABLED!==true||!allowed.has(name)||!user||!client)throw Error('CIRCLE_UNAVAILABLE');
          const owner=user.id,generation=epoch;
          const result=await client.rpc(name,args);
          if(user?.id!==owner||epoch!==generation)throw Error('ACCOUNT_CHANGED');
          return unwrap(result);
        },
        getApprovedUserId:()=>user?.id||null,
        accountId:()=>user?.id||null,
        canonicalPhotoId:src=>photoRefs.has(src)?refPrefix+photoRefs.get(src):src,
        async exportData(data){
          const output=canonical(data);
          for(const spot of photoEntries(output))if(Array.isArray(spot.photos)){
            for(let i=0;i<spot.photos.length;i++){
              const src=spot.photos[i];
              if(typeof src==='string'&&src.startsWith(refPrefix)){
                const path=src.slice(refPrefix.length);
                const blob=unwrap(await client.storage.from('place-photos').download(path));
                spot.photos[i]=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
              }
            }
          }
          return output;
        },
        changed(data){if(!user)return false;pending=clone(data);const backedUp=keepDraft();if(!conflict)schedule();updateShareSource();return backedUp;},
        async openSharing(){
          if(!user)return false;
          showDirectShare('inbox');return true;
        },
        async openShareRefs(refs,title){
          if(!user||sendingShare)return false;
          const available=new Set(sharing.allRefs(hooks.current()).map(sharing.key));
          const selected=[...new Map((refs||[]).filter(ref=>available.has(sharing.key(ref))).map(ref=>[sharing.key(ref),{country:ref.country,spotId:ref.spotId}])).values()];
          if(!selected.length){setStatus('Select places to share first.');return false;}
          shareSource={owner:user.id,kind:'points',refs:selected,label:String(title||'Selected places').slice(0,160)};
          sharePanel.querySelector('[data-share-title]').value=shareSource.label==='Selected places'?'':shareSource.label;
          showDirectShare('compose');refreshPeople().catch(fail);return true;
        },
        async openShareRoute(trip,kind='trip'){
          if(!user||sendingShare||!circleEnabled()||!['trip','trail'].includes(kind))return false;
          let current=trip;
          if(kind==='trip'){const read=window.PlacesPlanning?.read('trips',user.id);current=read?.ok&&read.value.find(t=>t.id===trip?.id);}
          const refs=current?.places,legs=current?.legs||[];
          if(!circle.buildSnapshot(hooks.current(),refs,{kind,legs,routes:window.PlacesTripRoutes,categoryLabel:categoryName})){setStatus('All route stops need valid saved locations.');return false;}
          shareSource={owner:user.id,kind,refs:clone(refs),legs:clone(legs),label:String(current.name|| (kind==='trail'?'Trail':'Trip')).slice(0,160)};
          sharePanel.querySelector('[data-share-title]').value=shareSource.label;
          showDirectShare('compose');refreshPeople().catch(fail);return true;
        },
        async openShare(payload,title){
          // Existing country/collection/single-place actions use the same reference-based flow.
          return controller.openShareRefs(sharing.allRefs(payload),title);
        }
      };
      login.addEventListener('submit',async e=>{
        e.preventDefault();if(!client)return;
        if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before signing in.');return;}
        try{
          setStatus(requestMode?'Requesting account…':'Signing in…');
          if(requestMode){
            const name=usernameIdentity(login.elements.username.value).split('@')[0];
            const result=unwrap(await client.auth.signUp({email:usernameIdentity(login.elements.username.value),password:login.elements.password.value,options:{data:{display_name:name}}}));
            login.elements.password.value='';
            if(result.session)await connect(result.user);
            else setStatus('Account registration is not configured for username-only access yet.');
            return;
          }
          const {user:sessionUser}=unwrap(await client.auth.signInWithPassword({email:usernameIdentity(login.elements.username.value),password:login.elements.password.value}));
          login.elements.password.value='';
          await connect(sessionUser);
        }catch(error){fail(error);}
      });
      panel.querySelector('[data-pending-logout]').addEventListener('click',async()=>{try{unwrap(await client.auth.signOut());pendingSession=null;panel.querySelector('[data-pending-logout]').hidden=true;login.hidden=false;panel.querySelector('[data-account-heading]').textContent='Sign in';setStatus('Signed out. Local map unchanged.');}catch(e){fail(e);}});
      panel.querySelector('[data-signup]').addEventListener('click',()=>{
        requestMode=!requestMode;
        panel.querySelector('[data-account-heading]').textContent=requestMode?'Request access':'Sign in';
        setStatus(requestMode?'Choose a username and password. The owner must approve your account.':'Sign in to sync your private places.');
        login.elements.password.autocomplete=requestMode?'new-password':'current-password';
        login.querySelector('[type=submit]').textContent=requestMode?'Request account':'Sign in';
        panel.querySelector('[data-signup]').textContent=requestMode?'Already have an account?':'Request an account';
      });
      panel.querySelector('[data-rename]').addEventListener('click',async()=>{
        if(!user)return;
        try{const name=panel.querySelector('[data-name]').value.trim(),owner=user.id;unwrap(await client.from('profiles').update({display_name:name}).eq('id',owner));if(user?.id===owner){panel.querySelector('[data-name]').defaultValue=name;setStatus('Profile updated');}}catch(e){fail(e);}
      });
      panel.querySelector('[data-import]').addEventListener('click',async()=>{
        if(!user||!legacy)return;
        if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before importing.');return;}
        const importOwner=user.id;
        if(!await window.confirmPlacesAction('Copy existing browser places into your private account? The original local data will remain unchanged.','Copy places'))return;
        if(user?.id!==importOwner||!legacy||hooks.hasDraft?.())return;
        hooks.replace(mergePlaces(hooks.current(),legacy));controller.changed(hooks.current());
      });
      function categoryName(id){return categories?.meta(id,hooks.current())?.label||String(id||'other');}
      function sourcePayload(){
        if(!user||shareSource?.owner!==user.id)return {countries:{},customCategories:[]};
        return sharing.scopePayload(canonical(hooks.current()),shareSource.refs,{categories});
      }
      function sourceSnapshot(){
        if(!circleEnabled()||!user||shareSource?.owner!==user.id)return null;
        return circle.buildSnapshot(hooks.current(),shareSource.refs,{kind:shareSource.kind,legs:shareSource.legs||[],routes:window.PlacesTripRoutes,categoryLabel:categoryName});
      }
      function showDirectShare(mode){
        sharePanel.querySelector('[data-share-compose]').hidden=mode!=='compose';
        sharePanel.querySelector('[data-share-history]').hidden=mode==='compose';
        sharePanel.querySelector('#directShareHeading').textContent=mode==='compose'?'Share '+(shareSource?.kind==='trip'?'trip':shareSource?.kind==='trail'?'trail':'places'):'Shared places';
        sharePanel.querySelector('[data-direct-status]').textContent='';
        if(mode==='compose'){recipient.value='';updateShareSource();}
        if(!sharePanel.open)sharePanel.showModal();
        if(mode!=='compose')showShareHistory(mode);
      }
      function showShareHistory(mode){
        const sent=mode==='sent';
        sharePanel.querySelector('[data-share-inbox]').hidden=sent;
        sharePanel.querySelector('[data-share-sent]').hidden=!sent;
        for(const b of sharePanel.querySelectorAll('[data-share-history-tab]'))b.setAttribute('aria-pressed',String(b.dataset.shareHistoryTab===mode));
        sharePanel.querySelector('[data-direct-status]').textContent='';
        if(sent){outboxCursor=null;loadOutbox().catch(fail);}else refreshInbox().catch(fail);
      }
      async function loadOutbox(){
        if(!user||!circleEnabled())return;
        const owner=user.id,sessionEpoch=epoch,seq=++outboxSequence,page=outboxCursor;
        const mount=sharePanel.querySelector('[data-outbox]');mount.textContent='Checking sent shares…';
        const [rows,people]=await Promise.all([controller.circleRPC('circle_share_list',{p_box:'outbox',p_before_time:page?.created_at||null,p_before_id:page?.id||null,p_limit:10}),circleFriends()]);
        if(epoch!==sessionEpoch||user?.id!==owner||seq!==outboxSequence)return;
        if(!Array.isArray(rows))throw Error('Could not load sent shares.');
        const last=rows.length===10?rows.at(-1):null;
        outboxNext=last?.id&&last?.created_at?{id:last.id,created_at:last.created_at}:null;
        sharePanel.querySelector('[data-outbox-pagination]').hidden=!outboxCursor&&!outboxNext;
        sharePanel.querySelector('[data-outbox-latest]').hidden=!outboxCursor;sharePanel.querySelector('[data-outbox-older]').hidden=!outboxNext;
        mount.replaceChildren();
        for(const row of rows){
          if(row?.sender_id!==owner||!circle.validShare(row.kind,row.snapshot))continue;
          const recipient=people.find(p=>p.user_id===row.recipient_id),card=document.createElement('article');card.className='cloud-share sent-share-card';card.dataset.outboxShare=row.id;
          const title=document.createElement('strong');title.textContent=String(row.title||'Shared places').slice(0,160);
          const who=document.createElement('span');who.className='sent-share-recipient';who.textContent='To '+(recipient?((recipient.display_name||recipient.username)+' (@'+recipient.username+')'):'Former friend');
          const count=document.createElement('small'),date=new Date(row.created_at);count.textContent=row.snapshot.points.length+' '+(row.snapshot.points.length===1?'place':'places')+(row.kind==='points'?'':' · '+row.kind)+(Number.isFinite(date.getTime())?' · '+date.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'');
          const details=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('ul');summary.textContent='View places';details.append(summary,list);
          for(const point of row.snapshot.points){const li=document.createElement('li');li.textContent=point.name+' · '+point.country;list.append(li);}
          card.append(title,who,count,details);mount.append(card);
        }
        if(!mount.children.length)mount.textContent='No sent shares yet.';
      }
      for(const b of sharePanel.querySelectorAll('[data-share-history-tab]'))b.addEventListener('click',()=>showShareHistory(b.dataset.shareHistoryTab));
      sharePanel.querySelector('[data-outbox-refresh]').addEventListener('click',()=>loadOutbox().catch(fail));
      sharePanel.querySelector('[data-outbox-latest]').addEventListener('click',()=>{outboxCursor=null;loadOutbox().catch(fail);});
      sharePanel.querySelector('[data-outbox-older]').addEventListener('click',()=>{if(outboxNext){outboxCursor=outboxNext;loadOutbox().catch(fail);}});
      function closeDirectShare(){if(!sendingShare&&sharePanel.open)sharePanel.close();}
      sharePanel.querySelector('[data-close-share]').addEventListener('click',closeDirectShare);
      sharePanel.addEventListener('cancel',event=>{event.preventDefault();closeDirectShare();});
      function renderFriendChoices(){
        const mount=sharePanel.querySelector('[data-friend-options]');
        const sig=JSON.stringify(friends.map(p=>[p.user_id,p.username,p.display_name]));
        if(mount.dataset.signature!==sig){
          mount.dataset.signature=sig;mount.replaceChildren();
          for(const person of friends){
            const b=document.createElement('button');b.type='button';b.className='glass-btn direct-share-friend';b.dataset.friendId=person.user_id;
            const identity=document.createElement('span'),name=document.createElement('strong'),handle=document.createElement('small'),mark=document.createElement('span');
            name.textContent=person.display_name||person.username;handle.textContent='@'+person.username;identity.append(name,handle);mark.className='friend-selection-mark';mark.setAttribute('aria-hidden','true');b.append(identity,mark);
            b.addEventListener('click',()=>{if(!sendingShare&&friendReady&&friends.some(f=>f.user_id===person.user_id)){recipient.value=person.user_id;updateShareSource();}});
            mount.append(b);
          }
        }
        for(const b of mount.querySelectorAll('button')){b.disabled=sendingShare||!friendReady;b.setAttribute('aria-pressed',String(b.dataset.friendId===recipient.value));}
      }
      function updateShareSource(){
        const payload=sourcePayload(),entries=sharing.entries(payload),count=entries.length,kind=shareSource?.kind||'points',route=kind!=='points',snapshot=sourceSnapshot();
        sharePanel.querySelector('[data-share-source]').textContent=count?(shareSource?.label==='Selected places'&&count===1?entries[0].spot.name:shareSource?.label||'Places selected'):'No places selected';
        const detail=sharePanel.querySelector('[data-share-count]');if(detail){detail.hidden=!count;detail.textContent=count+' '+(count===1?'place':'places')+' · '+(route?kind:'private share');}
        const preview=sharePanel.querySelector('[data-share-preview]'),list=sharePanel.querySelector('[data-share-preview-list]'),previewDetail=sharePanel.querySelector('[data-share-preview-detail]');
        if(preview&&list&&previewDetail){
          preview.hidden=!count;if(!count)preview.open=false;
          const reviewRows=route&&snapshot?snapshot.points.map((p,i)=>({country:p.country,spot:p,leg:snapshot.route.legs[i]})):entries;
          const fingerprint=JSON.stringify(reviewRows.map(({country,spot,leg})=>[country,spot.name,leg?.mode,leg?.waypoints?.length]));
          if(list.dataset.entries!==fingerprint){
            list.dataset.entries=fingerprint;list.replaceChildren();
            for(const {country,spot,leg} of reviewRows){
              const row=document.createElement('li'),name=document.createElement('strong'),location=document.createElement('small');
              name.textContent=spot.name;location.textContent=country+(leg?' · '+(leg.mode||'No transport'):'');row.append(name,location);list.append(row);
            }
          }
          previewDetail.textContent=route?'Includes route locations and transport. No notes, photos or dates.':'Names, categories and locations only. No notes or photos.';
          previewDetail.hidden=!count;
        }
        if(user){recipient.disabled=sendingShare||!friendReady||recipient.options.length<2;sharePanel.querySelector('[data-share-title]').disabled=sendingShare;}
        const note=sharePanel.querySelector('[data-circle-share-status]');if(note){
          note.textContent=!circleEnabled()?'New sharing requires Private Circle. Existing shares are still available.':!friendReady?'Friend sharing is unavailable. Existing shares are still available.':!friends.length?'Add and accept friends before sharing.':count&&!snapshot?'Every selected place needs valid coordinates and a name. Review your selection.':route?'Includes route locations and transport. No notes or photos.':'Only names, categories and locations are shared.';
        }
        renderFriendChoices();sharePanel.querySelector('[data-close-share]').disabled=sendingShare;
        sharePanel.querySelector('[data-send]').disabled=sendingShare||!circleEnabled()||!friendReady||!friends.some(p=>p.user_id===recipient.value)||!snapshot;
      }
      recipient.addEventListener('change',updateShareSource);
      async function requestId(owner,body){
        if(!crypto?.randomUUID||!crypto?.subtle)throw Error('Secure sharing is unavailable in this browser.');
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)));
        const fingerprint=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
        const key='placesplus.circle-share-retry.'+encodeURIComponent(owner);
        let prior;try{prior=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
        const id=prior?.fingerprint===fingerprint&&typeof prior.id==='string'?prior.id:crypto.randomUUID();
        try{sessionStorage.setItem(key,JSON.stringify({fingerprint,id}));}catch{}
        return {id,key};
      }
      sharePanel.querySelector('[data-send]').addEventListener('click',async()=>{
        if(!user||!circleEnabled()||!friendReady||!friends.some(p=>p.user_id===recipient.value)||sendingShare)return;
        const snapshot=sourceSnapshot(),kind=shareSource?.kind||'points';
        if(!snapshot)return;
        const owner=user.id,sessionEpoch=epoch,recipientId=recipient.value,source=shareSource,count=snapshot.points.length;
        const guard=()=>epoch===sessionEpoch&&user?.id===owner&&shareSource===source;
        const title=sharePanel.querySelector('[data-share-title]').value.trim()||(count===1?snapshot.points[0].name.slice(0,160):'Shared places');
        if(Array.from(title).length>160||/[\x00-\x1f\x7f-\x9f]/.test(title)){setStatus('Choose a share title up to 160 characters.');return;}
        sendingShare=true;updateShareSource();
        try{
          setStatus('Sharing '+count+' '+(count===1?'place':'places')+'…');
          const body={p_recipient:recipientId,p_kind:kind,p_title:title,p_snapshot:snapshot},retry=await requestId(owner,body);
          if(!guard())return;
          const result=await controller.circleRPC('circle_send',{...body,p_request_id:retry.id});
          if(!guard())return;
          if(typeof result!=='string'||!result)throw Error('Could not confirm the share. Retry safely.');
          try{sessionStorage.removeItem(retry.key);}catch{}
          shareSource=null;sharePanel.querySelector('[data-share-title]').value='';
          const sentTo=friends.find(p=>p.user_id===recipientId);const confirmation='Shared '+count+' '+(count===1?'place':'places')+(sentTo?' with '+(sentTo.display_name||sentTo.username):' privately')+'.';setStatus(confirmation);hooks.notify?.(confirmation);window.PlacesSavedLibrarySelection?.clear();sharePanel.close();
        }catch(e){if(guard()){fail(e);refreshPeople().catch(()=>{});}}finally{
          if(epoch===sessionEpoch&&user?.id===owner){sendingShare=false;updateShareSource();}
        }
      });
      async function changeCirclePage(next){
        if(!circleEnabled()||!user||circlePaging||importingShares.size)return;
        const owner=user.id,e=epoch;circlePaging=true;
        try{
          if(inboxLoading)await inboxLoading.catch(()=>{});
          if(e!==epoch||user?.id!==owner)return;
          circleCursor=next;inboxSignature=null;await refreshInbox();
        }catch(error){if(e===epoch&&user?.id===owner)fail(error);}
        finally{if(e===epoch&&user?.id===owner)circlePaging=false;}
      }
      sharePanel.querySelector('[data-circle-older]')?.addEventListener('click',()=>{if(circleNext)changeCirclePage(circleNext);});
      sharePanel.querySelector('[data-circle-latest]')?.addEventListener('click',()=>changeCirclePage(null));
      sharePanel.querySelector('[data-refresh]').addEventListener('click',()=>Promise.all([refreshPeople(),refreshInbox(),refreshRemote()]).catch(fail));
      panel.querySelector('[data-logout]').addEventListener('click',async()=>{
        if(!user)return;
        if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before signing out.');return;}
        if(busy||importingShares.size||sendingShare){setStatus('Wait for the current save, share or import to finish.');return;}
        await flush();
        if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before signing out.');return;}
        if(pending){setStatus('Unsynced edits remain. Export JSON before signing out.');return;}
        try{
          const owner=user.id;unwrap(await client.auth.signOut());
          hooks.clearReloadDraft?.(owner);planningEnabled=false;planningSync?.stop();planningChoice=null;planningState=[];planningPreference=null;planningLegacySections.clear();planningMigrationOwner=null;epoch++;clearTimeout(timer);user=null;if(sharePanel.open)sharePanel.close();deferredRemoteRevision=null;inboxSignature=null;inboxLoading=null;requestsSignature=null;importingShares.clear();photoRefs.clear();
          hooks.mode(false);hooks.replace(legacy||empty());legacy=null;
          login.hidden=false;panel.querySelector('[data-account-heading]').textContent='Sign in';account.hidden=true;inbox.replaceChildren();canReviewAccounts=false;panel.querySelector('[data-account-tab="admin"]').hidden=true;showAccountSection('identity');shareSource=null;sendingShare=false;resetFriendState();recipient.replaceChildren();sharePanel.querySelector('[data-share-title]').value='';updateShareSource();
          setStatus('Signed out. Local map restored.');
        }catch(e){fail(e);}
      });
      async function init(){
        if(!config.url||!config.publishableKey){setStatus('Cloud profiles not connected yet. Your local places are unchanged.');login.hidden=true;hooks.authReady?.();return;}
        try{
          const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
          client=createClient(config.url,config.publishableKey);
          login.hidden=false;panel.querySelector('[data-account-heading]').textContent='Sign in';
          const {session}=unwrap(await client.auth.getSession());
          if(session)await connect(session.user);
          else setStatus('Sign in or request an account. Your local places stay unchanged.');
          hooks.authReady?.();
          function refreshVisibleAccount(){
            if(document.hidden)return;
            if(user){Promise.all([refreshPeople(),refreshRemote(),refreshInbox(),refreshRequests()]).catch(fail);if(planningEnabled)planningSync?.sync();}
            else if(pendingSession)connect(pendingSession).catch(fail);
          }
          setInterval(refreshVisibleAccount,15000);
          document.addEventListener('visibilitychange',refreshVisibleAccount);
          window.addEventListener('storage',event=>{if(!user)return;if(event.key===consentKey(user.id)){startPlanning();return;}if(planningEnabled&&event.key?.startsWith('placesplus.planning-preview.v1.'+user.id+'.'))planningSync?.requestSync();});
          window.addEventListener('online',()=>{if(user){flush();refreshRemote().catch(fail);if(planningEnabled)planningSync?.sync();}});
        }catch(e){fail(e);hooks.authReady?.();}
      }
      init();
      return controller;
    }
  };
})();
