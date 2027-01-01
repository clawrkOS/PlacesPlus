process.env.QA_MAP_TOOLS='1';process.env.QA_ACCOUNT_SWITCH='1';process.env.QA_NATIVE='1';
const fs=require('fs'),path=require('path'),{feature}=require('topojson-client'),{chromium:pw}=require('playwright');
const root=process.env.QA_ROOT||path.resolve(__dirname,'../..'), out=process.env.ARTBOARD_OUT||path.join(root,'qa-artboard');
fs.mkdirSync(out,{recursive:true});
const n=process.env.QA_NODE_MODULES||path.join(root,'node_modules'),atlas=require('world-atlas/countries-110m.json'),world=feature(atlas,atlas.objects.countries);
const fixturePhoto=(color,label)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420"><rect width="600" height="420" fill="${color}"/><path d="M0 360L150 180 260 290 400 110 600 350V420H0Z" fill="#92a89a" opacity=".4"/><text x="300" y="390" fill="white" font-family="sans-serif" font-size="24" text-anchor="middle">${label} · QA</text></svg>`);
const fixture={countries:{Japan:{code:'JPN',status:'want',spots:[{id:'qa-tokyo',name:'Tokyo Tower',category:'sight',starred:true,lat:35.6584,lng:139.7454,notes:'Evening city views',tags:['#architecture','#night'],photos:[fixturePhoto('#354b64','Tokyo'),fixturePhoto('#64504a','Tower')]},{id:'qa-coffee',name:'Kiyosumi Coffee',category:'cafe',starred:false,lat:35.681,lng:139.798,notes:'Quiet coffee stop',tags:['#coffee'],photos:[]}]},France:{code:'FRA',status:'visited',spots:[{id:'qa-paris',name:'Musée d’Orsay',category:'museum',starred:false,visited:true,lat:48.86,lng:2.326,notes:'Art and design',tags:['#architecture'],photos:[fixturePhoto('#765f54','Museum')]}]},Italy:{code:'ITA',status:'want',spots:[{id:'qa-rome',name:'Colosseum',category:'sight',starred:true,lat:41.89,lng:12.49,notes:'Morning visit',tags:['#architecture'],photos:[]}]}},customCategories:[{id:'custom_12345678',label:'Towers',emoji:'🗼',keywords:['tower']}]};
if(process.env.QA_MAP_TOOLS==='1'||process.env.QA_RELOAD_DRAFT==='1'){for(const country of Object.values(fixture.countries))for(const spot of country.spots)spot.photos=spot.photos.map((_,i)=>'https://qa-storage.invalid/draft-fixture-'+spot.id+'-'+i+'.png');}
if(process.env.QA_LIBRARY_SCALE==='1'){
 const categories=['cafe','sight','museum','nature','food','architecture','custom_12345678'];
 const countries=['Japan','France','Italy'];
 for(let i=0;i<43;i++){const id=String(i).padStart(2,'0');fixture.countries[countries[i%3]].spots.push({id:'qa-extra-'+id,name:'Fixture '+id,category:categories[i%categories.length],lat:35+i*.002,lng:139+i*.002,photos:[],tags:[]});}
}
if(process.env.QA_LARGE_LIBRARY==='1'){
 for(let i=0;i<500;i++){const countries=['Japan','France','Italy'];const id=String(i).padStart(3,'0');fixture.countries[countries[i%3]].spots.push({id:'stress-'+id,name:i===203?'A very long location name with a second long unbrokenword'.repeat(4):'Stress place '+id,category:['cafe','sight','museum','nature','food','architecture','custom_12345678'][i%7],lat:35+i*.001,lng:139+i*.001,photos:[],tags:['#qa']});}
}
if(process.env.QA_REAL_SCALE==='1'){
 const names=['Canada','Mexico','Brazil','Argentina','Chile','Peru','Colombia','United Kingdom','Ireland','Spain','Portugal','Germany','Austria','Poland','Ukraine','Romania','Greece','Turkey','Egypt','South Africa','Kenya','Morocco','India','China','South Korea','Australia','New Zealand','Vietnam','Thailand'];
 names.forEach((name,i)=>fixture.countries[name]={status:i%3?'want':'visited',spots:[]});
 for(let i=0;i<45;i++){const country=['Japan','France','Italy'][i%3];fixture.countries[country].spots.push({id:'more-'+i,name:'Fixture '+i,category:i%2?'cafe':'museum',lat:35+i*.01,lng:139+i*.01,photos:[],tags:['#test'],starred:i===4,visited:i===6});}
}
fixture.countries.Italy.spots[0].category='legacy_unknown';
const type=f=>f.endsWith('.css')?'text/css':(f.endsWith('.js')||f.endsWith('.mjs'))?'application/javascript':f.endsWith('.woff2')?'font/woff2':f.endsWith('.png')?'image/png':'text/html';
const emptyTile=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
(async()=>{
const chromium=process.env.QA_SERVERLESS_CHROME==='1'?(await import(require('url').pathToFileURL(require.resolve('@sparticuz/chromium')).href)).default:null;
const native=process.env.QA_NATIVE==='1',nativeDir=process.env.QA_MAPLIBRE_DIR||path.join(n,'maplibre-gl','dist');
const args=chromium?chromium.args:[];const launchArgs=native?[...args.filter(a=>!a.includes('disable-gpu')&&!a.includes('disable-webgl')&&!a.startsWith('--use-gl')&&!a.startsWith('--use-angle')),'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']:args;
const b=await pw.launch(chromium?{executablePath:await chromium.executablePath(),args:launchArgs,headless:true}:{headless:true,args:launchArgs});
const c=await b.newContext({viewport:{width:Number(process.env.PHONE_W||390),height:Number(process.env.PHONE_H||844)},deviceScaleFactor:1,isMobile:Number(process.env.PHONE_W||390)<768,hasTouch:Number(process.env.PHONE_W||390)<768});
await c.addInitScript(data=>{if(location.hostname==='placesplus.test')localStorage.setItem('places_plus_travel_data_v4',JSON.stringify(data));},fixture);
if(process.env.QA_RESTORE_NO_FLASH==='1')await c.addInitScript(()=>{window.__qaLoginFlash=false;window.__qaLoadingSeen=false;window.__qaAllStars=false;window.__qaLastLit=0;window.__qaProgressBackwards=false;const check=()=>{const form=document.querySelector('[data-login]'),splash=document.getElementById('sessionLoadingGate'),account=document.getElementById('accountPopover');if(account&&getComputedStyle(account).visibility==='visible'&&document.body.classList.contains('access-locked'))window.__qaLoginFlash=true;if(splash&&getComputedStyle(splash).display!=='none'&&getComputedStyle(splash).visibility==='visible'){window.__qaLoadingSeen=true;const lit=splash.querySelectorAll('.is-filled').length;if(lit<window.__qaLastLit)window.__qaProgressBackwards=true;window.__qaLastLit=lit;if(lit===12)window.__qaAllStars=true;}requestAnimationFrame(check)};requestAnimationFrame(check)});
const unexpectedRequests=[];
await c.route('**/*',async r=>{
 const u=new URL(r.request().url()), p=u.pathname, h=u.hostname;
 let f;
 if(native&&h==='unpkg.com'&&p.includes('maplibre-gl@'))return r.fulfill({path:path.join(nativeDir,p.split('/').pop()),contentType:type(p),headers:{'access-control-allow-origin':'*'}});
 if(native&&h==='tiles.openfreemap.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#eeeeee'}}]})});
 if(h==='placesplus.test'&&p==='/'&&(process.env.QA_MAP_TOOLS==='1'||process.env.QA_VIEWPORT_FILTER==='1'||process.env.QA_SAVED_MAP_VIEWS==='1'))return r.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(root,'index.html'),'utf8').replace("const countryStatusPane=map.createPane","window.__qaMap=map; const countryStatusPane=map.createPane")});
 if(h==='placesplus.test')f=path.join(root,p==='/'?'index.html':p.slice(1));
 else if(h==='unpkg.com')f=path.join(n,p.replace(/@\d+(?:\.\d+)+/,'').slice(1));
 else if(h==='cdnjs.cloudflare.com'){
   if(p.includes('/font-awesome/')) f=path.join(n,'@fortawesome/fontawesome-free',p.includes('/webfonts/')?'webfonts/'+p.split('/').pop():'css/all.min.css');
   else if(p.includes('/lz-string/'))f=path.join(n,'lz-string/libs/lz-string.min.js');
   else if(p.includes('/html2canvas/'))f=path.join(n,'html2canvas/dist/html2canvas.min.js');
 }else if(h==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:[400,500,600,700].map(w=>`@font-face{font-family:Inter;font-style:normal;font-weight:${w};src:url('https://fonts.gstatic.com/test-inter-${w}.woff2') format('woff2')}`).join('')});
 else if(h==='fonts.gstatic.com')f=path.join(n,'@fontsource/inter/files/inter-latin-'+p.match(/(\d+)\.woff2/)?.[1]+'-normal.woff2');
 else if(h==='raw.githubusercontent.com')return r.fulfill({contentType:'application/json',body:JSON.stringify(world),headers:{'access-control-allow-origin':'*'}});
 else if(h==='nominatim.openstreetmap.org'&&process.env.QA_RELOAD_DRAFT==='1'&&u.searchParams.get('q')==='Slow old place'){await new Promise(resolve=>setTimeout(resolve,800));return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify([{name:'Old stale result',display_name:'Old stale result, Japan',lat:'35.66',lon:'139.75',address:{country:'Japan',country_code:'jp'}}])}).catch(()=>{});}
 else if(h==='nominatim.openstreetmap.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify([{name:'Tokyo Tower',display_name:'Tokyo Tower, Minato, Tokyo, Japan',lat:'35.6584',lon:'139.7454',class:'man_made',type:'tower',addresstype:'man_made',address:{country:'Japan',country_code:'jp',state:'Tokyo'},extratags:{'man_made':'tower'}}])});
 else if(h==='commons.wikimedia.org'&&process.env.QA_PHOTO_FALLBACK==='1'){
   const photo=(title,id)=>({title:'File:'+title+'.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://qa-storage.invalid/'+id+'.png',descriptionurl:'https://commons.wikimedia.org/wiki/File:'+id+'.jpg',extmetadata:{ObjectName:{value:title},LicenseShortName:{value:'CC BY-SA 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0/'},Artist:{value:'Fixture photographer'}}}]});
   return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({query:{pages:{1:photo('Kiyosumi Coffee storefront','coffee'),2:photo('Nearby neighborhood street','street')}}})});
 }
 else if(h==='api.openverse.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"results":[]}'});
 else if(h==='qa-storage.invalid')return r.fulfill({contentType:'image/png',body:emptyTile,headers:{'access-control-allow-origin':'*'}});
 else if(h==='tile.openstreetmap.org'||h.includes('cartocdn.com')||h.includes('arcgisonline.com'))return r.fulfill({contentType:'image/png',body:emptyTile});
 else if(h==='cdn.jsdelivr.net'&&p.includes('supabase-js'))return r.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:`
 const data=${JSON.stringify(fixture)};if(sessionStorage.getItem('qa-draft-remote-change'))data.countries.Japan.spots[0].name='Updated remotely';
 const accountSwitch=${process.env.QA_ACCOUNT_SWITCH==='1'};const loginWall=${process.env.QA_LOGIN_WALL==='1'||process.env.QA_ACCOUNT_SWITCH==='1'};const restoreSlow=${process.env.QA_RESTORE_NO_FLASH==='1'};
 const me={id:sessionStorage.getItem('qa-draft-owner')||'qa-me',username:'qa_owner',display_name:'QA owner',email:'qa@fixture.invalid'}, friend={id:'qa-friend',username:'qa_friend',display_name:'QA friend'};
 const profiles=[me,friend];
 const shared={countries:{France:data.countries.France},customCategories:[]};
 function query(table){let filters={};const q={select:()=>q,eq:(k,v)=>(filters[k]=v,q),neq:(k,v)=>(filters.not=v,q),order:()=>q,maybeSingle:async()=>({data:table==='profiles'?(loginWall&&!window.__qaApproved?null:(accountSwitch?profiles.find(person=>person.id===filters.id):me)):table==='travel_data'?{data:window.__qaRemoteData||(accountSwitch&&filters.owner_id===friend.id?{countries:{France:data.countries.France},customCategories:[]}:data),revision:window.__qaRemoteRevision||1}:null,error:null}),then(resolve){let rows=table==='profiles'?profiles.filter(p=>p.id!==filters.not):table==='place_shares'?[{id:'qa-share',title:'Weekend museums',sender_id:friend.id,recipient_id:me.id,payload:shared,created_at:'2026-12-30T12:00:00Z'}]:table==='account_requests'?(window.__qaReviewResult?[]:[{user_id:'qa-pending',username:'qa_pending',display_name:'QA pending'}]):[];return Promise.resolve({data:rows,error:null}).then(resolve);}};return q;}
 export const createClient=()=>({auth:{getSession:async()=>{if(restoreSlow)await new Promise(r=>setTimeout(r,1200));return{data:{session:loginWall?null:{user:me}},error:null}},signInWithPassword:async({email}={})=>({data:{user:accountSwitch&&email?.startsWith('qa_friend@')?friend:me},error:null}),signOut:async()=>({data:{},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:query,storage:{from:()=>({upload:async(path)=>({data:{path},error:null}),createSignedUrl:async(path)=>({data:{signedUrl:'https://qa-storage.invalid/'+path},error:null})})},rpc:async(name,args)=>(window.__qaRpcCalls=(window.__qaRpcCalls||[]).concat([{name,args}]),accountSwitch&&name==='save_travel_data'&&(window.__qaPlanningCloudWrites=(window.__qaPlanningCloudWrites||0)+1),name==='save_travel_data'&&${process.env.QA_RELOAD_DRAFT==='1'}?(sessionStorage.setItem('qa-draft-save-count',String(Number(sessionStorage.getItem('qa-draft-save-count')||0)+1)),{data:2,error:null}):name==='review_places_access'?(await new Promise(r=>setTimeout(r,600)),window.__qaReviewResult=args,{data:true,error:null}):name==='save_travel_data'&&window.__qaConflict?{data:null,error:{message:'SYNC_CONFLICT'}}:{data:name==='request_places_access'?'pending':name==='is_places_admin',error:null})});
 `});
 if(f&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f,contentType:type(f),headers:{'access-control-allow-origin':'*'}});
 if(process.env.QA_MAP_TOOLS==='1')unexpectedRequests.push(r.request().url());
 return r.abort();
});
const p=await c.newPage(),errors=[],shots=[],accessibility=[];p.on('pageerror',e=>errors.push(e.message));
async function snap(label){await p.waitForTimeout(400);
if(process.env.AXE_AUDIT==='1'){
 if(!(await p.evaluate(()=>!!window.axe)))await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
 const report=await p.evaluate(async()=>await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
 accessibility.push({label,violations:report.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))});
 fs.writeFileSync(path.join(out,'signed-accessibility.json'),JSON.stringify(accessibility,null,2));
 if(report.violations.length)throw Error('Accessibility violations at '+label);
}
const file=label.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.png';await p.screenshot({path:path.join(out,file)});shots.push({label,file});}
await p.goto(process.env.QA_MAP_TOOLS==='1'?'https://placesplus.test/':native?'http://placesplus.test/':'http://placesplus.test/?mapEngine=leaflet',{waitUntil:'domcontentloaded'});await p.waitForSelector('.leaflet-container',{state:'attached'});if(native)await p.waitForSelector('[data-map-engine=maplibre]',{state:'attached',timeout:8000});await p.locator('[data-account]').waitFor({state:'attached'});await p.waitForTimeout(1000);
const click=sel=>p.locator(sel).click({timeout:4000});
const inspectorTrigger=Number(process.env.PHONE_W||390)<768?'#mobileInspectorTrigger':'#topRightCountryToggleBtn';
if(process.env.QA_MAP_TOOLS==='1'){
 const panel=p.locator('#mapToolsPanel'), trigger=p.locator('#mapToolsTrigger'), mobile=p.viewportSize().width<768;
 const waitApproved=()=>p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking')&&window.__qaMap);
 const signIn=async username=>{const login=p.locator('[data-login]');await login.locator('[name=username]').fill(username);await login.locator('[name=password]').fill('fixture-password');await login.locator('[type=submit]').click();await waitApproved();};
 await p.evaluate(()=>window.__qaApproved=true);await signIn('qa_owner');
 const before=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
 const expected=process.env.QA_LARGE_LIBRARY==='1'?504:process.env.QA_REAL_SCALE==='1'?49:4;
 await click('#toggleSidebarBtn');
 const tab=name=>p.locator('[data-saved-view="'+name+'"]');
 if(await tab('places').getAttribute('aria-pressed')!=='true')await tab('places').click();
 const rows=p.locator('[data-sidebar-spot]');await rows.first().waitFor();if(await rows.count()!==expected)throw Error('Expected '+expected+' default places, got '+await rows.count());
 if(await p.locator('[data-saved-view]').count()!==3)throw Error('Unexpected task list');
 if(await p.locator('#exploreSavedFooter').isVisible())throw Error('Default map footer redundant');
 await p.locator('#sidebarSearchInput').fill('Tokyo');if(!(await p.locator('#exploreSavedFooter').isVisible())||!((await p.locator('#showFilteredMapBtn').textContent()).includes('Show 1 matching pin')))throw Error('Contextual map footer missing');await p.locator('#sidebarSearchInput').fill('');if(await p.locator('#exploreSavedFooter').isVisible())throw Error('Footer did not hide after clearing search');
 await snap('places-default');
 await click('#savedLayoutBtn');await click('#savedLayoutBtn');await snap('places-grid-3');
 const h=await rows.first().evaluate(e=>e.getBoundingClientRect().height);if(h<90)throw Error('Collapsed grid '+h);
 await click('#savedLayoutBtn');await click('#togglePlacesFilterPopoverBtn');
 // Choose native select value in fixture with synthetic change, then verify custom visible controls sync.
 const choose=async(id,value)=>p.locator(id).evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},value);
 const options=await p.locator('#filterCategorySelect').evaluate(el=>[...el.options].map(o=>o.value));if(!options.includes('other')||(options.includes('custom_12345678')&&!Object.values(fixture.countries).some(c=>c.spots.some(s=>s.category==='custom_12345678'))))throw Error('Unused categories not pruned or Other missing '+options.join(','));await choose('#filterCategorySelect','other');if(await rows.count()!==1||await p.locator('[data-sidebar-spot=qa-rome]').count()!==1)throw Error('Unknown category disappeared');await choose('#filterCategorySelect','cafe');await choose('#filterPlaceStatusSelect','starred');
 if(await rows.count()!==0)throw Error('Intersection filter incorrect');
 if(await p.locator('[data-country-filter]:visible').count())throw Error('Country filters leaked into Places');
 await click('#resetPlacesFiltersBtn');await choose('#savedSortSelect','nearby');if(await p.locator('#savedSortSelect').evaluate(el=>el.value)!=='nearby')throw Error('Sort change failed');await click('#closePlacesFiltersBtn');
 await tab('countries').click();await snap('countries');
 const expectedCountries=process.env.QA_REAL_SCALE==='1'?32:3;
 if(await p.locator('[data-sidebar-open-country]').count()!==expectedCountries)throw Error('Country count wrong');
 if(process.env.QA_REAL_SCALE==='1'&&!(await p.locator('.country-library-empty').count()))throw Error('Missing status-only rows');
 if(await p.locator('.country-library-group').count()<2)throw Error('Missing meaningful country groups');
 await click('#togglePlacesFilterPopoverBtn');if(await p.locator('[data-place-filter]:visible').count())throw Error('Place filters leaked into Countries');await click('#closePlacesFiltersBtn');
 await p.locator('[data-sidebar-toggle-country="Japan"]').click();if(!(await rows.count()))throw Error('Country expansion failed');await snap('country-open');
 await tab('collections').click();await snap('collections-empty');
 if(await p.locator('[data-saved-collection^="tag:"]').count()||await p.locator('#togglePlacesFilterPopoverBtn').isVisible())throw Error('Smart collections / duplicate filters still exposed');
 await p.evaluate(()=>window.PlacesSavedLibrarySelection.openCollectionDraft([{country:'Japan',spotId:'qa-tokyo'},{country:'France',spotId:'qa-paris'}]));await p.locator('[data-planning-name]').waitFor();
 await p.locator('[data-planning-name]').fill('Weekend');await p.locator('[data-planning-manager="new"] button[type=submit]').click();await p.locator('[data-saved-collection^="manual:"]').waitFor();await snap('collection-created');
 if(await p.locator('[data-saved-collection^="manual:"]').count()!==1)throw Error('Manual folder missing');
 await p.locator('#sidebarSearchInput').fill('Weekend');if(await p.locator('[data-saved-collection^="manual:"]').count()!==1)throw Error('Folder name search failed');
 await tab('places').click();await p.locator('#sidebarSearchInput').fill('#architecture');if(await rows.count()!==3)throw Error('Tag search lost');await p.locator('#sidebarSearchInput').fill('');
 const profile=async key=>{if(!await p.locator('#brandLogoCapsule').isVisible())await click('#closeSidebarMobileBtn');await click('#brandLogoCapsule');await click('[data-profile-library="'+key+'"]');};
 const flat=Object.values(fixture.countries).flatMap(c=>c.spots||[]);
 await profile('favorites');if(await tab('places').getAttribute('aria-pressed')!=='true'||await rows.count()!==flat.filter(s=>s.starred).length)throw Error('Profile Favorites shortcut wrong');
 await profile('visited-places');if(await tab('places').getAttribute('aria-pressed')!=='true'||await rows.count()!==flat.filter(s=>s.visited).length)throw Error('Profile Visited places shortcut wrong');
 for(const [key,status] of [['want','want'],['visited-countries','visited']]){await profile(key);if(await tab('countries').getAttribute('aria-pressed')!=='true'||await p.locator('[data-sidebar-open-country]').count()!==Object.values(fixture.countries).filter(c=>c.status===status).length)throw Error('Profile country shortcut wrong '+key);}
 await profile('collections');if(await tab('collections').getAttribute('aria-pressed')!=='true'||await p.locator('[data-saved-collection^="manual:"]').count()!==1)throw Error('Profile collections shortcut wrong');
 await profile('all');if(await rows.count()!==expected)throw Error('Profile all shortcut leaked filter');
 await p.evaluate(()=>window.PlacesSavedLibrarySelection.beginSelection([{country:'Japan',spotId:'qa-tokyo'}]));if(await tab('places').getAttribute('aria-pressed')!=='true'||await p.locator('[data-library-count]').textContent()!=='1 selected')throw Error('Seed selection failed');
 await click('[data-library-share]');await p.locator('[data-share-count]').waitFor({state:'visible'});if(!(await p.locator('[data-share-count]').textContent()).includes('1 place'))throw Error('Share scope wrong');
 if(await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==before)throw Error('Browsing altered saved place data');
 if(errors.length||unexpectedRequests.length)throw Error('Unexpected errors '+JSON.stringify({errors,unexpectedRequests}));console.log('PASS organization '+expected+' places, '+expectedCountries+' countries, task-specific filters, manual folder search and scoped share; no travel writes');await b.close();return;
}
})().catch(e=>{console.error(e);process.exit(1)});
