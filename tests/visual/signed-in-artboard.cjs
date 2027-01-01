const fs=require('fs'),path=require('path'),{feature}=require('topojson-client'),{chromium:pw}=require('playwright');
const root=path.resolve(__dirname,'../..'), out=process.env.ARTBOARD_OUT||path.join(root,'qa-artboard');
fs.mkdirSync(out,{recursive:true});
const n=process.env.QA_NODE_MODULES||path.join(root,'node_modules'),atlas=require('world-atlas/countries-110m.json'),world=feature(atlas,atlas.objects.countries);
const fixturePhoto=(color,label)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420"><rect width="600" height="420" fill="${color}"/><path d="M0 360L150 180 260 290 400 110 600 350V420H0Z" fill="#92a89a" opacity=".4"/><text x="300" y="390" fill="white" font-family="sans-serif" font-size="24" text-anchor="middle">${label} · QA</text></svg>`);
const fixture={countries:{Japan:{code:'JPN',status:'want',spots:[{id:'qa-tokyo',name:'Tokyo Tower',category:'sight',starred:true,lat:35.6584,lng:139.7454,notes:'Evening city views',tags:['#architecture','#night'],photos:[fixturePhoto('#354b64','Tokyo'),fixturePhoto('#64504a','Tower')]},{id:'qa-coffee',name:'Kiyosumi Coffee',category:'cafe',starred:false,lat:35.681,lng:139.798,notes:'Quiet coffee stop',tags:['#coffee'],photos:[]}]},France:{code:'FRA',status:'visited',spots:[{id:'qa-paris',name:'Musée d’Orsay',category:'museum',starred:false,visited:true,lat:48.86,lng:2.326,notes:'Art and design',tags:['#architecture'],photos:[fixturePhoto('#765f54','Museum')]}]},Italy:{code:'ITA',status:'want',spots:[{id:'qa-rome',name:'Colosseum',category:'sight',starred:true,lat:41.89,lng:12.49,notes:'Morning visit',tags:['#architecture'],photos:[]}]}},customCategories:[{id:'custom_12345678',label:'Towers',emoji:'🗼',keywords:['tower']}]};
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
await c.addInitScript(data=>{if(location.hostname==='placesplus.test')localStorage.setItem('places_plus_travel_data_v4',JSON.stringify(data));},fixture);
if(process.env.QA_RESTORE_NO_FLASH==='1')await c.addInitScript(()=>{window.__qaLoginFlash=false;window.__qaLoadingSeen=false;window.__qaAllStars=false;window.__qaLastLit=0;window.__qaProgressBackwards=false;const check=()=>{const form=document.querySelector('[data-login]'),splash=document.getElementById('sessionLoadingGate'),account=document.getElementById('accountPopover');if(account&&getComputedStyle(account).visibility==='visible'&&document.body.classList.contains('access-locked'))window.__qaLoginFlash=true;if(splash&&getComputedStyle(splash).display!=='none'&&getComputedStyle(splash).visibility==='visible'){window.__qaLoadingSeen=true;const lit=splash.querySelectorAll('.is-filled').length;if(lit<window.__qaLastLit)window.__qaProgressBackwards=true;window.__qaLastLit=lit;if(lit===12)window.__qaAllStars=true;}requestAnimationFrame(check)};requestAnimationFrame(check)});
await c.route('**/*',async r=>{
 const u=new URL(r.request().url()), p=u.pathname, h=u.hostname;
 let f;
 if(native&&h==='unpkg.com'&&p.includes('maplibre-gl@'))return r.fulfill({path:path.join(nativeDir,p.split('/').pop()),contentType:type(p),headers:{'access-control-allow-origin':'*'}});
 if(native&&h==='tiles.openfreemap.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#eeeeee'}}]})});
 if(h==='placesplus.test')f=path.join(root,p==='/'?'index.html':p.slice(1));
 else if(h==='unpkg.com')f=path.join(n,p.replace(/@\d+(?:\.\d+)+/,'').slice(1));
 else if(h==='cdnjs.cloudflare.com'){
   if(p.includes('/font-awesome/')) f=path.join(n,'@fortawesome/fontawesome-free',p.includes('/webfonts/')?'webfonts/'+p.split('/').pop():'css/all.min.css');
   else if(p.includes('/lz-string/'))f=path.join(n,'lz-string/libs/lz-string.min.js');
   else if(p.includes('/html2canvas/'))f=path.join(n,'html2canvas/dist/html2canvas.min.js');
 }else if(h==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:[400,500,600,700].map(w=>`@font-face{font-family:Inter;font-style:normal;font-weight:${w};src:url('https://fonts.gstatic.com/test-inter-${w}.woff2') format('woff2')}`).join('')});
 else if(h==='fonts.gstatic.com')f=path.join(n,'@fontsource/inter/files/inter-latin-'+p.match(/(\d+)\.woff2/)?.[1]+'-normal.woff2');
 else if(h==='raw.githubusercontent.com')return r.fulfill({contentType:'application/json',body:JSON.stringify(world),headers:{'access-control-allow-origin':'*'}});
 else if(h==='nominatim.openstreetmap.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify([{name:'Tokyo Tower',display_name:'Tokyo Tower, Minato, Tokyo, Japan',lat:'35.6584',lon:'139.7454',class:'man_made',type:'tower',addresstype:'man_made',address:{country:'Japan',country_code:'jp',state:'Tokyo'},extratags:{'man_made':'tower'}}])});
 else if(h==='commons.wikimedia.org'&&process.env.QA_PHOTO_FALLBACK==='1'){
   const photo=(title,id)=>({title:'File:'+title+'.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://qa-storage.invalid/'+id+'.png',descriptionurl:'https://commons.wikimedia.org/wiki/File:'+id+'.jpg',extmetadata:{ObjectName:{value:title},LicenseShortName:{value:'CC BY-SA 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0/'},Artist:{value:'Fixture photographer'}}}]});
   return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({query:{pages:{1:photo('Kiyosumi Coffee storefront','coffee'),2:photo('Nearby neighborhood street','street')}}})});
 }
 else if(h==='api.openverse.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"results":[]}'});
 else if(h==='qa-storage.invalid')return r.fulfill({contentType:'image/png',body:emptyTile,headers:{'access-control-allow-origin':'*'}});
 else if(h==='tile.openstreetmap.org'||h.includes('cartocdn.com')||h.includes('arcgisonline.com'))return r.fulfill({contentType:'image/png',body:emptyTile});
 else if(h==='cdn.jsdelivr.net'&&p.includes('supabase-js'))return r.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:`
 const data=${JSON.stringify(fixture)};
 const loginWall=${process.env.QA_LOGIN_WALL==='1'};const restoreSlow=${process.env.QA_RESTORE_NO_FLASH==='1'};
 const me={id:'qa-me',username:'qa_owner',display_name:'QA owner',email:'qa@fixture.invalid'}, friend={id:'qa-friend',username:'qa_friend',display_name:'QA friend'};
 const profiles=[me,friend];
 const shared={countries:{France:data.countries.France},customCategories:[]};
 function query(table){let filters={};const q={select:()=>q,eq:(k,v)=>(filters[k]=v,q),neq:(k,v)=>(filters.not=v,q),order:()=>q,maybeSingle:async()=>({data:table==='profiles'?(loginWall&&!window.__qaApproved?null:me):table==='travel_data'?{data:window.__qaRemoteData||data,revision:window.__qaRemoteRevision||1}:null,error:null}),then(resolve){let rows=table==='profiles'?profiles.filter(p=>p.id!==filters.not):table==='place_shares'?[{id:'qa-share',title:'Weekend museums',sender_id:friend.id,recipient_id:me.id,payload:shared,created_at:'2026-12-30T12:00:00Z'}]:table==='account_requests'?(window.__qaReviewResult?[]:[{user_id:'qa-pending',username:'qa_pending',display_name:'QA pending'}]):[];return Promise.resolve({data:rows,error:null}).then(resolve);}};return q;}
 export const createClient=()=>({auth:{getSession:async()=>{if(restoreSlow)await new Promise(r=>setTimeout(r,1200));return{data:{session:loginWall?null:{user:me}},error:null}},signInWithPassword:async()=>({data:{user:me},error:null}),signOut:async()=>({data:{},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:query,storage:{from:()=>({upload:async(path)=>({data:{path},error:null}),createSignedUrl:async(path)=>({data:{signedUrl:'https://qa-storage.invalid/'+path},error:null})})},rpc:async(name,args)=>name==='review_places_access'?(await new Promise(r=>setTimeout(r,600)),window.__qaReviewResult=args,{data:true,error:null}):name==='save_travel_data'&&window.__qaConflict?{data:null,error:{message:'SYNC_CONFLICT'}}:{data:name==='request_places_access'?'pending':name==='is_places_admin',error:null}});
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
await p.goto(native?'http://placesplus.test/':'http://placesplus.test/?mapEngine=leaflet',{waitUntil:'domcontentloaded'});await p.waitForSelector('.leaflet-container',{state:'attached'});if(native)await p.waitForSelector('[data-map-engine=maplibre]',{state:'attached',timeout:8000});await p.locator('[data-account]').waitFor({state:'attached'});await p.waitForTimeout(1000);
const click=sel=>p.locator(sel).click({timeout:4000});
const inspectorTrigger=Number(process.env.PHONE_W||390)<768?'#mobileInspectorTrigger':'#topRightCountryToggleBtn';
if(process.env.QA_RESTORE_NO_FLASH==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'),{},{timeout:12000});
 if(await p.evaluate(()=>window.__qaLoginFlash||!window.__qaLoadingSeen||!window.__qaAllStars||window.__qaProgressBackwards||document.body.classList.contains('access-checking')))throw Error('Login flash or loading barrier missing');
 await p.reload({waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>document.body.classList.contains('access-checking')&&document.querySelectorAll('#sessionLoadingGate .startup-star').length===12);
 const ring=await p.locator('#sessionLoadingGate svg').boundingBox();
 const size=p.viewportSize();if(!ring||ring.width!==160||Math.abs(ring.x+ring.width/2-size.width/2)>1||Math.abs(ring.y+ring.height/2-size.height/2)>1)throw Error('Star ring size/center incorrect');
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'),{},{timeout:12000});
 await p.waitForFunction(()=>{const g=document.getElementById('sessionLoadingGate');return Number(getComputedStyle(g,'::before').opacity)<.03&&Number(getComputedStyle(g.querySelector('svg')).opacity)>.98},{},{timeout:2000});
 const exit=await p.locator('#sessionLoadingGate').evaluate(g=>({mapVisible:getComputedStyle(document.getElementById('worldMap')).visibility==='visible',pointer:getComputedStyle(g).pointerEvents,starFade:getComputedStyle(g.querySelector('svg')).transitionDuration,delay:getComputedStyle(g.querySelector('svg')).transitionDelay,color:getComputedStyle(g).color,fill:getComputedStyle(g.querySelector('.startup-star')).fill,stroke:getComputedStyle(g.querySelector('.startup-star')).stroke}));
 if(!exit.mapVisible||exit.pointer!=='none'||exit.starFade!=='0.35s'||exit.delay!=='0.85s'||exit.color!=='rgb(255, 255, 255)'||exit.fill!=='rgb(255, 255, 255)'||exit.stroke!=='none')throw Error('Star overlay handoff failed: '+JSON.stringify(exit));
 await p.waitForTimeout(180);const hold=await p.locator('#sessionLoadingGate svg').evaluate(g=>({alpha:Number(getComputedStyle(g).opacity),stars:[...g.querySelectorAll('.startup-star')].map(s=>Number(getComputedStyle(s).opacity)),filter:getComputedStyle(g).filter}));if(hold.alpha!==1||hold.stars.some(a=>a!==1)||hold.filter!=='none')throw Error('Stars not fully opaque: '+JSON.stringify(hold));await p.screenshot({path:path.join(out,'stars-over-map.png')});await p.locator('#sessionLoadingGate').waitFor({state:'hidden'});
 if(await p.evaluate(()=>window.__qaLoginFlash||!window.__qaLoadingSeen||!window.__qaAllStars||window.__qaProgressBackwards||document.body.classList.contains('access-checking')))throw Error('Login flash after refresh');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: approved session restores on first load and refresh; centered 160px ring fills all 12 stars in order before map reveal and visible hold and fully white unoutlined hold and eased exit, sign-in never shown.');await b.close();return;
}
if(process.env.QA_INSPECTOR_RESIZE==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const read=()=>p.evaluate(()=>{const el=document.getElementById('countryInspectorDrawer'),s=getComputedStyle(el),r=el.getBoundingClientRect();return {w:innerWidth,minimized:el.classList.contains('is-minimized'),opacity:Number(s.opacity),visible:s.visibility,clip:s.clipPath,rect:[r.x,r.y,r.width,r.height]};});
 const samples=[];
 for(const width of [1280,767,768,600,900,390,1280]){
  await p.setViewportSize({width,height:800});samples.push(await read());await p.waitForTimeout(50);samples.push(await read());await p.waitForTimeout(300);samples.push(await read());
 }
 const bad=samples.filter(a=>!a.minimized||(a.w<768&&a.opacity>.01&&a.visible==='visible'&&a.clip==='none')||(a.w>=768&&a.opacity>.01&&a.visible==='visible'&&a.clip==='none'));
 if(bad.length)throw Error('Closed drawer flashed '+JSON.stringify(bad));
 await p.setViewportSize({width:1280,height:800});await p.waitForTimeout(250);await click('#topRightCountryToggleBtn');await p.locator('#spotNameInput').fill('Resize draft fixture');
 await p.setViewportSize({width:600,height:800});await p.waitForTimeout(350);if((await read()).minimized||await p.locator('#spotNameInput').inputValue()!=='Resize draft fixture')throw Error('Open draft lost during resize');
 await click('#closeInspectorBtn');await p.waitForTimeout(250);await p.setViewportSize({width:1280,height:800});await p.waitForTimeout(300);if(!(await read()).minimized)throw Error('Minimized draft reopened on resize');
 await click('#topRightCountryToggleBtn');if(await p.locator('#spotNameInput').inputValue()!=='Resize draft fixture')throw Error('Explicit draft resume failed');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: closed inspector no flash, open draft remains, minimized draft resumes only on click '+samples.length+' observations');await b.close();return;
}
if(process.env.QA_PILL_TEXT_RESIZE==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const geo=()=>p.evaluate(()=>{const rect=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};return {brand:rect(document.getElementById('brandLogoCapsule')),word:rect(document.getElementById('brandLogoWordmark')),icon:rect(document.getElementById('brandLogoIconWrap')),arrow:rect(document.querySelector('.brand-menu-chevron')),places:rect(document.getElementById('toggleSidebarBtn')),label:rect(document.querySelector('.explore-dock-label')),search:rect(document.getElementById('topCountrySearchWrapper'))};});
 const original=await geo();
 for(const width of [1200,1050,900,768,767,640,560,768,767,560]){
  await p.setViewportSize({width,height:800});const a=await geo();
  for(const k of Object.keys(original))if(a[k].some((v,i)=>Math.abs(v-original[k][i])>.05))throw Error('Pill text or outline moved '+JSON.stringify({width,k,a:a[k],original:original[k]}));
 }
 for(const width of [559,560,558,560,559]){
  await p.setViewportSize({width,height:800});const a=await geo();
  if(Math.abs(a.search[0]-(a.places[0]+a.places[2]+(width>=560?8:6)))>.05)throw Error('Search pill drags during reflow '+JSON.stringify({width,a}));
 }
 await p.waitForTimeout(220);
 if(await p.locator('body').evaluate(b=>b.classList.contains('viewport-resizing')))throw Error('Resize state did not clear');
 await click('#topCountrySearchTriggerBtn');await p.waitForTimeout(280);if(!(await p.locator('#topCountrySearchWrapper').evaluate(e=>e.classList.contains('expanded'))))throw Error('Search morph stopped working');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: text/icon/chevron positions identical across desktop breakpoints; search pill reflows immediately and opens normally');await b.close();return;
}
if(process.env.QA_PANEL_ANCHOR==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const result=[];
 for(const [id,open,close] of [['bucketListSidebar','#toggleSidebarBtn','#closeSidebarMobileBtn'],['settingsPopover','#toggleSettingsBtn','#closeSettingsPopoverBtn'],['accountPopover','#toggleAccountBtn','#closeAccountPopoverBtn']]){
  await p.setViewportSize({width:1280,height:800});await p.waitForTimeout(300);
  if(id!=='bucketListSidebar')await click('#brandLogoCapsule');await click(open);await p.waitForTimeout(350);
  const entries=[];
  for(const [width,height] of [[1280,800],[1050,700],[820,750],[768,800],[767,800],[680,700],[559,800],[390,844],[320,600],[900,800]]){
   await p.setViewportSize({width,height});await p.waitForTimeout(100);
   const r=await p.locator('#'+id).boundingBox(),dock=await p.locator('#unifiedTopLeftDock').boundingBox();
   if(!r||Math.abs(r.x-16)>.5||Math.abs(r.y-74)>.5||!dock||Math.abs(dock.x-16)>.5||Math.abs(dock.y-16)>.5)throw Error('Left panel anchor drift '+JSON.stringify({id,width,r,dock}));
   entries.push({width,x:r.x,y:r.y});
  }
  result.push({id,entries});await click(close);await p.waitForTimeout(330);
 }
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: left stack anchored at x16/top74 across 10 resize ratios for all three panels '+JSON.stringify(result));await b.close();return;
}
if(process.env.QA_FIXED_TOOLBAR==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const results=[];
 const sizes=()=>p.evaluate(()=>{const r=id=>{const b=document.getElementById(id).getBoundingClientRect();return {x:b.left,right:b.right,width:b.width,height:b.height,top:b.top}};return {brand:r('brandLogoCapsule'),places:r('toggleSidebarBtn'),search:r('topCountrySearchWrapper'),wordmark:getComputedStyle(document.getElementById('brandLogoWordmark')).fontSize,rightDrawer:r('countryInspectorDrawer')};});
 for(const [width,height] of [[1920,1080],[1280,800],[1051,800],[1050,800],[900,720],[820,800],[768,800]]){
  await p.setViewportSize({width,height});await p.waitForTimeout(300);const a=await sizes();
  if(a.brand.width!==220||a.places.width!==114||a.search.width!==50||[a.brand,a.places,a.search].some(e=>e.height!==50)||a.wordmark!=='22px'||a.rightDrawer.x<a.search.right+11)throw Error('Desktop dock shrank or drawer overlaps '+JSON.stringify({width,a}));
  await click('#toggleSidebarBtn');await p.waitForTimeout(320);
  const rail=await p.locator('#bucketListSidebar').boundingBox();if(Math.abs(rail.x+rail.width-a.search.right)>1)throw Error('Left rail misaligned');
  await click('#closeSidebarMobileBtn');await p.waitForTimeout(320);results.push({width,brand:a.brand.width,places:a.places.width,search:a.search.width,rightDrawer:a.rightDrawer.width});
 }
 await p.setViewportSize({width:820,height:800});await p.waitForTimeout(300);await click('#topRightCountryToggleBtn');await p.locator('#spotNameInput').waitFor({state:'visible'});await p.waitForTimeout(350);
 const a=await sizes(),save=await p.locator('#inspectorSaveActions').boundingBox();if(save.x<a.rightDrawer.x||save.x+save.width>a.rightDrawer.right+.5)throw Error('Editor action clipped');
 await snap('01 Narrow desktop consistent controls');
 // A mouse-operated window retains 50px targets after crossing the phone-width breakpoint.
 for(const width of [767,680,560,559,480,390,320]){
  await p.setViewportSize({width,height:844});await p.waitForTimeout(350);const small=await sizes();
  const expected=width>=560?[220,114,50]:[68,50,50];
  if([small.brand,small.places,small.search].some((el,i)=>el.width!==expected[i]||el.height!==50))throw Error('Narrow desktop controls shrank '+JSON.stringify({width,small}));
  if(Math.abs(small.search.x-small.places.right-(width>=560?8:6))>1)throw Error('Search alignment changed '+JSON.stringify({width,small}));
 }
 await snap('02 Narrow mouse toolbar');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: fixed desktop toolbar and 50px narrow-window controls across aspect ratios '+JSON.stringify(results));await b.close();return;
}
if(process.env.QA_TOUCH_TOOLBAR==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const sizes=await p.evaluate(()=>[...['brandLogoCapsule','toggleSidebarBtn','topCountrySearchWrapper'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return [r.width,r.height]})]);
 if(JSON.stringify(sizes)!==JSON.stringify([[60,44],[44,44],[44,44]])||errors.length)throw Error('Phone layout changed '+JSON.stringify({sizes,errors}));
 console.log('PASS: actual touch-mode toolbar remains compact '+JSON.stringify(sizes));await b.close();return;
}
if(process.env.QA_PROFILE_LIBRARY==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const count=()=>p.locator('#bucketListContainer [data-sidebar-spot]').count();
 const names=()=>p.locator('#bucketListContainer [data-sidebar-spot] .saved-discovery-text strong').allTextContents();
 const filter=async()=>{if(!await p.locator('#placesFilterPopover').isVisible())await click('#togglePlacesFilterPopoverBtn');};
 const done=()=>click('#closePlacesFiltersBtn');
 const openProfile=async()=>{if(await p.locator('#bucketListSidebar').evaluate(el=>!el.classList.contains('drawer-minimized')))await click('#closeSidebarMobileBtn');await click('#brandLogoCapsule');await click('#openWorldProgressModalBtn');};
 await click('#toggleSidebarBtn');await p.waitForTimeout(350);
 if(await count()!==0||await p.locator('[data-saved-group]').count()!==3||await p.locator('#statTotalPinsCount').textContent()!=='4')throw Error('Default category folders missing saved data');
 if(await p.locator('#exploreSavedControls button:visible').count()!==3||!await p.locator('#savedViewTrigger').isVisible())throw Error('Unnecessary controls visible');
 await snap('01 Category folder library');
 await click('[data-saved-group=sight]');if(await count()!==2||!(await p.locator('#showFilteredMapBtn').textContent()).includes('2 pins'))throw Error('Folder expansion or scoped map failed');
 await click('[data-saved-group=cafe]');if(await count()!==1||await p.locator('[data-saved-group=sight]').getAttribute('aria-expanded')!=='false')throw Error('More than one category opened');
 await snap('02 Open category folder');
 await click('#savedViewTrigger');await click('[data-saved-view=name]');if((await names())[0]!=='Colosseum')throw Error('A to Z sort failed');
 await click('#savedViewTrigger');await click('[data-saved-view=nearby]');if(await p.locator('.saved-discovery-distance').count()!==4)throw Error('Nearby sort failed');
 await filter();await click('[data-choice-for=filterCategorySelect]');await click('#placesChoiceMenu [data-choice-value="starred"]');if(await count()!==2)throw Error('Favorite filter failed');await done();
 await click('#savedSearchToggleBtn');await p.locator('#sidebarSearchInput').fill('Tokyo');if(await count()!==1)throw Error('Search and filter do not compose');
 await click('#savedSearchToggleBtn');await filter();await click('[data-choice-for=filterCategorySelect]');await click('#placesChoiceMenu [data-choice-value="visited_place"]');if(await count()!==1)throw Error('Visited filter failed');
 await click('#resetPlacesFiltersBtn');if(await p.locator('[data-saved-view=nearby]').getAttribute('aria-checked')!=='true'||await count()!==4)throw Error('Reset changed view or failed');await done();
 await click('#savedViewTrigger');await click('[data-saved-view=countries]');if(await p.locator('[data-sidebar-open-country]').count()!==3)throw Error('Country library missing');
 await click('#savedViewTrigger');await click('[data-saved-view=collections]');if(await p.locator('[data-saved-collection="tag:architecture"]').count()!==1)throw Error('Tag collection missing');
 await click('[data-saved-collection="tag:architecture"]');if(await count()!==3)throw Error('Existing collection contents changed');
 await openProfile();await p.waitForTimeout(250);
 if(await p.locator('#profileDisplayName').textContent()!=='QA owner'||await p.locator('#profileUsername').textContent()!=='@qa_owner'||await p.locator('#profileAvatar').textContent()!=='QO')throw Error('Profile identity not restored');
 const stats=await p.locator('.profile-stat').evaluateAll(els=>Object.fromEntries(els.map(e=>[e.dataset.profileLibrary,e.querySelector('strong').textContent])));
 if(stats.all!=='4'||stats.favorites!=='2'||stats['visited-countries']!=='1'||stats.want!=='2'||stats['visited-places']!=='1')throw Error('Wrong computed statistics '+JSON.stringify(stats));
 await click('[data-profile-library=favorites]');await p.waitForTimeout(350);if(await count()!==2)throw Error('Profile shortcut did not open favorites');
 await openProfile();await click('[data-profile-library=want]');await p.waitForTimeout(350);
 if(await p.locator('[data-sidebar-open-country]').count()!==2)throw Error('Profile want-to-go shortcut failed');
 await openProfile();await click('#profileEditAccountBtn');await p.waitForTimeout(350);if(await p.locator('[data-account-tab=identity]').getAttribute('aria-pressed')!=='true')throw Error('Edit profile did not reach account identity');
 if(await p.locator('#statTotalPinsCount').textContent()!=='4'||errors.length)throw Error('Data changed or browser error '+errors.join('; '));
 console.log('PASS: category folders, contextual map, unified view selector, sorting, combined filters/search, collections and private profile shortcuts');await b.close();return;
}
if(process.env.QA_SAVED_VIEW_RESTORE==='1'){
 const ready=()=>p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 await ready();await click('#toggleSidebarBtn');
 for(const [view,label,selector] of [['countries','Countries','[data-sidebar-open-country]'],['collections','Collections','[data-saved-collection]'],['nearby','Nearest','.saved-discovery-distance'],['category','Categories','[data-saved-group]']]){
  await click('#savedViewTrigger');await click('[data-saved-view='+view+']');
  await p.reload({waitUntil:'domcontentloaded'});await ready();await click('#toggleSidebarBtn');
  if(await p.locator('#savedViewLabel').textContent()!==label||await p.locator('[data-saved-view='+view+']').getAttribute('aria-checked')!=='true'||!await p.locator(selector).count())throw Error('Last browser view not restored '+view);
  if(await p.locator('#statTotalPinsCount').textContent()!=='4')throw Error('Saved data changed');
 }
 await p.evaluate(()=>localStorage.setItem('places_plus_saved_view_v1','invalid'));
 await p.reload({waitUntil:'domcontentloaded'});await ready();await click('#toggleSidebarBtn');
 if(await p.locator('#savedViewLabel').textContent()!=='Categories'||errors.length)throw Error('Invalid view did not fall back '+errors.join('; '));
 console.log('PASS: browser restores last category/country/collection/nearby view after reload; invalid value safely falls back');await b.close();return;
}
if(process.env.QA_FINISHING_PASS==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const width=p.viewportSize().width,phone=width<768,action=phone?44:42,title=phone?22:26,report=[];
 const within=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;
 const layout=async(panelId,closeId,titleSelector,footerId=null)=>{
  await p.waitForTimeout(340);
  const entry=await p.evaluate(({panelId,closeId,titleSelector,footerId})=>{const panel=document.querySelector(panelId),close=document.querySelector(closeId),title=document.querySelector(titleSelector),footer=footerId?document.querySelector(footerId):null;const r=e=>{const x=e.getBoundingClientRect();return{left:x.left,right:x.right,top:x.top,bottom:x.bottom,width:x.width,height:x.height};};return {panel:r(panel),close:r(close),title:r(title),font:getComputedStyle(title).fontSize,footer:footer?r(footer):null,window:{left:0,right:innerWidth,top:0,bottom:innerHeight}};},{panelId,closeId,titleSelector,footerId});
  if(!within(entry.panel,entry.window)||!within(entry.close,entry.panel)||!within(entry.title,entry.panel)||entry.footer&&!within(entry.footer,entry.panel)||Math.abs(entry.close.width-action)>1||Math.abs(entry.close.height-action)>1||entry.font!==title+'px'||entry.title.right>entry.close.left+1)throw Error('Panel alignment '+panelId+' '+JSON.stringify(entry));
  report.push({id:panelId,w:entry.panel.width,x:entry.panel.left,y:entry.panel.top,close:entry.close.width,title:entry.font});
 };
 const openNav=async id=>{await click('#brandLogoCapsule');await click(id);};
 await openNav('#toggleSettingsBtn');await layout('#settingsPopover','#closeSettingsPopoverBtn','#settingsPopover h2');await snap('01 Settings');await click('#closeSettingsPopoverBtn');
 await openNav('#toggleAccountBtn');await layout('#accountPopover','#closeAccountPopoverBtn','#accountPopover h2');await snap('02 Account');await click('[data-account-tab=sharing]');await snap('03 Sharing');await click('[data-account-tab=admin]');await snap('04 Approvals');await click('#closeAccountPopoverBtn');
 await click('#toggleSidebarBtn');await layout('#bucketListSidebar','#closeSidebarMobileBtn','#explorePanelHeading','#exploreSavedFooter');await snap('05 Saved library');
 await click('#togglePlacesFilterPopoverBtn');await snap('06 Saved filters');await click('#closePlacesFiltersBtn');await click('#closeSidebarMobileBtn');
 await openNav('#openWorldProgressModalBtn');await layout('#worldProgressModal .profile-page','#closeWorldProgressModalBtn','#travelProfileTitle','#downloadMapSnapshotBtn');
 if(await p.locator('.profile-stat').count()!==6)throw Error('Profile tiles missing');await snap('07 Profile');await click('#closeWorldProgressModalBtn');
 await click(inspectorTrigger);await p.locator('#spotNameInput').waitFor({state:'visible'});await layout('#countryInspectorDrawer','#closeInspectorBtn','#inspectorCountryName','#inspectorSaveActions');await snap('08 Place editor');
 await click('#categoryPickerBtn');await snap('09 Place categories');await click('#closeCategoryPickerBtn');await click('#addNotesDetails summary');await click('#addCoordinatesDetails summary');await layout('#countryInspectorDrawer','#closeInspectorBtn','#inspectorCountryName','#inspectorSaveActions');await snap('10 Editor expanded details');
 await click('#cancelEditSpotBtn');if(await p.locator('#countryInspectorDrawer').evaluate(el=>!el.classList.contains('is-minimized')))await click('#closeInspectorBtn');
 await click('#topCountrySearchTriggerBtn');await p.locator('#topCountrySearchInput').fill('Tokyo Tower');await p.waitForTimeout(500);await snap('11 Map search');await click('#topCountrySearchClearBtn');
 if(await p.locator('#statTotalPinsCount').textContent()!=='4'||errors.length)throw Error('Data or browser error '+errors.join('; '));
 console.log('PASS: release layout matrix '+JSON.stringify(report));await b.close();return;
}
if(process.env.QA_CHOICE_MENUS==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const menu=p.locator('#placesChoiceMenu'),backup=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
 const start=async id=>{await click('[data-choice-for='+id+']');await menu.waitFor({state:'visible'});};
 const select=async(id,value)=>{await start(id);await click('#placesChoiceMenu [data-choice-value="'+value+'"]');if(await menu.isVisible())throw Error('Choice did not close');};
 const geometry=await p.locator('.places-choice-trigger').count();if(geometry!==5)throw Error('Not all native selects enhanced '+geometry);
 await click('#toggleSidebarBtn');await click('#togglePlacesFilterPopoverBtn');await start('filterContinentSelect');await snap('01 Continent menu');
 if(await menu.locator('[role=menuitemradio]').count()!==7)throw Error('Continent choices lost');
 await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');if(await p.locator('#filterContinentSelect').inputValue()!=='Europe')throw Error('Keyboard filter selection failed');
 await select('filterCategorySelect','museum');if(await p.locator('#statTotalPinsCount').textContent()!=='4'||!(await p.locator('#showFilteredMapBtn').textContent()).includes('1 pin'))throw Error('Combined filter scope incorrect');
 await start('filterCategorySelect');await snap('02 Grouped category menu');await p.keyboard.press('Escape');if(await menu.isVisible()||!await p.locator('#placesFilterPopover').isVisible())throw Error('Menu escape closed entire filter');
 await start('filterContinentSelect');await p.keyboard.press('Tab');if(await menu.isVisible()||!await p.locator('#placesFilterPopover').isVisible())throw Error('Tab did not close choice menu safely');
 await click('#resetPlacesFiltersBtn');if(await p.locator('[data-choice-for=filterContinentSelect]').innerText()!=='All continents')throw Error('Reset did not update visible control');
 await click('#closePlacesFiltersBtn');await click('#closeSidebarMobileBtn');
 await click(inspectorTrigger);await p.locator('#spotNameInput').waitFor({state:'visible'});await click('#categoryPickerBtn');await click('#customCategoryTab');await click('#showCategoryCreateBtn');await start('customCategoryIcon');await snap('03 Icon picker menu');
 await click('#placesChoiceMenu [data-choice-value="🗼"]');if(await p.locator('#customCategoryIcon').inputValue()!=='🗼')throw Error('Icon selection lost');
 await click('#closeCategoryPickerBtn');await click('#closeInspectorBtn');await p.waitForTimeout(300);
 await click('#brandLogoCapsule');await click('#toggleAccountBtn');await click('[data-account-tab="sharing"]');await start('recipient');await snap('04 Sharing recipient menu');await click('#placesChoiceMenu [data-choice-value="qa-friend"]');
 if(await p.locator('[data-recipient]').inputValue()!=='qa-friend'||!await p.locator('[data-send]').isEnabled())throw Error('Recipient select no longer works');
 await click('#closeAccountPopoverBtn');await p.waitForTimeout(300);
 if(Number(process.env.PHONE_W||390)>=768){
  await p.locator('#worldMap').click({button:'right',position:{x:Math.round((p.viewportSize().width)/2),y:Math.round(p.viewportSize().height*.65)}});
  await p.locator('#quickPinPopover').waitFor({state:'visible'});await start('quickPinCategorySelect');await snap('05 Quick pin picker menu');await click('#placesChoiceMenu [data-choice-value="cafe"]');
  if(await p.locator('#quickPinCategorySelect').inputValue()!=='cafe'||!await p.locator('#quickPinPopover').isVisible())throw Error('Quick pin selector closed the parent or failed');
  await click('#closeQuickPinBtn');
 }
 if(await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==backup||errors.length)throw Error('Existing data changed '+errors.join('; '));
 console.log('PASS: unified choices for continent, category, custom icon, recipient and quick pin, keyboard and reset; no data writes');await b.close();return;
}
if(process.env.QA_LIBRARY_TOOLBAR==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 await click('#toggleSidebarBtn');await p.waitForTimeout(320);
 const check=()=>p.evaluate(()=>{const r=id=>{const e=document.getElementById(id),b=e.getBoundingClientRect();return{top:b.top,bottom:b.bottom,left:b.left,right:b.right,h:b.height,w:b.width,visible:!e.hidden};};return{toolbar:r('savedToolbar'),search:r('savedSearchToggleBtn'),view:r('savedViewTrigger'),filter:r('togglePlacesFilterPopoverBtn'),input:r('savedSearchField')};});
 const initial=await check();if(initial.input.visible||initial.search.top!==initial.filter.top||initial.view.top!==initial.search.top||initial.toolbar.h>48)throw Error('Unified toolbar geometry '+JSON.stringify(initial));
 await snap('01 One unified toolbar');
 await click('#savedSearchToggleBtn');await p.locator('#sidebarSearchInput').fill('Tokyo');if(await p.locator('[data-sidebar-spot]').count()!==1||await p.locator('#savedViewTrigger').isVisible())throw Error('Inline search failed');
 await snap('02 Search expands in toolbar');
 await click('#togglePlacesFilterPopoverBtn');if(!await p.locator('#placesFilterPopover').isVisible())throw Error('Search and filters do not compose');
 await click('#closePlacesFiltersBtn');await click('#savedSearchToggleBtn');if(await p.locator('#sidebarSearchInput').inputValue()||!await p.locator('#savedViewTrigger').isVisible())throw Error('Search did not return to normal');
 await click('#savedViewTrigger');await snap('03 View menu anchored to toolbar');await click('[data-saved-view=nearby]');if(await p.locator('#savedViewLabel').textContent()!=='Nearest'||await p.locator('.saved-discovery-distance').count()!==4||await p.locator('#bucketListContainer .saved-mode-note').count())throw Error('Nearest view failed or has redundant subtitle');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: unified aligned search/view/filter toolbar on one row; inline search, filters, menu and nearest work '+JSON.stringify(initial));await b.close();return;
}
if(process.env.QA_LIBRARY_MENU==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 await click('#toggleSidebarBtn');await click('#savedViewTrigger');await p.waitForTimeout(250);
 const menu=p.locator('#savedViewMenu'),items=menu.locator('[role=menuitemradio]');
 if(!await menu.isVisible()||await items.count()!==6)throw Error('Styled menu incomplete');
 const shape=await menu.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect(),rail=document.getElementById('bucketListSidebar').getBoundingClientRect();return{background:s.backgroundColor,radius:s.borderRadius,inside:r.left>=rail.left&&r.right<=rail.right&&r.bottom<=rail.bottom};});
 if(!shape.inside||parseInt(shape.radius)<12||shape.background==='rgb(255, 255, 255)')throw Error('Menu layout/color '+JSON.stringify(shape));
 await snap('01 Rounded library browse menu');
 if(await menu.locator('[tabindex="0"]').count()!==1)throw Error('Menu needs one keyboard focus target');
 await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');if(await p.locator('#savedViewLabel').textContent()!=='Countries'||await menu.isVisible())throw Error('Keyboard selection or dismissal failed');
 await click('#savedViewTrigger');await click('[data-saved-view=collections]');if(await p.locator('[data-saved-collection="tag:architecture"]').count()!==1)throw Error('Collection menu selection failed');
 await click('#savedViewTrigger');await p.keyboard.press('Escape');if(await menu.isVisible())throw Error('Escape did not dismiss menu');
 await click('#savedViewTrigger');await p.keyboard.press('Tab');if(await menu.isVisible())throw Error('Tab did not dismiss menu');
 await click('#savedViewTrigger');await click('#togglePlacesFilterPopoverBtn');if(await menu.isVisible()||!await p.locator('#placesFilterPopover').isVisible())throw Error('Filter and browse menus overlap');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: charcoal rounded browse menu, six views, keyboard selection and dismissal '+JSON.stringify(shape));await b.close();return;
}
if(process.env.QA_LARGE_LIBRARY==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 await click('#toggleSidebarBtn');await p.waitForTimeout(250);
 const counts=await p.locator('.saved-folder-count').allTextContents();
 if(counts.reduce((n,c)=>n+Number(c),0)!==504)throw Error('Large library lost data');
 const measures=[];const m=async(label,fn)=>{const t=Date.now();await fn();measures.push({label,ms:Date.now()-t});};
 await m('open largest folder',async()=>{await click('[data-saved-group=sight]');await p.locator('[data-sidebar-spot]').first().waitFor({state:'visible'});});
 await m('sort all 504',async()=>{await click('#savedViewTrigger');await click('[data-saved-view=name]');if(await p.locator('[data-sidebar-spot]').count()!==504)throw Error('Incorrect full list');});
 const last=p.locator('[data-sidebar-spot]').last();await last.focus();await p.waitForTimeout(150);const lastVisible=await last.evaluate(el=>{const r=el.getBoundingClientRect(),list=document.getElementById('bucketListContainer').getBoundingClientRect();return document.activeElement===el&&r.top<list.bottom&&r.bottom>list.top;});if(!lastVisible)throw Error('Keyboard cannot reach last place');await p.locator('#savedSearchToggleBtn').scrollIntoViewIfNeeded();
 await m('search unique item',async()=>{await click('#savedSearchToggleBtn');await p.locator('#sidebarSearchInput').fill('long unbrokenword');if(await p.locator('[data-sidebar-spot]').count()!==1)throw Error('Large search lost unique item');});
 const overflow=await p.locator('#bucketListSidebar').evaluate(el=>el.scrollWidth>el.clientWidth+1);
 if(overflow||errors.length)throw Error('Large library overflow or error '+errors.join('; '));
 if(await p.locator('#bucketListContainer').evaluate(el=>el.classList.contains('large-saved-list')))throw Error('Large-list paint optimization not cleared after search');
 if(await p.locator('#statTotalPinsCount').textContent()!=='504')throw Error('Large library mutated data');
 console.log('PASS: 504 places, compact categories, full list sorting, unique search and long text, no overflow '+JSON.stringify(measures));await b.close();return;
}
if(process.env.QA_LIBRARY_SCALE==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 await click('#toggleSidebarBtn');await p.waitForTimeout(350);
 const folders=p.locator('[data-saved-group]'),counts=await folders.locator('.saved-folder-count').allTextContents();
 if(counts.reduce((n,c)=>n+Number(c),0)!==47||await p.locator('[data-sidebar-spot]').count()!==0||await folders.count()>10)throw Error('47-place folder library mismatch');
 await snap('01 47 places compact library');
 const sight=p.locator('[data-saved-group=sight]'),sights=Number(await sight.locator('.saved-folder-count').textContent());
 await sight.click();if(await p.locator('[data-sidebar-spot]').count()!==sights||!(await p.locator('#showFilteredMapBtn').textContent()).includes(sights+' pins'))throw Error('Scoped expanded category failed');
 await snap('02 Category contents grouped by country');
 await click('[data-saved-group=custom_12345678]');if(await sight.getAttribute('aria-expanded')!=='false'||await p.locator('[data-saved-group][aria-expanded=true]').count()!==1)throw Error('Custom category accordion failed');
 await click('#savedSearchToggleBtn');await p.locator('#sidebarSearchInput').fill('Fixture 07');if(await p.locator('[data-sidebar-spot]').count()!==1)throw Error('Search did not expose one matching place');
 if(await p.locator('#statTotalPinsCount').textContent()!=='47'||errors.length)throw Error('Data changed '+errors.join('; '));
 console.log('PASS: 47 saved places organized into '+counts.length+' folders, category scope, custom categories and search');await b.close();return;
}
if(process.env.QA_EDITOR_GRAY==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const backup=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
 const check=()=>p.evaluate(()=>[...document.querySelectorAll('#countryInspectorDrawer button,#countryInspectorDrawer input,#countryInspectorDrawer select,#countryInspectorDrawer .category-ui-glyph')].filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility==='visible').flatMap(el=>{const c=getComputedStyle(el);return ['color','backgroundColor','borderTopColor'].flatMap(k=>{const m=c[k].match(/rgba?\((\d+), (\d+), (\d+)/);if(!m)return[];const [r,g,b]=m.slice(1).map(Number);return g>r+3&&g>b+3?[{id:el.id,k,value:c[k]}]:[];});}));
 await click(inspectorTrigger);await p.locator('#spotNameInput').waitFor({state:'visible'});await p.waitForTimeout(350);
 if(await p.locator('#saveSpotSubmitBtn').evaluate(el=>getComputedStyle(el).backgroundColor)!=='rgb(222, 222, 222)')throw Error('Save still not gray');
 await click('#spotStarredToggleBtn');await click('#spotVisitedToggleBtn');if((await check()).length)throw Error('Green editor control '+JSON.stringify(await check()));
 await snap('01 Fully gray editor');await click('#categoryPickerBtn');if((await check()).length)throw Error('Green category picker '+JSON.stringify(await check()));await snap('02 Neutral category symbols');
 await click('#customCategoryTab');await click('[data-edit-category="custom_12345678"]');if(await p.locator('#customCategoryColor').count())throw Error('Redundant pin color is still exposed');await snap('03 Compact custom category editor');
 const actions=await p.evaluate(()=>[...document.querySelectorAll('#sharedImportConfirmBtn,#quickPinSaveBtn,#cloudProfilesPanel [data-send],#cloudProfilesPanel form button[type=submit]')].map(el=>({id:el.id||el.tagName,background:getComputedStyle(el).backgroundColor})));
 if(actions.some(x=>x.background!=='rgb(222, 222, 222)'))throw Error('Primary action is not neutral '+JSON.stringify(actions));
 if(await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==backup||errors.length)throw Error('Existing places changed '+errors.join('; '));
 console.log('PASS: no green editor controls, neutral primary actions and category symbols, existing backup intact '+JSON.stringify(actions));await b.close();return;
}
if(process.env.QA_NEUTRAL_UI==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const check=async(ids)=>{const colors=await p.evaluate(ids=>ids.map(id=>{const el=document.getElementById(id),c=getComputedStyle(el);return{id,color:c.color,background:c.backgroundColor,blur:c.backdropFilter}}),ids);for(const v of colors){for(const key of ['color','background']){const m=v[key].match(/rgba?\((\d+), (\d+), (\d+)/);if(m&&Math.max(...m.slice(1).map(Number))-Math.min(...m.slice(1).map(Number))>1)throw Error('Nonneutral UI color '+JSON.stringify(v))}}return colors};
 await click('#brandLogoCapsule');await click('#toggleSettingsBtn');await p.mouse.move(190,260);await p.waitForTimeout(300);await check(['settingsPopover','liquidGlassToggleBtn']);await snap('01 Neutral Settings');
 await click('#closeSettingsPopoverBtn');await click('#brandLogoCapsule');await click('#toggleAccountBtn');await p.waitForTimeout(300);await check(['accountPopover']);await snap('02 Neutral account');await click('#closeAccountPopoverBtn');
 await click('#toggleSidebarBtn');await p.waitForTimeout(300);await check(['bucketListSidebar','explorePanelHeading']);await snap('03 Neutral saved places');await click('#closeSidebarMobileBtn');
 await click('#brandLogoCapsule');await click('#openWorldProgressModalBtn');await p.waitForTimeout(200);await check(['travelProfileTitle','modalWorldPercent']);if(await p.locator('#downloadMapSnapshotBtn').evaluate(el=>getComputedStyle(el).color)!=='rgb(222, 222, 222)')throw Error('Neutral snapshot action contrast');await snap('04 Neutral travel profile');await click('#closeWorldProgressModalBtn');
 await click('#topCountrySearchTriggerBtn');await p.locator('#topCountrySearchInput').fill('Tokyo Tower');await p.waitForTimeout(350);await check(['topCountrySearchWrapper','topCountrySearchInput']);await snap('05 Neutral search');
 await p.getByRole('button',{name:'Search for “Tokyo Tower”'}).click();await p.locator('[data-search-add]').first().click();await p.locator('#spotNameInput').waitFor({state:'visible'});await p.waitForTimeout(400);await check(['countryInspectorDrawer','inspectorCountryName','inspectorCountryCodeBadge','spotNameInput','resolveMapsLinkBtn','autoFetchSpotPhotosBtn','cancelEditSpotBtn']);await snap('06 Neutral editor, neutral primary');
 const save=await p.locator('#saveSpotSubmitBtn').evaluate(el=>getComputedStyle(el).backgroundColor);if(save!=='rgb(222, 222, 222)')throw Error('Primary action lost '+save);
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: neutral settings, account, saved places, profile, search and editor; primary gray retained; '+shots.length+' screenshots.');await b.close();return;
}
if(process.env.QA_SURFACE_MATCH==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 const surfaces=()=>p.evaluate(()=>Object.fromEntries(['brandLogoCapsule','settingsPopover','topCountrySearchWrapper','countryInspectorDrawer'].map(id=>{const el=document.getElementById(id),s=getComputedStyle(el);return [id,{background:s.backgroundColor,blur:s.backdropFilter}]})));
 const match=(v,mode)=>{const reference=v.brandLogoCapsule;for(const id of ['topCountrySearchWrapper','countryInspectorDrawer'])if(v[id].background!==reference.background||v[id].blur!==reference.blur)throw Error('Surface mismatch '+JSON.stringify(v));if(mode==='glass'&&!reference.blur.includes('blur(10px)')||mode==='solid'&&reference.blur!=='none')throw Error('Wrong material '+JSON.stringify(v));};
 for(const mode of ['glass','solid']){
  await click('#brandLogoCapsule');await click('#toggleSettingsBtn');await p.waitForTimeout(300);
  if((await p.evaluate(()=>document.body.classList.contains('solid-mode')))!==(mode==='solid'))await click('#liquidGlassToggleBtn');
  await p.mouse.move(200,250);await p.waitForTimeout(400);const settings=await surfaces();match(settings,mode);if(JSON.stringify(settings.settingsPopover)!==JSON.stringify(settings.brandLogoCapsule))throw Error('Settings material unmatched '+JSON.stringify(settings));
  await click('#closeSettingsPopoverBtn');await click('#topCountrySearchTriggerBtn');await p.locator('#topCountrySearchInput').fill('Tokyo Tower');await p.mouse.move(900,200);await p.waitForTimeout(300);match(await surfaces(),mode);
  await p.getByRole('button',{name:'Search for “Tokyo Tower”'}).click();await p.locator('[data-search-add]').first().click();await p.locator('#spotNameInput').waitFor({state:'visible'});await p.waitForTimeout(400);
  const final=await surfaces();match(final,mode);await snap('Matched '+mode+' editor surface');await click('#cancelEditSpotBtn');if(await p.locator('#countryInspectorDrawer').evaluate(d=>!d.classList.contains('is-minimized')))await click('#closeInspectorBtn');
 }
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: glass mode matches surfaces with fixed 10px blur; solid mode matches opaque surfaces and no blur.');await b.close();return;
}
if(process.env.QA_CONFIRM_DIALOG==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 let dialogs=0;p.on('dialog',async d=>{dialogs++;await d.dismiss()});
 const backup=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
 await click('#topCountrySearchTriggerBtn');await p.locator('#topCountrySearchInput').fill('Tokyo Tower');
 await p.getByRole('button',{name:'Search for “Tokyo Tower”'}).click();await p.locator('[data-search-add]').first().click();
 await p.locator('#spotNameInput').waitFor({state:'visible'});await p.waitForTimeout(1200);
 const position=await p.evaluate(()=>{const pin=document.querySelector('.place-pin-draft')?.getBoundingClientRect(),drawer=document.getElementById('countryInspectorDrawer').getBoundingClientRect();return pin?(innerWidth>=768?pin.right<drawer.left:pin.bottom<drawer.top):false});
 if(!position)throw Error('Draft pin hidden behind panel');
 await click('#saveSpotSubmitBtn');await p.locator('#placesConfirmDialog[open]').waitFor();await p.locator('#placesConfirmDialog button[value=cancel]').click();
 if(await p.locator('#statTotalPinsCount').textContent()!=='4')throw Error('Duplicate save cancelled improperly');
 await click('#cancelEditSpotBtn');if(await p.locator('#countryInspectorDrawer').evaluate(d=>!d.classList.contains('is-minimized')))await click('#closeInspectorBtn');
 await click('#toggleSidebarBtn');await click('#savedViewTrigger');await click('[data-saved-view=countries]');await click('[data-sidebar-open-country="Japan"]');
 await click('[data-spot-card="qa-coffee"] [data-card-actions] summary');await click('[data-delete-spot="qa-coffee"]');
 await p.locator('#placesConfirmDialog[open]').waitFor();if(await p.locator('#statTotalPinsCount').textContent()!=='4')throw Error('Removed before confirmation');
 await p.keyboard.press('Escape');await p.locator('#placesConfirmDialog').waitFor({state:'hidden'});
 if(await p.locator('#statTotalPinsCount').textContent()!=='4')throw Error('Cancel removed place');
 let deleteBtn=p.locator('[data-delete-spot="qa-coffee"]');if(!await deleteBtn.isVisible())await click('[data-spot-card="qa-coffee"] [data-card-actions] summary');await deleteBtn.click();
 await p.locator('#placesConfirmDialog[open]').waitFor();await p.locator('#placesConfirmAccept').click();
 await p.waitForFunction(()=>document.getElementById('statTotalPinsCount').textContent==='3');
 if(dialogs||errors.length||await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==backup)throw Error('Native modal or local backup regression '+JSON.stringify({dialogs,errors}));
 console.log('PASS: nonblocking confirmation, Escape cancels, explicit removal affects only selected fixture place, original local backup unchanged.');await b.close();return;
}
if(process.env.QA_RIGHT_RAIL==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 await click('#topRightCountryToggleBtn');await p.locator('#spotNameInput').waitFor({state:'visible'});
 const sizes=[];
 for(const width of [1920,1280,1024,820]){
  await p.setViewportSize({width,height:800});await p.waitForTimeout(360);
  const r=await p.evaluate(()=>{const a=document.getElementById('countryInspectorDrawer').getBoundingClientRect(),b=document.getElementById('bucketListSidebar').getBoundingClientRect(),save=document.getElementById('inspectorSaveActions').getBoundingClientRect();return{rightWidth:a.width,leftWidth:parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--saved-rail-width')),rightInset:innerWidth-a.right,saveInside:save.right<=a.right&&save.left>=a.left&&save.bottom<=a.bottom+1}});
  if(Math.abs(r.rightWidth-Math.min(r.leftWidth,width-r.leftWidth-44))>1||!r.saveInside||r.rightInset!==16)throw Error('Right rail mismatch '+JSON.stringify({width,r}));
  sizes.push({width,...r});
 }
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: right editor rail matches left panels and Save fits at all 4 widths '+JSON.stringify(sizes));await b.close();return;
}
if(process.env.QA_REVIEW_INLINE==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked')&&!document.body.classList.contains('access-checking'));
 let dialogs=0;p.on('dialog',async d=>{dialogs++;await d.dismiss()});
 await click('#brandLogoCapsule');await click('#toggleAccountBtn');await click('[data-account-tab="admin"]');
 await click('[data-review-action="decline"]');await p.getByText('Decline this request?',{exact:true}).waitFor();
 if(await p.evaluate(()=>!!window.__qaReviewResult))throw Error('Review sent without confirmation');
 await click('[data-review-action="cancel"]');await p.getByRole('button',{name:'Decline',exact:true}).waitFor();
 await click('[data-review-action="decline"]');await p.getByRole('button',{name:'Confirm decline',exact:true}).click();
 await p.getByText('Declining…',{exact:true}).waitFor();
 if(await p.getByRole('button',{name:'Confirm decline',exact:true}).isEnabled())throw Error('Double submit allowed');
 await p.getByText('No pending requests.',{exact:true}).waitFor();
 const review=await p.evaluate(()=>window.__qaReviewResult);if(dialogs||review?.p_user!=='qa-pending'||review.p_approve!==false||errors.length)throw Error('Decline regression: '+JSON.stringify({dialogs,review,errors}));
 console.log('PASS: inline confirmation responds without native blocking dialog; Cancel safe; request disabled during delayed RPC; exact pending request declined.');await b.close();return;
}
if(process.env.QA_PHOTO_FALLBACK==='1'){
 await p.waitForFunction(()=>!document.body.classList.contains('access-locked'));
 await click('#toggleSidebarBtn');await click('#savedViewTrigger');await click('[data-saved-view=countries]');await click('[data-sidebar-open-country="Japan"]');
 await click('[data-spot-card="qa-coffee"] [data-card-actions] summary');await click('[data-edit-spot="qa-coffee"]');
 const initial=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
 await click('#autoFetchSpotPhotosBtn');await p.waitForFunction(()=>document.getElementById('photoCountLabel').textContent==='1 of 3'&&!document.getElementById('photoSuggestionPicker').hidden,{},{timeout:20000});
 if(await p.locator('#photoSuggestionGrid button').count()!==1)throw Error('Uncertain nearby match should remain separate');
 await p.locator('#photoSuggestionGrid button').click();await p.waitForFunction(()=>document.getElementById('photoCountLabel').textContent==='2 of 3');
 const credits=await p.locator('#spotPhotoCredits').textContent();if(!credits.includes('Wikimedia Commons'))throw Error('Missing provider attribution');
 if(await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==initial)throw Error('Find photos changed existing stored places');
 await click('#cancelEditSpotBtn');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: old saved place receives confident Commons photo; nearby image requires explicit selection; no data saved.');await b.close();return;
}
if(process.env.QA_LOGIN_WALL==='1'){
 const login=p.locator('[data-login]');await login.waitFor({state:'visible'});
 const locked=async()=>p.evaluate(()=>document.body.classList.contains('access-locked')&&getComputedStyle(document.getElementById('worldMap')).visibility==='hidden'&&getComputedStyle(document.getElementById('brandLogoCapsule')).visibility==='hidden'&&getComputedStyle(document.getElementById('closeAccountPopoverBtn')).display==='none');
 if(!await locked())throw Error('Guest map not locked');
 const backup=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
 await login.locator('[name=username]').fill('qa_owner');await login.locator('[name=password]').fill('fixture-password');await login.locator('[type=submit]').click();await p.locator('[data-pending-logout]').waitFor({state:'visible'});
 if(!await locked())throw Error('Pending account unlocked map');
 await p.locator('[data-pending-logout]').click();await login.waitFor({state:'visible'});await p.evaluate(()=>window.__qaApproved=true);
 await login.locator('[name=username]').fill('qa_owner');await login.locator('[name=password]').fill('fixture-password');await login.locator('[type=submit]').click();await p.waitForFunction(()=>!document.body.classList.contains('access-locked'));
 await p.locator('#brandLogoCapsule').click();await p.locator('#toggleAccountBtn').click();await p.locator('[data-logout]').click();await p.waitForFunction(()=>document.body.classList.contains('access-locked'));await login.waitFor({state:'visible'});
 if(!await locked()||await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==backup)throw Error('Signout failed to restore gate or changed legacy data');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: guest locked, pending approval locked, approved login unlocks, logout re-locks, local backup unchanged.');await b.close();return;
}
if(process.env.QA_HALF_EDITOR==='1'){
 await click(inspectorTrigger);await p.locator('#spotNameInput').waitFor({state:'visible'});await p.waitForTimeout(400);
 const r=await p.evaluate(()=>{const sheet=document.getElementById('countryInspectorDrawer').getBoundingClientRect(),save=document.getElementById('inspectorSaveActions').getBoundingClientRect(),info=document.getElementById('mapCreditsShortcut');return{screen:innerHeight,top:sheet.top,height:sheet.height,bottom:sheet.bottom,saveTop:save.top,saveBottom:save.bottom,infoHidden:getComputedStyle(info).visibility==='hidden'}});
 if(r.height/r.screen<.47||r.height/r.screen>.56||r.saveBottom>r.bottom+1||r.saveTop<r.top||!r.infoHidden)throw Error('Editor not a half-height map sheet '+JSON.stringify(r));
 await p.locator('#spotNameInput').fill('Unsaved QA');await p.locator('#closeInspectorBtn').click();await click(inspectorTrigger);if(await p.locator('#spotNameInput').inputValue()!=='Unsaved QA')throw Error('Draft not preserved');
 console.log('PASS: half-height editor with visible Save and preserved draft '+JSON.stringify(r));await b.close();return;
}
await click('#brandLogoCapsule');await click('#toggleAccountBtn');await p.locator('[data-account-tab=identity]').waitFor({state:'visible'});await snap('21 Signed-in account');await click('[data-account-tab=sharing]');await p.locator('[data-inbox-count]').waitFor({state:'visible'});
await p.locator('[data-inbox] details summary').click();await p.locator('[data-inbox] details[open]').waitFor();
await p.evaluate(()=>window.__qaInboxNode=document.querySelector('[data-inbox] article'));
await click('[data-refresh]');await p.waitForTimeout(200);
if(!(await p.evaluate(()=>window.__qaInboxNode===document.querySelector('[data-inbox] article'))))throw Error('Unchanged inbox refresh replaced focused cards');
await p.locator('[data-inbox]').scrollIntoViewIfNeeded();await snap('22 Sharing inbox preview');
await click('[data-account-tab=admin]');await p.locator('[data-admin]').scrollIntoViewIfNeeded();await snap('23 Account approvals');
await click('#closeAccountPopoverBtn');await click('#toggleSidebarBtn');await click('#savedViewTrigger');await click('[data-saved-view=collections]');await click('[data-saved-collection="tag:architecture"]');await click('[data-share-collection="tag:architecture"]');await p.locator('[data-share-source]').waitFor({state:'visible'});if((await p.locator('[data-share-count]').textContent()).trim()!=='3 places · private share')throw Error('Incorrect collection share scope');await snap('24 Private collection share');
if(process.env.QA_DRAFT_SYNC==='1'){
 await click('#closeAccountPopoverBtn');
 await click(inspectorTrigger);
 await p.locator('#spotNameInput').fill('Unsaved QA place');
 await click('#closeInspectorBtn');
 await click(inspectorTrigger);
 if(await p.locator('#spotNameInput').inputValue()!=='Unsaved QA place')throw Error('Minimizing the editor erased its draft');
 await click('#brandLogoCapsule');await click('#toggleAccountBtn');await click('[data-account-tab=sharing]');
 const remoteFixture=JSON.parse(JSON.stringify(fixture));
 for(const country of Object.values(remoteFixture.countries))for(const spot of country.spots)spot.photos=spot.photos.map((_,i)=> 'https://qa-storage.invalid/'+spot.id+'/'+i+'.png');
 remoteFixture.countries.France.spots.push({id:'qa-remote-new',name:'Newer cloud place',category:'sight',lat:48.85,lng:2.36,photos:[]});
 await p.evaluate(data=>{window.__qaRemoteRevision=2;window.__qaRemoteData=data;},remoteFixture);
 await click('[data-refresh]');
 await p.locator('[data-status]').filter({hasText:'New cloud changes are waiting'}).waitFor({state:'visible',timeout:5000});
 if(await p.locator('#spotNameInput').inputValue()!=='Unsaved QA place'||await p.locator('#statTotalPinsCount').textContent()!=='4')throw Error('Remote refresh replaced an unsaved draft');
 await snap('27 Cloud refresh deferred for draft');
 await click('#closeAccountPopoverBtn');if(await p.locator('#countryInspectorDrawer').evaluate(el=>el.classList.contains('is-minimized')))await click(inspectorTrigger);
 if(await p.locator('#spotNameInput').inputValue()!=='Unsaved QA place')throw Error('Account navigation lost the draft');
 await click('#cancelEditSpotBtn');
 await click('#brandLogoCapsule');await click('#toggleAccountBtn');await click('[data-account-tab=sharing]');await click('[data-refresh]');
 await p.waitForFunction(()=>document.getElementById('statTotalPinsCount').textContent==='5');
 if(await p.locator('#spotNameInput').inputValue()!=='')throw Error('Canceled draft reappeared');
 await snap('28 Cloud update after draft cancelled');
 // A stale save remains recoverable locally in this simulated backend conflict.
 await click('#closeAccountPopoverBtn');await click('#toggleSidebarBtn');await click('#savedViewTrigger');await click('[data-saved-view=countries]');await click('[data-sidebar-open-country="Japan"]');
 await click('[data-spot-card="qa-tokyo"] [data-card-actions] summary');await click('[data-edit-spot="qa-tokyo"]');
 if(!(await p.locator('#spotNotesInput').isVisible()))await click('#addNotesDetails summary');
 await p.locator('#spotNotesInput').fill('QA conflicting edit retained');
 await p.evaluate(()=>window.__qaConflict=true);
 await click('#saveSpotSubmitBtn');
 await p.waitForFunction(()=>document.querySelector('[data-status]').textContent.includes('Another device changed your map'),{},{timeout:5000});
 const pending=await p.evaluate(()=>JSON.parse(localStorage.getItem('placesplus.cloud.pending.qa-me')));
 if(!pending||pending.data.countries.Japan.spots.find(s=>s.id==='qa-tokyo').notes!=='QA conflicting edit retained'||pending.data.countries.Japan.spots.find(s=>s.id==='qa-tokyo').photos.length!==2||Object.values(pending.data.countries).reduce((n,c)=>n+c.spots.length,0)!==5)throw Error('Cloud conflict did not preserve local edit and existing records');
 await snap('29 Cloud conflict retained changes');

}

if(accessibility.length)fs.writeFileSync(path.join(out,'signed-accessibility.json'),JSON.stringify(accessibility,null,2));
fs.writeFileSync(path.join(out,'signed-shots.json'),JSON.stringify({errors,shots},null,2));console.log(JSON.stringify({shots:shots.length,errors}));await b.close();if(accessibility.some(row=>row.violations.length))throw Error('Automated accessibility violations; see audit JSON');
})().catch(e=>{console.error(e);process.exit(1)});
