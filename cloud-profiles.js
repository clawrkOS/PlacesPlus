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
      const canonical = data => {const output=clone(data);for(const spot of photoEntries(output)) if(Array.isArray(spot.photos)) spot.photos=spot.photos.map(src=>photoRefs.has(src)?refPrefix+photoRefs.get(src):src);return output;};
      const fail = error => setStatus((error?.message || String(error)).includes('SYNC_CONFLICT') ?
        'Another device changed your map. Your edits are retained. Export a backup, then reload or merge.' :
        'Cloud: '+(error?.message || String(error)));
      const keepDraft = () => {
        if(!user || !pending) return false;
        try { localStorage.setItem(draftKey(),JSON.stringify({revision,data:canonical(pending)}));return true; }
        catch { setStatus('Local backup is full. Export JSON before closing this tab.');return false; }
      };
      function clearDraft() {try{localStorage.removeItem(draftKey());}catch{}}
      async function uploadPhoto(src, owner) {
        const blob = await (await fetch(src)).blob();
        const extension = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[blob.type];
        if(!extension || blob.size>5242880) throw Error('Photo must be JPEG, PNG or WebP, under 5 MB');
        const path=owner+'/'+crypto.randomUUID()+'.'+extension;
        unwrap(await client.storage.from('place-photos').upload(path,blob,{contentType:blob.type,upsert:false}));
        return path;
      }
      async function stored(data,owner) {
        const output=clone(data);
        for(const spot of photoEntries(output)) {
          if(!Array.isArray(spot.photos)) continue;
          for(let i=0;i<spot.photos.length;i++){
            const src=spot.photos[i];
            if(typeof src!=='string') continue;
            const ref=photoRefs.get(src) || (src.startsWith(refPrefix) ? src.slice(refPrefix.length):null);
            if(ref && ref.startsWith(owner+'/')) {spot.photos[i]=refPrefix+ref; continue;}
            if(ref || src.startsWith('data:image/')){
              const resolved=ref ? await signed(ref) : src;
              const path=await uploadPhoto(resolved,owner);
              photoRefs.set(src,path); spot.photos[i]=refPrefix+path;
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
        for(const {spot,i,path} of refs)if(resolved.has(path))spot.photos[i]=resolved.get(path);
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
          hooks.replace(hydrated);setStatus('Synced from another device');
        }
      }
      async function refreshPeople(){
        const people=unwrap(await client.from('profiles').select('id,display_name,username').neq('id',user.id));
        const previous=recipient.value;recipient.replaceChildren();
        const placeholder=document.createElement("option");placeholder.value="";placeholder.textContent=people.length?"Choose a recipient":"No approved profiles yet";recipient.append(placeholder);
        for(const person of people){const opt=document.createElement('option');opt.value=person.id;opt.textContent=person.display_name+' (@'+(person.username||'member')+')';recipient.append(opt);}
        recipient.disabled=!people.length;
        recipient.value=people.some(person=>person.id===previous)?previous:'';
        panel.querySelector('[data-send]').disabled=!recipient.value;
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
        const signature=JSON.stringify(rows.map(row=>[
          row.id,row.title,row.sender_id,row.created_at,people.find(p=>p.id===row.sender_id)?.display_name,
          Object.entries(row.payload?.countries||{}).map(([name,country])=>[name,country?.status,(Array.isArray(country?.spots)?country.spots:[]).filter(Boolean).map(spot=>[spot.id,spot.name])])
        ]));
        if(signature===inboxSignature)return;
        inboxSignature=signature;
        const previouslyOpen=new Set([...inbox.querySelectorAll('details[open]')].map(el=>el.dataset.shareId));
        const countBadge=panel.querySelector('[data-inbox-count]');if(countBadge)countBadge.textContent=String(rows.length);const tabCount=panel.querySelector('[data-inbox-tab-count]');if(tabCount){tabCount.hidden=!rows.length;tabCount.textContent=String(rows.length);}
        inbox.replaceChildren();
        if(!rows.length){inbox.textContent='No shared places yet.';return;}
        for(const row of rows){
          const card=document.createElement('article');card.className='cloud-share cloud-inbox-card';
          const title=document.createElement('strong');title.textContent=row.title;
          const meta=document.createElement('small');
          const places=Object.values(row.payload?.countries||{}).flatMap(country=>Array.isArray(country?.spots)?country.spots:[]);
          const sender=people.find(p=>p.id===row.sender_id)?.display_name||'Member';
          const date=new Date(row.created_at);meta.textContent=sender+' · '+places.length+' '+(places.length===1?'place':'places')+(Number.isFinite(date.getTime())?' · '+date.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'');
          const label=document.createElement('div');label.className='cloud-inbox-title';label.append(title,meta);
          const preview=document.createElement('details');preview.dataset.shareId=row.id;preview.open=previouslyOpen.has(row.id);
          const summary=document.createElement('summary');summary.textContent='Preview places';preview.append(summary);
          const contents=document.createElement('ul');
          for(const place of places.slice(0,6)){const li=document.createElement('li');li.textContent=place.name||'Place';contents.append(li);}
          if(places.length>6){const li=document.createElement('li');li.textContent='+'+(places.length-6)+' more';contents.append(li);}
          if(!places.length){const li=document.createElement('li');li.textContent='Country travel statuses';contents.append(li);}
          preview.append(contents);
          const add=document.createElement('button');add.type='button';add.textContent='Add to my map';add.dataset.importShare=row.id;add.disabled=importingShares.has(row.id);
          add.addEventListener('click',async()=>{
            if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before importing.');return;}
            if(!user||importingShares.has(row.id))return;
            const owner=user.id,sessionEpoch=epoch;
            importingShares.add(row.id);add.disabled=true;
            try{
              const copied=await stored(row.payload,owner);
              const imported=await hydrate(copied);
              if(epoch!==sessionEpoch||user?.id!==owner)return;
              if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft, then import again.');return;}
              hooks.replace(mergePlaces(hooks.current(),imported));
              controller.changed(hooks.current());
              setStatus('Places added; original shared record preserved.');
            }catch(e){if(epoch===sessionEpoch)fail(e);}finally{
              importingShares.delete(row.id);
              if(epoch===sessionEpoch)for(const button of inbox.querySelectorAll('[data-import-share]'))if(button.dataset.importShare===row.id)button.disabled=false;
            }
          });
          card.append(label,preview,add);inbox.append(card);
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
        user=sessionUser;epoch++;deferredRemoteRevision=null;inboxSignature=null;inboxLoading=null;requestsSignature=null;importingShares.clear();revision=Number(remote?.revision||0);base=remote?.data||empty();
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
        async openShare(payload,title){
          if(!user)return false;
          panel.querySelector('[data-share-title]').value=title.slice(0,200);
          panel.querySelector('[data-share-source]').textContent=title;
          controller.sharePayload=clone(payload);
          updateShareSource();
          hooks.openSettings();
          showAccountSection('sharing');
          panel.scrollIntoView({block:'start',behavior:'smooth'});
          return true;
        },
        sharePayload:null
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
      function updateShareSource(){
        const payload=controller.sharePayload||hooks.current();
        const count=Object.values(payload?.countries||{}).reduce((sum,c)=>sum+(Array.isArray(c?.spots)?c.spots.length:0),0);
        const detail=panel.querySelector('[data-share-count]');if(detail)detail.textContent=count+' '+(count===1?'place':'places')+' · private share';
        const reset=panel.querySelector('[data-share-reset]');if(reset)reset.hidden=!controller.sharePayload;
      }
      panel.querySelector('[data-share-reset]')?.addEventListener('click',()=>{controller.sharePayload=null;panel.querySelector('[data-share-source]').textContent='Entire map';panel.querySelector('[data-share-title]').value='';updateShareSource();});
      recipient.addEventListener('change',()=>{panel.querySelector('[data-send]').disabled=!recipient.value;updateShareSource();});
      panel.querySelector('[data-send]').addEventListener('click',async()=>{
        if(!user||!recipient.value)return;
        const payload=controller.sharePayload||hooks.current();
        const title=panel.querySelector('[data-share-title]').value.trim()||'My places';
        try{
          setStatus('Sharing selected places…');
          const safe=await stored(window.PlacesCategories?window.PlacesCategories.shareCategories(payload):payload,user.id);
          unwrap(await client.from('place_shares').insert({sender_id:user.id,recipient_id:recipient.value,title,payload:safe}));
          controller.sharePayload=null;panel.querySelector('[data-share-source]').textContent='Entire map';updateShareSource();
          setStatus('Shared privately.');
        }catch(e){fail(e);}
      });
      panel.querySelector('[data-refresh]').addEventListener('click',()=>Promise.all([refreshInbox(),refreshRemote()]).catch(fail));
      panel.querySelector('[data-logout]').addEventListener('click',async()=>{
        if(!user)return;
        if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before signing out.');return;}
        if(busy||importingShares.size){setStatus('Wait for the current save or import to finish.');return;}
        await flush();
        if(hooks.hasDraft?.()){setStatus('Save or cancel your current place draft before signing out.');return;}
        if(pending){setStatus('Unsynced edits remain. Export JSON before signing out.');return;}
        try{
          const owner=user.id;unwrap(await client.auth.signOut());
          hooks.clearReloadDraft?.(owner);epoch++;clearTimeout(timer);user=null;deferredRemoteRevision=null;inboxSignature=null;inboxLoading=null;requestsSignature=null;importingShares.clear();photoRefs.clear();
          hooks.mode(false);hooks.replace(legacy||empty());legacy=null;
          login.hidden=false;panel.querySelector('[data-account-heading]').textContent='Sign in';account.hidden=true;inbox.replaceChildren();canReviewAccounts=false;panel.querySelector('[data-account-tab="admin"]').hidden=true;showAccountSection('identity');controller.sharePayload=null;panel.querySelector('[data-share-source]').textContent='Entire map';panel.querySelector('[data-share-title]').value='';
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
