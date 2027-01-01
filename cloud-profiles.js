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
      const recipient=panel.querySelector('[data-recipient]');
      const inbox=panel.querySelector('[data-inbox]');
      let client=null, user=null, revision=0, epoch=0, pending=null, timer=null, busy=false, conflict=false;
      let legacy=null, base=null, photoRefs=new Map(), inboxSignature=null, inboxLoading=null, requestsSignature=null,requestsGeneration=0;
      const importingShares=new Set();
      let sendingShare=false,shareSource=null;
      const sharing=window.PlacesSharing, categories=window.PlacesCategories;
      let pendingSession=null, requestMode=false, deferredRemoteRevision=null;
      const setStatus = text => {msg.textContent=text;};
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
        const people=unwrap(await client.from('profiles').select('id,display_name,username').neq('id',owner));
        if(epoch!==sessionEpoch||user?.id!==owner)return;
        const previous=recipient.value;recipient.replaceChildren();
        const placeholder=document.createElement("option");placeholder.value="";placeholder.textContent=people.length?"Choose a recipient":"No approved profiles yet";recipient.append(placeholder);
        for(const person of people){const opt=document.createElement('option');opt.value=person.id;opt.textContent=person.display_name+' (@'+(person.username||'member')+')';recipient.append(opt);}
        recipient.disabled=sendingShare||!people.length;
        recipient.value=people.some(person=>person.id===previous)?previous:'';
        updateShareSource();
      }
      async function refreshInbox(){
        if(!user)return;
        if(inboxLoading)return inboxLoading;
        const load=loadInbox();inboxLoading=load;
        try{return await load;}finally{if(inboxLoading===load)inboxLoading=null;}
      }
      async function loadInbox(){
        const owner=user.id,sessionEpoch=epoch;
        const [shares,profiles]=await Promise.all([
          client.from('place_shares').select('id,title,sender_id,payload,created_at').eq('recipient_id',owner).order('created_at',{ascending:false}),
          client.from('profiles').select('id,display_name')
        ]);
        if(epoch!==sessionEpoch||user?.id!==owner)return;
        const rows=unwrap(shares),people=unwrap(profiles);
        const existing=hooks.current();
        // A changed saved-place library can change a duplicate decision, even if incoming rows are unchanged.
        const reviews=rows.map(row=>{
          const payload=sharing.scopePayload(row.payload,sharing.allRefs(row.payload),{photoOwner:row.sender_id,categories});
          return {row,payload,review:sharing.review(existing,payload),sender:people.find(p=>p.id===row.sender_id)?.display_name||'Member'};
        });
        const signature=JSON.stringify(reviews.map(({row,payload,review,sender})=>[row.id,row.title,row.created_at,sender,payload,review.map(r=>sharing.matchKey(r.match))]));
        if(signature===inboxSignature)return;
        // Don't rebuild a card while somebody is applying a selection.
        if(importingShares.size)return;
        inboxSignature=signature;
        const previouslyOpen=new Set([...inbox.querySelectorAll('details[open][data-share-id]')].map(el=>el.dataset.shareId));
        const countBadge=panel.querySelector('[data-inbox-count]');if(countBadge)countBadge.textContent=String(rows.length);const tabCount=panel.querySelector('[data-inbox-tab-count]');if(tabCount){tabCount.hidden=!rows.length;tabCount.textContent=String(rows.length);}
        inbox.replaceChildren();
        if(!rows.length){inbox.textContent='No shared places yet.';return;}
        for(const {row,payload,review,sender} of reviews){
          const card=document.createElement('article');card.className='cloud-share cloud-inbox-card';
          const title=document.createElement('strong');title.textContent=row.title;
          const meta=document.createElement('small');
          const date=new Date(row.created_at);meta.textContent=sender+' · '+review.length+' '+(review.length===1?'place':'places')+(Number.isFinite(date.getTime())?' · '+date.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'');
          const label=document.createElement('div');label.className='cloud-inbox-title';label.append(title,meta);
          const preview=document.createElement('details');preview.dataset.shareId=row.id;preview.open=previouslyOpen.has(row.id);
          const summary=document.createElement('summary');
          const summaryLabel=document.createElement('span');summaryLabel.textContent='Review places';summary.append(summaryLabel);
          const matches=review.filter(entry=>entry.match.status!=='new').length;
          if(matches){const count=document.createElement('small');count.className='share-match-count';count.textContent=matches+' '+(matches===1?'match':'matches');summary.append(count);}
          preview.append(summary);
          const list=document.createElement('div');list.className='share-review-list';preview.append(list);
          const decisions=new Map(),controls=[];
          function updateAdd(){
            const count=sharing.chosen(review,decisions).length;
            add.disabled=!count||importingShares.has(row.id);add.textContent=count?'Add '+count+' '+(count===1?'place':'places'):'No places selected';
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
          for(const entry of review){
            const item=document.createElement('section');item.className='share-review-place';item.dataset.shareReview=entry.match.status;
            const head=document.createElement('div');head.className='share-review-head';
            const name=document.createElement('strong');name.textContent=entry.spot.name;head.append(name);
            const badge=document.createElement('span');badge.textContent=entry.match.status==='already'?'Already saved':entry.match.status==='possible'?'Possible duplicate':'New';head.append(badge);
            item.append(head);
            const sub=document.createElement('small');sub.textContent=entry.country;item.append(sub);
            const decision=document.createElement('button');decision.type='button';decision.className='share-review-decision';
            const mode=entry.match.status==='new'?'add':'copy';decisions.set(entry.key,mode==='add'?'add':'skip');
            function renderDecision(){
              const selected=decisions.get(entry.key)===mode;decision.setAttribute('aria-pressed',String(selected));
              const glyph=document.createElement('span');glyph.className='share-review-check';glyph.setAttribute('aria-hidden','true');glyph.textContent=selected?'✓':'';
              const label=document.createElement('span');label.textContent=mode==='add'?'Add place':'Save separate copy';
              decision.replaceChildren(glyph,label);
              decision.setAttribute('aria-label',label.textContent+': '+entry.spot.name);
            }
            decision.addEventListener('click',()=>{
              if(epoch!==sessionEpoch||user?.id!==owner||!card.isConnected||importingShares.has(row.id))return;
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
            item.append(decision);list.append(item);
          }
          if(!review.length){const empty=document.createElement('p');empty.textContent='No shareable locations in this record.';list.append(empty);}
          const add=document.createElement('button');add.type='button';add.dataset.importShare=row.id;updateAdd();
          add.addEventListener('click',async()=>{
            if(epoch!==sessionEpoch||user?.id!==owner||!card.isConnected||importingShares.has(row.id))return;
            if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before importing.');return;}
            const selected=sharing.chosen(review,decisions);
            if(!selected.length)return;
            const stillCurrent=()=>epoch===sessionEpoch&&user?.id===owner&&card.isConnected;
            const changedDecisions=()=>{
              const now=sharing.review(hooks.current(),payload),byKey=new Map(now.map(r=>[r.key,r]));
              return selected.some(r=>!byKey.has(r.key)||sharing.matchKey(r.match)!==sharing.matchKey(byKey.get(r.key).match));
            };
            if(changedDecisions()){inboxSignature=null;setStatus('Your places changed. Review the updated matches first.');await refreshInbox();return;}
            importingShares.add(row.id);updateAdd();controls.forEach(button=>button.disabled=true);
            try{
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
                controls.forEach(button=>button.disabled=false);updateAdd();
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
        user=sessionUser;epoch++;shareSource=null;sendingShare=false;deferredRemoteRevision=null;inboxSignature=null;inboxLoading=null;requestsSignature=null;importingShares.clear();revision=Number(remote?.revision||0);base=remote?.data||empty();
        try{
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
          await Promise.all([refreshPeople(),refreshInbox(),refreshRequests()]);
        }catch(error){fail(error);}
      }
      const controller={
        active:()=>!!user,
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
          hooks.openSettings();
          showAccountSection('sharing');updateShareSource();
          panel.scrollIntoView({block:'start',behavior:'smooth'});
          return true;
        },
        async openShareRefs(refs,title){
          if(!user||sendingShare)return false;
          const available=new Set(sharing.allRefs(hooks.current()).map(sharing.key));
          const selected=[...new Map((refs||[]).filter(ref=>available.has(sharing.key(ref))).map(ref=>[sharing.key(ref),{country:ref.country,spotId:ref.spotId}])).values()];
          if(!selected.length){setStatus('Select places to share first.');return false;}
          shareSource={owner:user.id,refs:selected,label:String(title||'Selected places').slice(0,200)};
          panel.querySelector('[data-share-title]').value=shareSource.label==='Selected places'?'':shareSource.label;
          return controller.openSharing();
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
      function sourcePayload(){
        if(!user||shareSource?.owner!==user.id)return {countries:{},customCategories:[]};
        return sharing.scopePayload(canonical(hooks.current()),shareSource.refs,{categories});
      }
      function updateShareSource(){
        const payload=sourcePayload(),entries=sharing.entries(payload),count=entries.length;
        panel.querySelector('[data-share-source]').textContent=count?(shareSource?.label==='Selected places'&&count===1?entries[0].spot.name:shareSource?.label||'Places selected'):'No places selected';
        const detail=panel.querySelector('[data-share-count]');if(detail){detail.hidden=!count;detail.textContent=count+' '+(count===1?'place':'places')+' · private share';}
        const preview=panel.querySelector('[data-share-preview]'),list=panel.querySelector('[data-share-preview-list]'),previewDetail=panel.querySelector('[data-share-preview-detail]');
        if(preview&&list&&previewDetail){
          preview.hidden=!count;if(!count)preview.open=false;
          const fingerprint=JSON.stringify(entries.map(({country,spot})=>[country,spot.name,!!spot.notes,spot.photos?.length||0]));
          if(list.dataset.entries!==fingerprint){
            list.dataset.entries=fingerprint;list.replaceChildren();
            for(const {country,spot} of entries){
              const row=document.createElement('li'),name=document.createElement('strong'),location=document.createElement('small');
              name.textContent=spot.name;location.textContent=country;row.append(name,location);list.append(row);
            }
            const included=[entries.some(r=>r.spot.notes?.trim())?'notes':'',entries.some(r=>r.spot.photos?.length)?'photos':''].filter(Boolean);
            previewDetail.textContent=included.length?'Includes saved '+included.join(' and ')+'.':'';
            previewDetail.hidden=!included.length;
          }
        }
        const reset=panel.querySelector('[data-share-reset]');if(reset){reset.hidden=!shareSource;reset.disabled=sendingShare;}
        if(user){recipient.disabled=sendingShare||recipient.options.length<2;const title=panel.querySelector('[data-share-title]');title.disabled=sendingShare;title.placeholder=count===1?entries[0].spot.name.slice(0,200):'Shared places';}
        const total=sharing.allRefs(hooks.current()).length;
        const all=panel.querySelector('[data-share-all]');if(all){all.disabled=sendingShare||!user||!total;all.setAttribute('aria-pressed',String(count>0&&count===total));}
        const select=panel.querySelector('[data-share-select]');if(select){select.disabled=sendingShare||!user||!total;select.textContent=count?'Change selection':'Choose places';}
        panel.querySelector('[data-send]').disabled=sendingShare||!recipient.value||!count;
      }
      panel.querySelector('[data-share-reset]')?.addEventListener('click',()=>{if(sendingShare)return;shareSource=null;panel.querySelector('[data-share-title]').value='';updateShareSource();});
      panel.querySelector('[data-share-select]')?.addEventListener('click',()=>{if(!user||sendingShare)return;window.PlacesSavedLibrarySelection?.beginSelection(shareSource?.owner===user.id?shareSource.refs:[]);});
      panel.querySelector('[data-share-all]')?.addEventListener('click',()=>{
        if(!user||sendingShare)return;
        controller.openShareRefs(sharing.allRefs(hooks.current()),'All saved places');
      });
      recipient.addEventListener('change',updateShareSource);
      panel.querySelector('[data-send]').addEventListener('click',async()=>{
        if(!user||!recipient.value||sendingShare)return;
        const payload=sourcePayload(),count=sharing.entries(payload).length;
        if(!count)return;
        const owner=user.id,sessionEpoch=epoch,recipientId=recipient.value,source=shareSource;
        const guard=()=>epoch===sessionEpoch&&user?.id===owner&&shareSource===source;
        const title=panel.querySelector('[data-share-title]').value.trim()||(count===1?sharing.entries(payload)[0].spot.name.slice(0,200):'Shared places');
        sendingShare=true;updateShareSource();
        try{
          setStatus('Sharing '+count+' '+(count===1?'place':'places')+'…');
          const safe=await stored(payload,owner,guard);
          if(!guard())return;
          // Never emit another account's photo references or unknown top-level keys.
          const finalPayload=sharing.scopePayload(safe,sharing.allRefs(safe),{photoOwner:owner,categories});
          if(sharing.entries(finalPayload).length!==count)throw Error('Selected places changed. Try again.');
          unwrap(await client.from('place_shares').insert({sender_id:owner,recipient_id:recipientId,title,payload:finalPayload}));
          if(!guard())return;
          shareSource=null;panel.querySelector('[data-share-title]').value='';
          setStatus('Shared privately.');
        }catch(e){if(guard())fail(e);}finally{
          if(epoch===sessionEpoch&&user?.id===owner){sendingShare=false;updateShareSource();}
        }
      });
      panel.querySelector('[data-refresh]').addEventListener('click',()=>Promise.all([refreshInbox(),refreshRemote()]).catch(fail));
      panel.querySelector('[data-logout]').addEventListener('click',async()=>{
        if(!user)return;
        if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before signing out.');return;}
        if(busy||importingShares.size||sendingShare){setStatus('Wait for the current save, share or import to finish.');return;}
        await flush();
        if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before signing out.');return;}
        if(pending){setStatus('Unsynced edits remain. Export JSON before signing out.');return;}
        try{
          const owner=user.id;unwrap(await client.auth.signOut());
          hooks.clearReloadDraft?.(owner);epoch++;clearTimeout(timer);user=null;deferredRemoteRevision=null;inboxSignature=null;inboxLoading=null;requestsSignature=null;importingShares.clear();photoRefs.clear();
          hooks.mode(false);hooks.replace(legacy||empty());legacy=null;
          login.hidden=false;panel.querySelector('[data-account-heading]').textContent='Sign in';account.hidden=true;inbox.replaceChildren();canReviewAccounts=false;panel.querySelector('[data-account-tab="admin"]').hidden=true;showAccountSection('identity');shareSource=null;sendingShare=false;recipient.replaceChildren();panel.querySelector('[data-share-title]').value='';updateShareSource();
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
            if(user)Promise.all([refreshRemote(),refreshInbox(),refreshRequests()]).catch(fail);
            else if(pendingSession)connect(pendingSession).catch(fail);
          }
          setInterval(refreshVisibleAccount,15000);
          document.addEventListener('visibilitychange',refreshVisibleAccount);
          window.addEventListener('online',()=>{if(user){flush();refreshRemote().catch(fail);}});
        }catch(e){fail(e);hooks.authReady?.();}
      }
      init();
      return controller;
    }
  };
})();
