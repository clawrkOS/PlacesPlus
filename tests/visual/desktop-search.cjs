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
const type=f=>f.endsWith('.css')?'text/css':(f.endsWith('.js')||f.endsWith('.mjs'))?'application/javascript':f.endsWith('.woff2')?'font/woff2':f.endsWith('.png')?'image/png':'text/html';
const emptyTile=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
(async()=>{
const chromium=process.env.QA_SERVERLESS_CHROME==='1'?(await import(require('url').pathToFileURL(require.resolve('@sparticuz/chromium')).href)).default:null;
const native=process.env.QA_NATIVE==='1',nativeDir=process.env.QA_MAPLIBRE_DIR||path.join(n,'maplibre-gl','dist');
const args=chromium?chromium.args:[];const launchArgs=native?[...args.filter(a=>!a.includes('disable-gpu')&&!a.includes('disable-webgl')&&!a.startsWith('--use-gl')&&!a.startsWith('--use-angle')),'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']:args;
const b=await pw.launch(chromium?{executablePath:await chromium.executablePath(),args:launchArgs,headless:true}:{headless:true,args:launchArgs});
const c=await b.newContext({serviceWorkers:'block',viewport:{width:Number(process.env.PHONE_W||390),height:Number(process.env.PHONE_H||844)},deviceScaleFactor:1,isMobile:Number(process.env.PHONE_W||390)<768,hasTouch:Number(process.env.PHONE_W||390)<768});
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
 const shared={countries:{France:{...data.countries.France,spots:[...data.countries.France.spots,{id:'qa-shared-new',name:'Fixture new garden',category:'nature',lat:48.7,lng:2.1,photos:[],tags:[]}]}},customCategories:[]};
 function query(table){let filters={};const q={insert:async record=>{window.__qaShareInserts=(window.__qaShareInserts||[]).concat([record]);return{data:null,error:null}},select:()=>q,eq:(k,v)=>(filters[k]=v,q),neq:(k,v)=>(filters.not=v,q),order:()=>q,maybeSingle:async()=>({data:table==='profiles'?(loginWall&&!window.__qaApproved?null:(accountSwitch?profiles.find(person=>person.id===filters.id):me)):table==='travel_data'?{data:window.__qaRemoteData||(accountSwitch&&filters.owner_id===friend.id?{countries:{France:data.countries.France},customCategories:[]}:data),revision:window.__qaRemoteRevision||1}:null,error:null}),then(resolve){let rows=table==='profiles'?profiles.filter(p=>p.id!==filters.not):table==='place_shares'?[{id:'qa-share',title:'Weekend museums',sender_id:friend.id,recipient_id:me.id,payload:shared,created_at:'2026-12-30T12:00:00Z'}]:table==='account_requests'?(window.__qaReviewResult?[]:[{user_id:'qa-pending',username:'qa_pending',display_name:'QA pending'}]):[];return Promise.resolve({data:rows,error:null}).then(resolve);}};return q;}
 export const createClient=()=>({auth:{getSession:async()=>{if(restoreSlow)await new Promise(r=>setTimeout(r,1200));return{data:{session:loginWall?null:{user:me}},error:null}},signInWithPassword:async({email}={})=>({data:{user:accountSwitch&&email?.startsWith('qa_friend@')?friend:me},error:null}),signOut:async()=>({data:{},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:query,storage:{from:()=>({upload:async(path)=>({data:{path},error:null}),createSignedUrl:async(path)=>({data:{signedUrl:'https://qa-storage.invalid/'+path},error:null})})},rpc:async(name,args)=>(window.__qaRpcCalls=(window.__qaRpcCalls||[]).concat([{name,args}]),accountSwitch&&name==='save_travel_data'&&(window.__qaPlanningCloudWrites=(window.__qaPlanningCloudWrites||0)+1),name==='save_travel_data'&&${process.env.QA_RELOAD_DRAFT==='1'}?(sessionStorage.setItem('qa-draft-save-count',String(Number(sessionStorage.getItem('qa-draft-save-count')||0)+1)),{data:2,error:null}):name==='save_travel_data'?{data:2,error:null}:name==='review_places_access'?(await new Promise(r=>setTimeout(r,600)),window.__qaReviewResult=args,{data:true,error:null}):name==='save_travel_data'&&window.__qaConflict?{data:null,error:{message:'SYNC_CONFLICT'}}:{data:name==='request_places_access'?'pending':name==='is_places_admin',error:null})});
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

const panel=p.locator('#mapToolsPanel'), hub=p.locator('#mapToolsHub'), library=p.locator('#bucketListContainer');
const waitApproved=()=>p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking')&&window.__qaMap);
const signIn=async username=>{await p.evaluate(()=>window.__qaApproved=true);const form=p.locator('[data-login]');await form.locator('[name=username]').fill(username);await form.locator('[name=password]').fill('fixture-password');await form.locator('[type=submit]').click();await waitApproved();};
await signIn('qa_owner');const state=()=>p.evaluate(()=>({library:localStorage.getItem('places_plus_travel_data_v4'),writes:(window.__qaRpcCalls||[]).filter(r=>r.name==='save_travel_data').length,trips:window.PlacesPlanning.read('trips','qa-me').value,shares:window.__qaShareInserts||[]}));const initial=await state();const noWrite=async()=>{if(JSON.stringify(await state())!==JSON.stringify(initial))throw Error('Temporary interaction wrote saved data');};

const drawer=p.locator('#countryInspectorDrawer'), trigger=p.locator('#topCountrySearchTriggerBtn'), search=p.locator('#topCountrySearchInput');
const phone=p.viewportSize().width<768;
async function startSearch(){
 await trigger.click();
 await p.locator('#topCountrySearchWrapper.expanded').waitFor({state:'visible'});
}
async function query(value){await search.fill(value);await p.locator('#topCountrySearchResults').waitFor({state:'visible'});}
async function escapeSearch(){
 await search.press('Escape');await p.waitForFunction(()=>!document.querySelector('#topCountrySearchWrapper').classList.contains('expanded'));
}
const drawerOpen=()=>drawer.evaluate(el=>!el.classList.contains('is-minimized'));
const currentTitle=()=>p.locator('#inspectorCountryName').textContent();
const routeName=p.locator('[data-mtp-trip-name]');
if(!phone){
 await click('#mapToolsTrigger');await click('[data-tools-hub-action=routes]');
 const pick=async id=>{await panel.locator('.mtp-place-picker summary').click();await panel.locator('[data-mtp-action=selectPlace][data-id='+id+']').click();};
 await pick('qa-tokyo');await pick('qa-coffee');await routeName.fill('Unsaved route');
 for(const width of [1864,1280,800,670]){
  await p.setViewportSize({width,height:820});await p.waitForTimeout(250);
  await startSearch();
  if(await panel.getAttribute('hidden')!==null||await routeName.inputValue()!=='Unsaved route')throw Error('Opening search lost route '+width);
  await query('Japan');
  if(await panel.getAttribute('hidden')!==null||await panel.locator('.mtp-point').count()!==2)throw Error('Typing reset route '+width);if(width>=1150){if(!await panel.isVisible())throw Error('Wide desktop rail hidden '+width);const gap=await p.evaluate(()=>document.querySelector('#topCountrySearchWrapper').getBoundingClientRect().left-document.querySelector('#mapToolsPanel').getBoundingClientRect().right);if(gap<0)throw Error('Wide search overlaps route '+width+' gap '+gap);}
  if(width===1864){await p.locator('#topCountrySearchResults button').first().focus();await p.keyboard.press('Escape');await p.waitForFunction(()=>!document.querySelector('#topCountrySearchWrapper').classList.contains('expanded'));}else await escapeSearch();if(!await panel.isVisible()||await routeName.inputValue()!=='Unsaved route'||await panel.locator('.mtp-point').count()!==2)throw Error('Escape lost route '+width);if(await p.evaluate(()=>document.activeElement.id)!=='topCountrySearchTriggerBtn')throw Error('Focus stolen after Escape '+width);
  await noWrite();
 }
 await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
 await p.setViewportSize({width:1864,height:820});await p.waitForTimeout(250);
 await click('#mapToolsTrigger');await click('[data-tools-hub-action=trips]');
 await startSearch();await query('Japan');if(await hub.getAttribute('hidden')!==null)throw Error('Trip hub lost');
 await escapeSearch();await p.locator('#toolsTripsMount').waitFor({state:'visible'});
 await p.keyboard.press('Escape');await hub.waitFor({state:'hidden'});
 await startSearch();await query('Japan');await click('[data-search-item=country][data-country-name=Japan]');
 await drawer.waitFor({state:'visible'});if(!await drawerOpen())throw Error('Japan not open');
 for(const width of [1864,1280,800,670]){
  await p.setViewportSize({width,height:820});await p.waitForTimeout(250);
  await startSearch();if(!await drawerOpen())throw Error('Opening search minimized right inspector '+width);
  await query('France');if(!await drawerOpen()||await currentTitle()!=='Japan')throw Error('Typing changed inspector '+width);
  await escapeSearch();if(!await drawerOpen()||!await drawer.isVisible())throw Error('Escape lost inspector '+width);
 }
 await p.setViewportSize({width:1280,height:820});await click('#closeInspectorBtn');
 // Named inspector can be replaced by explicit Add; open quick editor from existing country.
 await startSearch();await query('Tokyo Tower');await search.press('Enter');await p.locator('[data-search-add]').first().waitFor({state:'visible'});await p.locator('[data-search-add]').first().click();
 await p.locator('#spotNameInput').waitFor({state:'visible'});
 await p.locator('#spotNameInput').fill('Preserve this title');await p.locator('#spotNotesInput').evaluate(el=>{el.closest('details').open=true;el.value='Preserve this note';el.dispatchEvent(new Event('input',{bubbles:true}));});
 const draft=()=>p.evaluate(()=>Object.fromEntries(['spotNameInput','spotNotesInput','spotLatInput','spotLngInput'].map(id=>[id,document.getElementById(id).value])));
 const baseline=await draft();
 await startSearch();await query('France');await click('[data-search-item=country][data-country-name=France]');
 if(JSON.stringify(await draft())!==JSON.stringify(baseline)||!await drawerOpen())throw Error('Blocked search result lost unsaved draft');
 if(await search.isVisible()&&await p.locator('#topCountrySearchWrapper.expanded').count())await escapeSearch();
 if(JSON.stringify(await draft())!==JSON.stringify(baseline)||!await drawerOpen())throw Error('Closing search lost dirty draft');
 await noWrite();
 console.log('PASS desktop 1864/1280/800/670 route preservation, search Escape, Trips hub, right inspector and blocked replacement of dirty place draft.');
}else{
 await click('#mobileInspectorTrigger');await p.locator('#spotNameInput').waitFor({state:'visible'});await p.locator('#spotNameInput').fill('Phone unsaved draft');
 await startSearch();await query('France');
 if(await drawerOpen())throw Error('Phone conflict behavior did not minimize inspector');
 await escapeSearch();await click('#mobileInspectorTrigger');
 if(await p.locator('#spotNameInput').inputValue()!=='Phone unsaved draft')throw Error('Phone draft lost');
 await noWrite();console.log('PASS phone search minimizes inspector, draft still restored.');
}
if(errors.length||unexpectedRequests.some(u=>!u.startsWith('https://commons.wikimedia.org/w/api.php')))throw Error('Page/network errors '+JSON.stringify({errors,unexpectedRequests}));await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
