const fs=require('fs'),path=require('path'),{feature}=require('topojson-client'),{chromium:pw}=require('playwright');
const root=process.env.QA_ROOT||path.resolve(__dirname,'../..'), out=process.env.ARTBOARD_OUT||path.join(root,'qa-artboard');
fs.mkdirSync(out,{recursive:true});
const n=process.env.QA_NODE_MODULES||path.join(root,'node_modules'),atlas=require('world-atlas/countries-110m.json'),world=feature(atlas,atlas.objects.countries);
const fixturePhoto=(color,label)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420"><rect width="600" height="420" fill="${color}"/><path d="M0 360L150 180 260 290 400 110 600 350V420H0Z" fill="#92a89a" opacity=".4"/><text x="300" y="390" fill="white" font-family="sans-serif" font-size="24" text-anchor="middle">${label} · QA</text></svg>`);
const fixture={countries:{Japan:{code:'JPN',status:'want',spots:[{id:'qa-tokyo',name:'Tokyo Tower',category:'sight',starred:true,lat:35.6584,lng:139.7454,notes:'Evening city views',tags:['#architecture','#night'],photos:[fixturePhoto('#354b64','Tokyo'),fixturePhoto('#64504a','Tower')]},{id:'qa-coffee',name:'Kiyosumi Coffee',category:'cafe',starred:false,lat:35.681,lng:139.798,notes:'Quiet coffee stop',tags:['#coffee'],photos:[]}]},France:{code:'FRA',status:'visited',spots:[{id:'qa-paris',name:'Musée d’Orsay',category:'museum',starred:false,visited:true,lat:48.86,lng:2.326,notes:'Art and design',tags:['#architecture'],photos:[fixturePhoto('#765f54','Museum')]}]},Italy:{code:'ITA',status:'want',spots:[{id:'qa-rome',name:'Colosseum',category:'sight',starred:true,lat:41.89,lng:12.49,notes:'Morning visit',tags:['#architecture'],photos:[]}]}},customCategories:[{id:'custom_12345678',label:'Towers',emoji:'🗼',keywords:['tower']}]};
for(const country of Object.values(fixture.countries))for(const spot of country.spots)spot.photos=spot.photos.map((_,i)=>'https://qa-storage.invalid/public-'+spot.id+'-'+i+'.png');
if(process.env.QA_RELOAD_DRAFT==='1'){for(const country of Object.values(fixture.countries))for(const spot of country.spots)spot.photos=spot.photos.map((_,i)=>'https://qa-storage.invalid/draft-fixture-'+spot.id+'-'+i+'.png');}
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
const native=process.env.QA_NATIVE==='1',nativeDir=process.env.QA_MAPLIBRE_DIR||'/tmp/places-maplibre-gl';
const args=chromium?chromium.args:[];const launchArgs=native?[...args.filter(a=>!a.includes('disable-gpu')&&!a.includes('disable-webgl')&&!a.startsWith('--use-gl')&&!a.startsWith('--use-angle')),'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']:args;
const b=await pw.launch(chromium?{executablePath:await chromium.executablePath(),args:launchArgs,headless:true}:{headless:true,args:launchArgs});
const c=await b.newContext({viewport:{width:Number(process.env.PHONE_W||390),height:Number(process.env.PHONE_H||844)},deviceScaleFactor:1,isMobile:Number(process.env.PHONE_W||390)<768,hasTouch:Number(process.env.PHONE_W||390)<768});
await c.addInitScript(enabled=>{window.PLACES_PRIVATE_CIRCLE_ENABLED=enabled;},process.env.QA_CIRCLE_OFF!=='1');
await c.addInitScript(data=>{if(location.hostname==='placesplus.test')localStorage.setItem('places_plus_travel_data_v4',JSON.stringify(data));},fixture);
if(process.env.QA_RESTORE_NO_FLASH==='1')await c.addInitScript(()=>{window.__qaLoginFlash=false;window.__qaLoadingSeen=false;window.__qaAllStars=false;window.__qaLastLit=0;window.__qaProgressBackwards=false;const check=()=>{const form=document.querySelector('[data-login]'),splash=document.getElementById('sessionLoadingGate'),account=document.getElementById('accountPopover');if(account&&getComputedStyle(account).visibility==='visible'&&document.body.classList.contains('access-locked'))window.__qaLoginFlash=true;if(splash&&getComputedStyle(splash).display!=='none'&&getComputedStyle(splash).visibility==='visible'){window.__qaLoadingSeen=true;const lit=splash.querySelectorAll('.is-filled').length;if(lit<window.__qaLastLit)window.__qaProgressBackwards=true;window.__qaLastLit=lit;if(lit===12)window.__qaAllStars=true;}requestAnimationFrame(check)};requestAnimationFrame(check)});
await c.route('**/*',async r=>{
 const u=new URL(r.request().url()), p=u.pathname, h=u.hostname;
 let f;
 if(native&&h==='unpkg.com'&&p.includes('maplibre-gl@'))return r.fulfill({path:path.join(nativeDir,p.split('/').pop()),contentType:type(p),headers:{'access-control-allow-origin':'*'}});
 if(native&&h==='tiles.openfreemap.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#eeeeee'}}]})});
 if(h==='placesplus.test'&&p==='/'&&(process.env.QA_VIEWPORT_FILTER==='1'||process.env.QA_SAVED_MAP_VIEWS==='1'))return r.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(root,'index.html'),'utf8').replace("const countryStatusPane=map.createPane","window.__qaMap=map; const countryStatusPane=map.createPane")});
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
 const profiles=[me,friend,{id:'qa-stranger',username:'stranger',display_name:'Unrelated account'}];
 const circleRows=[{id:'qa-route-share',sender_id:friend.id,recipient_id:me.id,kind:'trip',title:'Shared journey',snapshot_version:1,created_at:'2026-12-31T12:00:00Z',snapshot:{points:[{key:'p1',country:'Japan',name:'Tokyo Tower',category:'Sights',lat:35.6584,lng:139.7454},{key:'p2',country:'France',name:'New town',category:'Sights',lat:48.9,lng:2.4}],route:{stops:['p1','p2'],legs:[{from:'p1',to:'p2',mode:'flight',waypoints:[]}]}}}];
 const shared={countries:{Japan:{code:'JPN',status:'want',spots:[
 {id:'same',name:'Tokyo Tower',category:'sight',lat:35.6584,lng:139.7454,notes:'incoming exact'},
 {id:'similar',name:'Tokyo Towers',category:'sight',lat:35.6585,lng:139.7455,notes:'incoming near'},
 {id:'new',name:'New museum',category:'museum',lat:36.1,lng:139.5,notes:'incoming new'}
 ]}},customCategories:[],planning:{private:'must never import'}};
 function query(table){let filters={};const q={insert:async payload=>{window.__qaLegacyInsert=true;return{data:null,error:{message:'Legacy send denied'}}},select:()=>q,eq:(k,v)=>(filters[k]=v,q),neq:(k,v)=>(filters.not=v,q),order:()=>q,maybeSingle:async()=>({data:table==='profiles'?(loginWall&&!window.__qaApproved?null:(accountSwitch?profiles.find(person=>person.id===filters.id):me)):table==='travel_data'?{data:window.__qaRemoteData||(accountSwitch&&filters.owner_id===friend.id?{countries:{France:data.countries.France},customCategories:[]}:data),revision:window.__qaRemoteRevision||1}:null,error:null}),then(resolve){if(table==='profiles')window.__qaDirectoryRead=true;let rows=table==='profiles'?profiles.filter(p=>p.id!==filters.not):table==='place_shares'?[{id:'qa-share',title:'Weekend museums',sender_id:friend.id,recipient_id:me.id,payload:shared,created_at:'2026-12-30T12:00:00Z'}]:table==='account_requests'?(window.__qaReviewResult?[]:[{user_id:'qa-pending',username:'qa_pending',display_name:'QA pending'}]):[];return Promise.resolve({data:rows,error:null}).then(resolve);}};return q;}
 export const createClient=()=>({auth:{getSession:async()=>{if(restoreSlow)await new Promise(r=>setTimeout(r,1200));return{data:{session:loginWall?null:{user:me}},error:null}},signInWithPassword:async({email}={})=>({data:{user:accountSwitch&&email?.startsWith('qa_friend@')?friend:me},error:null}),signOut:async()=>({data:{},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:query,storage:{from:()=>({upload:async(path)=>({data:{path},error:null}),createSignedUrl:async(path)=>({data:{signedUrl:'https://qa-storage.invalid/'+path},error:null})})},rpc:async(name,args)=>{
 if(name==='circle_people'&&${process.env.QA_CIRCLE_UNAVAILABLE==='1'})return {data:null,error:{message:'CIRCLE_UNAVAILABLE'}};
 if(name==='circle_people'&&window.__qaFriendRemoved)return {data:[],error:null};
 if(name==='circle_people')return {data:[{relation_id:'pending',user_id:null,username:'pending',display_name:null,state:'pending',direction:'outgoing'},{relation_id:'friend',user_id:friend.id,username:friend.username,display_name:friend.display_name,state:'accepted',direction:'incoming'}],error:null};
 if(name==='circle_share_list'){
 if(${process.env.QA_CIRCLE_PAGINATION==='1'}&&!args.p_before_id)return {data:Array.from({length:10},(_,i)=>({id:'recent-'+i,sender_id:friend.id,recipient_id:me.id,kind:'points',title:'Recent share '+i,snapshot_version:1,created_at:'2027-01-01T12:00:00Z',snapshot:{points:[{key:'p1',country:'Japan',name:'Tokyo Tower',category:'Sights',lat:35.6584,lng:139.7454}]}})),error:null};
 return {data:circleRows,error:null};
 }
 if(name==='circle_send'){(window.__qaCircleSends||=[]).push(args);return {data:'qa-sent-'+window.__qaCircleSends.length,error:null};}
 if(name==='save_travel_data'){window.__qaSaved=args.p_data;window.__qaRemoteData=args.p_data;window.__qaRemoteRevision=(window.__qaRemoteRevision||1)+1;return {data:window.__qaRemoteRevision,error:null};}
 return{data:name==='is_places_admin',error:null};
 }});
 `});
 if(f&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f,contentType:type(f),headers:{'access-control-allow-origin':'*'}});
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
await p.goto(native?'https://placesplus.test/':'https://placesplus.test/?mapEngine=leaflet',{waitUntil:'domcontentloaded'});await p.waitForSelector('.leaflet-container',{state:'attached'});if(native)await p.waitForSelector('[data-map-engine=maplibre]',{state:'attached',timeout:8000});await p.locator('[data-account]').waitFor({state:'attached'});await p.waitForTimeout(1000);
const click=sel=>p.locator(sel).click({timeout:4000});
const inspectorTrigger=Number(process.env.PHONE_W||390)<768?'#mobileInspectorTrigger':'#topRightCountryToggleBtn';


await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
await click('#brandLogoCapsule');await click('#profileSharingBtn');
await p.locator('[data-share-all]').waitFor({state:'visible'});
if(process.env.QA_CIRCLE_OFF==='1'||process.env.QA_CIRCLE_UNAVAILABLE==='1'){
 await p.waitForFunction(()=>/Private Circle|unavailable/.test(document.querySelector('[data-circle-share-status]').textContent));
 if(!await p.locator('[data-send]').isDisabled()||await p.locator('[data-recipient] option').count()!==1||!await p.locator('[data-share-id=qa-share]').isVisible())throw Error('Unavailable backend fallback is unsafe');
 if(await p.evaluate(()=>window.__qaDirectoryRead||window.__qaLegacyInsert||window.__qaCircleSends?.length))throw Error('Unavailable backend used an unsafe fallback');
 console.log('PASS: missing/off backend disables sends without directory or fallback insert; legacy inbox remains readable');await b.close();return;
}
await p.waitForFunction(()=>document.querySelector('[data-recipient]').options.length===2);
if(process.env.QA_CIRCLE_PAGINATION==='1'){
 await p.locator('[data-circle-older]').waitFor({state:'visible'});if(await p.locator('[data-share-id=qa-route-share]').count())throw Error('Older route appears before pagination');
 await click('[data-circle-older]');await p.locator('[data-share-id=qa-route-share]').waitFor({state:'visible'});
 await click('[data-circle-latest]');await p.locator('[data-share-id=recent-0]').waitFor({state:'visible'});
 if(await p.locator('[data-share-id=qa-route-share]').count())throw Error('Latest page did not reset');
 console.log('PASS: explicit older/latest circle inbox pages, no global listing');await b.close();return;
}
const recipients=await p.locator('[data-recipient] option').allTextContents();if(!recipients.some(s=>s.includes('QA friend'))||recipients.some(s=>/pending|stranger/.test(s)))throw Error('Recipient list contains nonfriend');
await click('[data-share-all]');if(await p.locator('[data-send]').isEnabled())throw Error('Send enabled without friend');
await click('[data-share-reset]');await click('[data-share-select]');await p.locator('#savedSelectionBar').waitFor({state:'visible'});
await click('[data-sidebar-spot=qa-coffee]');await click('[data-library-share]');await p.locator('[data-share-count]').waitFor({state:'visible'});
if(!/^1 place/.test(await p.locator('[data-share-count]').textContent()))throw Error('Point share count wrong');
const selectFriend=async()=>{await p.waitForFunction(()=>document.querySelector('[data-recipient]').options.length===2);if(!await p.locator('[data-recipient]').evaluate(el=>el.value)){await click('[data-choice-for=recipient]');await click('#placesChoiceMenu [data-choice-value="qa-friend"]');}};
await selectFriend();await click('[data-send]');await p.waitForFunction(()=>window.__qaCircleSends?.length===1);
const point=await p.evaluate(()=>window.__qaCircleSends[0]);if(point.p_recipient!=='qa-friend'||point.p_kind!=='points'||Object.keys(point.p_snapshot).join(',')!=='points'||point.p_snapshot.points.length!==1||point.p_snapshot.points[0].name!=='Kiyosumi Coffee'||Object.keys(point.p_snapshot.points[0]).sort().join(',')!=='category,country,key,lat,lng,name'||!point.p_request_id)throw Error('Point RPC scope leaked '+JSON.stringify(point));
await click('#closeAccountPopoverBtn');await click('#mapToolsTrigger');await click('[data-tools-hub-action=routes]');await p.locator('#mapToolsPanel').waitFor({state:'visible'});
const panel=p.locator('#mapToolsPanel'),act=(name,extra='')=>panel.locator(`[data-mtp-action=${name}]${extra}`);
const pick=async id=>{await panel.locator('.mtp-place-picker summary').click();await act('selectPlace',`[data-id=${id}]`).click();};
await pick('qa-tokyo');await pick('qa-paris');
await panel.locator('[data-leg-picker="0"] summary').click();await act('legMode','[data-leg="0"][data-mode=flight]').click();
await panel.locator('[data-mtp-trip-name]').fill('QA route');
await act('shareTrail').click();await p.locator('[data-share-count]').waitFor({state:'visible'});await click('[data-share-preview] summary');await snap('Trail share review');
await selectFriend();await click('[data-send]');await p.waitForFunction(()=>window.__qaCircleSends?.length===2);
const trail=await p.evaluate(()=>window.__qaCircleSends[1]);if(trail.p_kind!=='trail'||trail.p_snapshot.route.legs[0].mode!=='flight'||trail.p_snapshot.points.map(p=>p.name).join('|')!=='Tokyo Tower|Musée d’Orsay')throw Error('Trail snapshot wrong');
await p.evaluate(()=>window.PlacesPlanning.update('trips','qa-me',rows=>[...rows,{id:'qa-existing-trip',name:'QA saved trip',status:'planned',startDate:'2026-12-30',endDate:'2027-01-02',places:[{country:'Japan',spotId:'qa-tokyo'},{country:'France',spotId:'qa-paris'}],legs:[{from:{country:'Japan',spotId:'qa-tokyo'},to:{country:'France',spotId:'qa-paris'},mode:'flight',waypoints:[]}]}]));
await click('#closeAccountPopoverBtn');await click('#mapToolsTrigger');await click('[data-tools-hub-action=trips]');await p.locator('#toolsTripsMount').getByText('QA saved trip',{exact:true}).click();await click('[data-circle-share-trip]');
await p.locator('[data-share-count]').waitFor({state:'visible'});await selectFriend();await click('[data-send]');await p.waitForFunction(()=>window.__qaCircleSends?.length===3);
const sentTrip=await p.evaluate(()=>window.__qaCircleSends[2]);if(sentTrip.p_kind!=='trip'||Object.keys(sentTrip.p_snapshot).sort().join(',')!=='points,route'||sentTrip.p_snapshot.route.legs[0].mode!=='flight'||JSON.stringify(sentTrip.p_snapshot).includes('2026-12-30'))throw Error('Trip snapshot includes private dates or wrong geometry');
const imported=p.locator('[data-share-id=qa-route-share]');await imported.locator('> summary').click();
if(await imported.locator('[data-import-share]').isEnabled())throw Error('Route enabled with unmapped duplicate');
await imported.locator('.share-route-link').click();await imported.locator('[data-import-share]').click();
await p.waitForFunction(()=>window.PlacesPlanning.read('trips','qa-me').value.some(t=>t.name==='Shared journey'));
const checks=await p.evaluate(()=>({trip:window.PlacesPlanning.read('trips','qa-me').value.find(t=>t.name==='Shared journey'),saved:window.__qaSaved,legacy:window.__qaLegacyInsert,directory:window.__qaDirectoryRead}));
if(checks.legacy||checks.directory||checks.trip.places[0].spotId!=='qa-tokyo'||checks.trip.legs[0].mode!=='flight'||checks.saved.countries.Japan.spots[0].notes!=='Evening city views'||checks.saved.countries.France.spots.length!==2)throw Error('Unsafe route copy '+JSON.stringify(checks));
await p.waitForFunction(()=>document.querySelector('[data-share-id=qa-route-share] [data-import-share]')?.textContent==='Route already copied');
if(!await imported.locator('[data-import-share]').isDisabled())throw Error('Repeated route copy enabled');
await p.evaluate(()=>window.__qaFriendRemoved=true);await click('[data-refresh]');await p.waitForFunction(()=>document.querySelector('[data-recipient]').options.length===1);if(!await p.locator('[data-send]').isDisabled())throw Error('Removed friend still selectable');

if(errors.length)throw Error(errors.join('; '));
console.log('PASS: accepted friends only, minimal selected point, saved trip and trail RPC snapshots, explicit identity mapping, route copy/readback, idempotent receipt, no legacy insert or directory enumeration');await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
