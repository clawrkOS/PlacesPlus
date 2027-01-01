const fs=require('fs'),path=require('path'),{feature}=require('topojson-client'),{chromium:pw}=require('playwright');
const root=path.resolve(__dirname,'../..'), out=process.env.ARTBOARD_OUT||path.join(root,'qa-artboard');
fs.mkdirSync(out,{recursive:true});
const n=process.env.QA_NODE_MODULES||path.join(root,'node_modules'),atlas=require('world-atlas/countries-110m.json'),world=feature(atlas,atlas.objects.countries);
const fixturePhoto=(color,label)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420"><rect width="600" height="420" fill="${color}"/><path d="M0 360L150 180 260 290 400 110 600 350V420H0Z" fill="#92a89a" opacity=".4"/><text x="300" y="390" fill="white" font-family="sans-serif" font-size="24" text-anchor="middle">${label} · QA</text></svg>`);
const fixture={countries:{Japan:{code:'JPN',status:'want',spots:[{id:'qa-tokyo',name:'Tokyo Tower',category:'sight',starred:true,lat:35.6584,lng:139.7454,notes:'Evening city views',mapsUrl:'javascript:alert(1)',tags:['#architecture','#night'],photos:[fixturePhoto('#354b64','Tokyo'),fixturePhoto('#64504a','Tower')]},{id:'qa-coffee',name:'Kiyosumi Coffee',category:'cafe',starred:false,lat:35.681,lng:139.798,notes:'Quiet coffee stop',tags:['#coffee'],photos:[]}]},France:{code:'FRA',status:'visited',spots:[{id:'qa-paris',name:'Musée d’Orsay',category:'museum',starred:false,visited:true,lat:48.86,lng:2.326,notes:'Art and design',tags:['#architecture'],photos:[fixturePhoto('#765f54','Museum')]}]},Italy:{code:'ITA',status:'want',spots:[{id:'qa-rome',name:'Colosseum',category:'sight',starred:true,lat:41.89,lng:12.49,notes:'Morning visit',tags:['#architecture'],photos:[]}]}},customCategories:[{id:'custom_12345678',label:'Towers',emoji:'🗼',keywords:['tower']}]};
if(process.env.QA_CLUSTER_ZOOM==='1')fixture.countries.Japan.spots.push({id:'qa-close',name:'Close Landmark',category:'sight',lat:35.6584,lng:139.7461,photos:[]});
const type=f=>f.endsWith('.css')?'text/css':(f.endsWith('.js')||f.endsWith('.mjs'))?'application/javascript':f.endsWith('.woff2')?'font/woff2':f.endsWith('.png')?'image/png':'text/html';
const emptyTile=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
(async()=>{
const chromium=process.env.QA_SERVERLESS_CHROME==='1'?(await import(require('url').pathToFileURL(require.resolve('@sparticuz/chromium')).href)).default:null;
const native=process.env.QA_NATIVE==='1',nativeDir=process.env.QA_MAPLIBRE_DIR||'/tmp/places-maplibre-gl';
const args=chromium?chromium.args:[];const launchArgs=native?[...args.filter(a=>!a.includes('disable-gpu')&&!a.includes('disable-webgl')&&!a.startsWith('--use-gl')&&!a.startsWith('--use-angle')),'--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']:args;
const b=await pw.launch(chromium?{executablePath:await chromium.executablePath(),args:launchArgs,headless:true}:{headless:true,args:launchArgs});
const c=await b.newContext({viewport:{width:Number(process.env.PHONE_W||390),height:Number(process.env.PHONE_H||844)},deviceScaleFactor:Number(process.env.QA_DPR||1),isMobile:Number(process.env.PHONE_W||390)<768,hasTouch:Number(process.env.PHONE_W||390)<768,reducedMotion:process.env.QA_REDUCED_MOTION==='1'?'reduce':'no-preference'});
await c.addInitScript(data=>{if(location.hostname==='placesplus.test')localStorage.setItem('places_plus_travel_data_v4',JSON.stringify(data));},fixture);
let countryLookups=0;const startupRequests=[],satelliteRequests=[];
await c.route('**/*',async r=>{
 const u=new URL(r.request().url()), p=u.pathname, h=u.hostname;
 if(process.env.QA_NATIVE_STARTUP==='1'){startupRequests.push({host:h,path:p,time:Date.now()});if(p.endsWith('/maplibre-gl.mjs')||h==='tiles.openfreemap.org')await new Promise(resolve=>setTimeout(resolve,350));}
 let f;
 if(native&&h==='placesplus.test'&&p==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(root,'index.html'),'utf8').replace("const countryStatusPane=map.createPane","window.__qaMap=map; const countryStatusPane=map.createPane")});
 if(native&&h==='unpkg.com'&&p.includes('maplibre-gl@'))return r.fulfill({path:path.join(nativeDir,p.split('/').pop()),contentType:type(p),headers:{'access-control-allow-origin':'*'}});
 if(native&&h==='tiles.openfreemap.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#eeeeee'}}]})});
 if(h==='nominatim.openstreetmap.org'&&p.includes('/search')&&u.searchParams.get('q')==='Tokyo Tower, Japan')countryLookups++;
 if(h==='placesplus.test')f=path.join(root,p==='/'?'index.html':p.slice(1));
 else if(h==='unpkg.com')f=path.join(n,p.replace(/@\d+(?:\.\d+)+/,'').slice(1));
 if((process.env.QA_REGION==='1'||process.env.QA_HOVER==='1')&&h==='unpkg.com'&&p.endsWith('/leaflet.js')&&f&&fs.existsSync(f))return r.fulfill({contentType:'application/javascript',body:fs.readFileSync(f,'utf8')+'\n;(()=>{const orig=L.map;L.map=(...args)=>window.__qaMap=orig(...args);})();'});

 else if(h==='cdnjs.cloudflare.com'){
   if(p.includes('/font-awesome/')) f=path.join(n,'@fortawesome/fontawesome-free',p.includes('/webfonts/')?'webfonts/'+p.split('/').pop():'css/all.min.css');
   else if(p.includes('/lz-string/'))f=path.join(n,'lz-string/libs/lz-string.min.js');
   else if(p.includes('/html2canvas/'))f=path.join(n,'html2canvas/dist/html2canvas.min.js');
 }else if(h==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:[400,500,600,700].map(w=>`@font-face{font-family:Inter;font-style:normal;font-weight:${w};src:url('https://fonts.gstatic.com/test-inter-${w}.woff2') format('woff2')}`).join('')});
 else if(h==='fonts.gstatic.com')f=path.join(n,'@fontsource/inter/files/inter-latin-'+p.match(/(\d+)\.woff2/)?.[1]+'-normal.woff2');
 else if(h==='raw.githubusercontent.com')return r.fulfill({contentType:'application/json',body:process.env.QA_RAW_WORLD?fs.readFileSync(process.env.QA_RAW_WORLD,'utf8'):JSON.stringify(world),headers:{'access-control-allow-origin':'*'}});
 else if(h==='nominatim.openstreetmap.org'&&p.includes('/reverse')&&u.searchParams.get('polygon_geojson')==='1'){
 const isTown=Number(u.searchParams.get('zoom'))===12;
 const second=Number(u.searchParams.get('lat'))>36.18;
 const name=isTown?(second?'Suzaka':'Matsumoto'):(second?'Gunma':'Nagano');
 const result={name,addresstype:isTown?'city':'state',address:{country:'Japan',country_code:'jp',state:isTown?'Nagano':name,...(isTown?{city:name}:{})},geojson:{type:'Polygon',coordinates:[[[138.05,36.05],[138.4,36.05],[138.4,36.35],[138.05,36.35],[138.05,36.05]]]}};
 return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(result)});
 }
 else if(h==='nominatim.openstreetmap.org'&&p.includes('/reverse'))return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({name:'QA map point',address:{country:'Japan',country_code:'jp'}})});
 else if(h==='nominatim.openstreetmap.org'&&/colosseum/i.test(u.searchParams.get('q')||'')){
 const base={name:'Colosseum',display_name:'Colosseum, Rome, Lazio, Italy',address:{country:'Italy',country_code:'it',city:'Rome',state:'Lazio'},osm_type:'way'};
 return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify([{...base,osm_id:1,lat:'41.8902',lon:'12.4922',class:'highway',type:'pedestrian',addresstype:'road'},{...base,osm_id:2,lat:'41.8903',lon:'12.4923',class:'historic',type:'archaeological_site',addresstype:'historic'}])});
 }
 else if(h==='nominatim.openstreetmap.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify([{name:'Tokyo Tower',display_name:'Tokyo Tower, Minato, Tokyo, Japan',lat:'35.6584',lon:'139.7454',class:'man_made',type:'tower',addresstype:'man_made',address:{country:'Japan',country_code:'jp',state:'Tokyo'},extratags:{'man_made':'tower'}}])});
 else if(h==='api.openverse.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"results":[]}'});
 else if(process.env.QA_SATELLITE_FALLBACK==='1'&&h.includes('arcgisonline.com')){
   const z=Number(p.split('/').at(-3));satelliteRequests.push({z,blank:u.searchParams.get('blankTile')});return z>=15?r.fulfill({status:404,body:'Missing tile',headers:{'access-control-allow-origin':'*'}}):r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAIAAADTED8xAAACv0lEQVR4nO3TQQEAEADAQCQRTSSRxfDYXYJ9Nvc9A6rW7wD4yQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSDMAaQYgzQCkGYA0A5BmANIMQJoBSHtruwMQHm7fiwAAAABJRU5ErkJggg==','base64'),headers:{'access-control-allow-origin':'*'}});
 }
 else if(h==='tile.openstreetmap.org'||h.includes('cartocdn.com')||h.includes('arcgisonline.com'))return r.fulfill({contentType:'image/png',body:emptyTile});
 else if(h==='cdn.jsdelivr.net'&&p.includes('supabase-js'))return r.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:`const data=${JSON.stringify(fixture)};const user={id:'qa-me',email:'qa@fixture.invalid',username:'qa_owner',display_name:'QA owner'};function query(table){const q={select:()=>q,eq:()=>q,neq:()=>q,order:()=>q,maybeSingle:async()=>({data:table==='profiles'?user:table==='travel_data'?{data,revision:1}:null,error:null}),then(resolve){return Promise.resolve({data:[],error:null}).then(resolve)}};return q}export const createClient=()=>({auth:{getSession:async()=>({data:{session:${process.env.QA_GUEST==='1'?'null':'{user}'}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:query,rpc:async()=>({data:false,error:null})});`});
 if(f&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f,contentType:type(f),headers:{'access-control-allow-origin':'*'}});
 return r.abort();
});
const p=await c.newPage(),errors=[],shots=[],accessibility=[];p.on('pageerror',e=>{errors.push(e.message);if(process.env.QA_DIAG==='1')console.log('PAGE ERROR',e.message)});if(process.env.QA_DIAG==='1')p.on('console',m=>{if(['warning','error'].includes(m.type()))console.log('CONSOLE',m.text().slice(0,450))});
async function snap(label){await p.waitForTimeout(400);
if(process.env.AXE_AUDIT==='1' && /^(01 |02 |04 |06 |11a |11b |11d |13 |15 |16 |17 )/.test(label)){
 if(!(await p.evaluate(()=>!!window.axe)))await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
 const report=await p.evaluate(async()=>await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
 accessibility.push({label,violations:report.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))});
}
const file=label.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.png';await p.screenshot({path:path.join(out,file)});shots.push({label,file});}
await p.goto(native?'http://placesplus.test/':'http://placesplus.test/?mapEngine=leaflet',{waitUntil:'domcontentloaded'});await p.waitForSelector('.leaflet-container',{state:'attached'});if(native){await p.waitForSelector('[data-map-engine=maplibre]',{state:'attached',timeout:8000});if(process.env.QA_GUEST!=='1')await p.waitForFunction(()=>__qaMap.gl.isStyleLoaded()&&__qaMap.geoLayers.size>0,{},{timeout:15000}).catch(async e=>{if(process.env.QA_DIAG==='1')console.log(await p.evaluate(()=>({loaded:__qaMap.gl.isStyleLoaded(),geo:__qaMap.geoLayers.size,classes:document.body.className,status:document.querySelector('[data-status]')?.textContent,style:__qaMap.gl.getStyle()?.layers?.map(l=>l.id)})));throw e});}await p.waitForTimeout(700);await snap('01 Map and pins');
if(process.env.QA_CLUSTER_ZOOM==='1'){
 await p.evaluate(()=>__qaMap.setView([35.6584,139.74575],14,{animate:false}));await p.waitForTimeout(250);
 const result=await p.evaluate(async()=>{
  const map=__qaMap,group=[...map.layers].find(l=>l.markers instanceof Set),a=[...group.markers].find(m=>m.options.title==='Tokyo Tower'),b=[...group.markers].find(m=>m.options.title==='Close Landmark');
  if(!a||!b)throw Error('Missing cluster fixtures');
  const snapshot=()=>({distance:map.latLngToContainerPoint(a.coords).distanceTo(map.latLngToContainerPoint(b.coords)),a:group.visible.has(a),b:group.visible.has(b),cluster:[...group.clusterMarkers.values()].some(m=>m.options.title==='2 saved places')});
  const initial=snapshot(),bubble=[...group.clusterMarkers.values()].find(m=>m.options.title==='2 saved places');
  if(initial.a||initial.b||!initial.cluster)throw Error('Nearby pins not grouped '+JSON.stringify(initial));
  map.gl.panBy([30,0],{duration:0});if(![...group.clusterMarkers.values()].includes(bubble))throw Error('Unchanged cluster was recreated on pan');
  let frames=0,violations=[];const verify=()=>{const t=snapshot();frames++;if(t.distance<41.8&&(t.a||t.b)||t.distance>42.2&&(!t.a||!t.b))violations.push(t);};
  map.on('zoom',verify);
  for(const z of [18,14,18,14]){await new Promise(resolve=>{map.gl.once('moveend',resolve);map.gl.easeTo({zoom:z-1,center:[139.74575,35.6584],duration:350});});verify();}
  map.off('zoom',verify);if(violations.length)throw Error('Cluster inconsistency '+JSON.stringify(violations.slice(0,6)));
  return {initial,frames,final:snapshot()};
 });await snap('02 Stable clustered pins');if(errors.length)throw Error(errors.join('; '));console.log('PASS: distance-based clusters across zoom frames '+JSON.stringify(result));await b.close();return;
}
if(process.env.QA_PIN_PALETTE==='1'){
 const check=async loc=>{const colors=await loc.evaluate(el=>{
 const disc=el.querySelector('.place-pin-disc'),shape=el.querySelector('.place-pin-silhouette path'),badge=el.querySelector('.place-pin-star,.place-pin-visit');
 const d=getComputedStyle(disc),t=getComputedStyle(shape),b=badge&&getComputedStyle(badge);
 return {body:t.fill,rim:t.stroke,glyph:d.color,badge:b?.backgroundColor};
 });const neutral=c=>{const n=c?.match(/\d+/g)?.map(Number);return n&&n[0]===n[1]&&n[1]===n[2]};
 for(const [key,value] of Object.entries(colors))if(value&&!neutral(value))throw Error('Colored pin chrome '+JSON.stringify(colors));
 if(colors.glyph!=='rgb(228, 228, 228)')throw Error('Pin glyph is not light gray');
 return colors;};
 await p.evaluate(()=>__qaMap.setView([35.6584,139.7454],14,{animate:false}));await p.waitForTimeout(350);
 const pin=p.locator('.places-gl-pin[aria-label="Tokyo Tower"]');await pin.waitFor({state:'visible'});
 const base=await check(pin);
 if(Number(process.env.PHONE_W||390)>=768){await pin.hover();await p.waitForTimeout(180);const hover=await check(pin);if(base.rim===hover.rim)throw Error('Hover has no rim feedback');}
 await snap('02 Neutral pin and favorite badge');
 await p.evaluate(()=>__qaMap.setView([48.86,2.326],14,{animate:false}));await p.waitForTimeout(350);
 const visited=p.locator('.place-pin-visited').locator('..');await visited.first().waitFor({state:'visible'});await check(visited.first());await snap('03 Neutral visited pin');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: neutral continuous pin silhouette, rim and badges; light-gray category glyph '+JSON.stringify(base));await b.close();return;
}
if(process.env.QA_FAVORITE_BADGE==='1'){
 await p.evaluate(()=>__qaMap.setView([35.6584,139.7454],14,{animate:false}));await p.waitForTimeout(300);const pin=p.locator('.places-gl-pin[aria-label="Tokyo Tower"]');await pin.waitFor({state:'visible'});const badge=await pin.locator('.place-pin-star').evaluate(el=>{const b=el.getBoundingClientRect(),v=el.querySelector('svg').getBoundingClientRect(),d=el.parentElement.querySelector('.place-pin-disc').getBoundingClientRect();return {width:b.width,height:b.height,offsetX:(b.left+b.right-v.left-v.right)/2,offsetY:(b.top+b.bottom-v.top-v.bottom)/2,radius:getComputedStyle(el).borderRadius,edgeDistance:Math.hypot((b.left+b.right-d.left-d.right)/2,(b.top+b.bottom-d.top-d.bottom)/2),discRadius:d.width/2}});
 if(Math.abs(badge.width-badge.height)>.2||Math.abs(badge.offsetX)>.5||Math.abs(badge.offsetY)>.5||badge.radius!=='50%'||Math.abs(badge.edgeDistance-badge.discRadius)>2)throw Error('Favorite badge geometry '+JSON.stringify(badge));
 await pin.click();await p.locator('.places-gl-popup .spot-popup-card').waitFor({state:'visible'});const maps=p.locator('.places-gl-popup a').filter({hasText:'Open in Maps'});if(await maps.getAttribute('target')==='_blank')throw Error('Maps still opens new tab');
 await snap('02 Favorite pin badge and direct Maps link');if(errors.length)throw Error(errors.join('; '));console.log('PASS: circular, centered star bracket and direct same-tab Maps link '+JSON.stringify(badge));await b.close();return;
}
if(process.env.QA_ALL_RAILS==='1'){
 const results=[];
 for(const width of [1920,1280,1024,820]){
 await p.setViewportSize({width,height:800});await p.waitForTimeout(320);
 const rail=await p.evaluate(()=>({left:document.getElementById('brandLogoCapsule').getBoundingClientRect().left,right:document.getElementById('topCountrySearchWrapper').getBoundingClientRect().right,top:document.getElementById('brandLogoCapsule').getBoundingClientRect().bottom+8}));
 for(const [id,open,close] of [['bucketListSidebar','#toggleSidebarBtn','#closeSidebarMobileBtn'],['settingsPopover','#toggleSettingsBtn','#closeSettingsPopoverBtn'],['accountPopover','#toggleAccountBtn','#closeAccountPopoverBtn']]){
 if(id!=='bucketListSidebar')await p.locator('#brandLogoCapsule').click();await p.locator(open).click();await p.waitForTimeout(350);
 const r=await p.locator('#'+id).evaluate(el=>{const x=el.getBoundingClientRect();return{left:x.left,right:x.right,top:x.top}});if(Object.keys(rail).some(k=>Math.abs(r[k]-rail[k])>1))throw Error(id+' rail mismatch '+JSON.stringify({rail,r}));results.push({width,id,r});await p.locator(close).click();await p.waitForTimeout(330);
 }
 }
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: shared desktop panel rails at 4 widths '+JSON.stringify(results));await b.close();return;
}
if(process.env.QA_FULL_PHONE_PAGES==='1'){
 const wait=()=>p.waitForTimeout(350);
 const dims=async(id)=>{await wait();const r=await p.evaluate(id=>{const panel=document.getElementById(id),b=panel.getBoundingClientRect(),dock=document.getElementById('unifiedTopLeftDock').getBoundingClientRect(),style=getComputedStyle(panel);return{width:innerWidth,height:innerHeight,left:b.left,right:innerWidth-b.right,top:b.top,bottom:innerHeight-b.bottom,panelHeight:b.height,dockBottom:dock.bottom,topRule:parseFloat(style.top),bottomRule:parseFloat(style.bottom),leftRule:parseFloat(style.left),rightRule:parseFloat(style.right)}},id);if(Math.abs(r.top-r.topRule)>1||Math.abs(r.bottom-r.bottomRule)>1||Math.abs(r.left-r.leftRule)>1||Math.abs(r.right-r.rightRule)>1||r.panelHeight<r.height*.90)throw Error('Phone page not full available screen: '+JSON.stringify(r));return r;};
 const results=[];
 for(const [width,height] of [[390,844],[320,568]]){
 await p.setViewportSize({width,height});await wait();
 const capsule=await p.locator('#brandLogoCapsule').evaluate(el=>({height:el.getBoundingClientRect().height,radius:parseFloat(getComputedStyle(el).borderTopLeftRadius)}));if(Math.abs(capsule.height/2-capsule.radius)>0.25)throw Error('Elliptical brand cap '+JSON.stringify(capsule));
 await p.locator('#toggleSidebarBtn').click();results.push(await dims('bucketListSidebar'));await p.locator('#closeSidebarMobileBtn').click();await wait();
 await p.locator('#brandLogoCapsule').click();await p.locator('#toggleSettingsBtn').click();results.push(await dims('settingsPopover'));await p.locator('#closeSettingsPopoverBtn').click();await wait();
 await p.locator('#brandLogoCapsule').click();await p.locator('#toggleAccountBtn').click();results.push(await dims('accountPopover'));await p.locator('#closeAccountPopoverBtn').click();await wait();
 }
 console.log('PASS: full available safe-area height for all phone pages '+JSON.stringify(results));await b.close();return;
}
if(process.env.QA_MOBILE_CREDITS_LAYOUT==='1'){
 const button=p.locator('#mapCreditsShortcut');
 for(const width of [390,320]){await p.setViewportSize({width,height:844});await p.waitForTimeout(250);await button.waitFor({state:'visible'});const overlap=await p.evaluate(()=>{const icon=document.querySelector('#mapCreditsShortcut').getBoundingClientRect();return ['unifiedTopLeftDock','mobileInspectorTrigger'].some(id=>{const el=document.getElementById(id),r=el.getBoundingClientRect();return getComputedStyle(el).visibility==='visible'&&icon.left<r.right&&icon.right>r.left&&icon.top<r.bottom&&icon.bottom>r.top})});if(overlap)throw Error('Icon overlaps phone toolbar');
 await p.locator('#toggleSidebarBtn').click();await button.waitFor({state:'hidden'});await p.locator('#closeSidebarMobileBtn').click();await button.waitFor({state:'visible'});
 await button.click();await button.waitFor({state:'hidden'});await p.waitForFunction(()=>document.getElementById('mapSourceDetails').open&&!document.getElementById('settingsPopover').inert);await p.locator('#closeSettingsPopoverBtn').click();await button.waitFor({state:'visible'});
 }
 console.log('PASS: phone map info never intersects toolbars or sheets at 390px and 320px.');await b.close();return;
}
if(process.env.QA_MAP_CREDITS==='1'){
 const credit=p.locator('.places-gl-credit'),button=p.getByRole('button',{name:'Map sources and credits',exact:true});
 if(await credit.isVisible())throw Error('Unexpected visible attribution strip');
 if(!(await credit.textContent()).includes('OpenStreetMap'))throw Error('Snapshot OSM credit missing');
 await button.waitFor({state:'visible'});await button.click();
 const details=p.locator('#mapSourceDetails');await p.waitForFunction(()=>document.querySelector('#mapSourceDetails').open&&!document.querySelector('#settingsPopover').inert);
 const text=await details.innerText();for(const name of ['OpenStreetMap','OpenFreeMap','OpenMapTiles','Esri World Imagery','Powered by Esri'])if(!text.includes(name))throw Error('Credit missing '+name);
 await p.locator('[data-map-style=satellite]').click();await p.waitForFunction(()=>__qaMap.theme==='satellite'&&__qaMap.gl.isStyleLoaded());
 if(await credit.isVisible())throw Error('Persistent credit bar returned after theme switch');
 if(errors.length)throw Error(errors.join('; '));
 console.log('PASS: direct shortcut opens all map credits in settings; satellite switch stays compact.');await b.close();return;
}
if(process.env.QA_SATELLITE_FALLBACK==='1'){
 if(!native)throw Error('Native engine expected');
 await p.evaluate(()=>__qaMap.setView([35.7,139.7],13));await p.locator('#brandLogoCapsule').click();await p.locator('#toggleSettingsBtn').click();await p.locator('[data-map-style=satellite]').click();
 await p.waitForFunction(()=>__qaMap.theme==='satellite'&&__qaMap.gl.loaded(),{},{timeout:10000});
 const sample=()=>p.evaluate(async()=>{const data=await __qaMap.captureCanvas();const img=new Image();img.src=data;await img.decode();const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const c=canvas.getContext('2d');c.drawImage(img,0,0);return [...c.getImageData(Math.floor(img.width/2),Math.floor(img.height/2),1,1).data]});
 const base=await sample();
 await p.evaluate(()=>__qaMap.setView([35.7,139.7],19));await p.waitForTimeout(1800);const zoomed=await sample();
 if(!satelliteRequests.some(r=>r.z>=15)||satelliteRequests.some(r=>r.blank!=='false'))throw Error('Expected missing requests with blankTile=false '+JSON.stringify(satelliteRequests));
 const color=a=>a[1]>110&&a[1]>a[0]*2&&a[2]>65;
 if(!color(base)||!color(zoomed))throw Error('Parent imagery disappeared: '+JSON.stringify({base,zoomed,requests:satelliteRequests}));
 if(errors.length)throw Error(errors.join('; '));
 console.log('PASS: missing high-resolution imagery preserves visible parent tiles at max zoom; '+JSON.stringify({base,zoomed}));await b.close();return;
}
if(process.env.QA_NATIVE_STARTUP==='1'){
 const engine=startupRequests.find(r=>r.path.endsWith('/maplibre-gl.mjs')),style=startupRequests.find(r=>r.host==='tiles.openfreemap.org'),countries=startupRequests.find(r=>r.host==='raw.githubusercontent.com');
 if(!engine||!style||!countries||Math.abs(engine.time-style.time)>300)throw Error('Engine and style requests did not overlap '+JSON.stringify({engine,style,countries}));
 if(countries.time<Math.max(engine.time,style.time)+300)throw Error('Country geometry requested before basemap startup');
 if(startupRequests.some(r=>/html2canvas|lz-string/.test(r.path)))throw Error('Optional libraries blocked map boot');
 const group=await p.evaluate(()=>{const g=[...__qaMap.geoLayers][0];return [{source:__qaMap.gl.getStyle().sources[g.id].maxzoom,layer:__qaMap.gl.getLayer(g.fillId).maxzoom},__qaMap.getZoom()]});
 if(group[0].source!==7||group[0].layer!==7)throw Error('Country geometry not bounded to country zoom');
 if(errors.length)throw Error(errors.join('; '));
 console.log('PASS: engine and style requests overlap by '+(350-Math.abs(engine.time-style.time))+'ms of injected 350ms latency; boundaries follow basemap; export/import libraries deferred; country overlay limited to its visible zoom range.');await b.close();return;
}
if(process.env.QA_THEME_STABLE==='1'){
 const result=await p.evaluate(async()=>{const m=__qaMap,g=[...m.geoLayers][0],gl=m.gl,src=gl.getSource(g.id),original=gl.setStyle.bind(gl);let rebuilds=0;
 gl.setStyle=(...a)=>{rebuilds++;return original(...a)};
 const before={lat:m.getCenter().lat,lng:m.getCenter().lng,z:m.getZoom(),paint:gl.getPaintProperty('background','background-color')};
 await m.setTheme('dark');const dark=gl.getPaintProperty('background','background-color');
 await m.setTheme('light');return{rebuilds,sourceSame:src===gl.getSource(g.id),before,after:{lat:m.getCenter().lat,lng:m.getCenter().lng,z:m.getZoom(),paint:gl.getPaintProperty('background','background-color')},dark};
 });
 if(result.rebuilds||!result.sourceSame||JSON.stringify(result.before)!==JSON.stringify(result.after)||result.dark===result.before.paint||errors.length)throw Error('Street theme reset '+JSON.stringify({result,errors}));
 console.log('PASS: light/dark paint-only switch preserves camera, country sources, and current base map '+JSON.stringify(result));await b.close();return;
}
if(process.env.QA_ZOOM_STYLE==='1'){
 const stats=await p.evaluate(async()=>{const m=__qaMap,g=[...m.geoLayers][0],gl=m.gl,original=gl.setPaintProperty.bind(gl);let writes=0,events=0;
 gl.setPaintProperty=(id,...rest)=>{if(id===g.fillId||id===g.lineId)writes++;return original(id,...rest);};
 m.on('zoom',()=>events++);m.setView([35.5,138.5],5);await new Promise(r=>setTimeout(r,150));
 writes=0;events=0;await new Promise(r=>{m.once('zoomend',r);m.flyTo([35.5,138.5],9,{duration:.7});});
 return{writes,events,fill:gl.getPaintProperty(g.fillId,'fill-opacity'),line:gl.getPaintProperty(g.lineId,'line-opacity'),fade:gl._fadeDuration};
 });
 if(stats.writes!==0||stats.events<2||stats.fill[0]!=='interpolate'||stats.line[0]!=='interpolate'||errors.length)throw Error('Zoom wrote paint each frame '+JSON.stringify({stats,errors}));
 console.log('PASS: native zoom-based country fade without per-frame paint-property writes '+JSON.stringify(stats));await b.close();return;
}
if(process.env.QA_NATIVE_WHEEL==='1'){
 if(!native)throw Error('Native engine expected');
 const zoom=()=>p.evaluate(()=>__qaMap.getZoom());
 const wheel=async()=>{await p.evaluate(()=>__qaMap.setView([36.15,138.2],6));await p.waitForTimeout(300);await p.mouse.move(800,450);const start=await zoom();for(let i=0;i<3;i++){await p.mouse.wheel(0,-120);await p.waitForTimeout(100);}await p.waitForTimeout(850);return (await zoom())-start;};
 const tuned=await wheel();await p.evaluate(()=>__qaMap.gl.scrollZoom.setWheelZoomRate(1/450));const standard=await wheel();
 if(!(tuned>standard*1.2))throw Error('Wheel gain too weak: '+tuned+' vs '+standard);
 if(errors.length)throw Error(errors.join('; '));
 console.log('PASS: mouse wheel zoom gain '+tuned.toFixed(3)+' vs '+standard.toFixed(3)+' zoom levels; '+(tuned/standard).toFixed(2)+'x');await b.close();return;
}
if(process.env.QA_NATIVE_PERFORMANCE==='1'){
 if(!native)throw Error('Native engine expected');
 const initial=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
 await p.evaluate(()=>{window.__events=[];new PerformanceObserver(list=>{for(const e of list.getEntries())if(e.interactionId)window.__events.push({name:e.name,duration:e.duration,inputDelay:e.processingStart-e.startTime,target:e.target?.id})}).observe({type:'event',durationThreshold:16});const group=[...__qaMap.geoLayers][0],src=__qaMap.gl.getSource(group.id);window.__geoWrites=0;const setData=src.setData.bind(src);src.setData=(...a)=>{window.__geoWrites++;return setData(...a)};});
 await p.evaluate(()=>__qaMap.setView([36.15,138.2],6,{animate:false}));await p.waitForTimeout(350);
 const pos=await p.evaluate(()=>[__qaMap.latLngToContainerPoint([36.15,138.2]),__qaMap.latLngToContainerPoint([37,125])].map(q=>[q.x,q.y]));
 for(let i=0;i<4;i++){await p.mouse.move(...pos[0]);await p.waitForTimeout(130);await p.mouse.move(...pos[1]);await p.waitForTimeout(130);}
 await p.locator('#toggleSidebarBtn').click();await p.mouse.move(800,420);await p.waitForTimeout(350);
 const surfaces=()=>p.evaluate(()=>Object.fromEntries(['brandLogoCapsule','toggleSidebarBtn','bucketListSidebar'].map(id=>{const c=getComputedStyle(document.getElementById(id));return [id,[c.backgroundColor,c.backdropFilter]]})));
 const rest=await surfaces();await p.evaluate(()=>__qaMap.gl.easeTo({zoom:6.5,duration:600}));await p.waitForTimeout(150);const moving=await surfaces();await p.waitForTimeout(650);const settled=await surfaces();
 if(JSON.stringify(rest)!==JSON.stringify(moving)||JSON.stringify(rest)!==JSON.stringify(settled))throw Error('Surface changed during map motion');
 if(await p.evaluate(()=>window.__geoWrites)>0)throw Error('Country interaction rebuilt GeoJSON');
 await p.locator('#toggleSidebarBtn').click();await p.locator('#brandLogoCapsule').click();await p.locator('#toggleSettingsBtn').click();await p.locator('[data-map-style=dark]').click();await p.waitForFunction(()=>__qaMap.theme==='dark'&&__qaMap.gl.isStyleLoaded());await p.waitForTimeout(500);
 if(await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==initial)throw Error('Stored data changed');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: no GeoJSON rebuilds during hover, toolbar and drawer surfaces constant during camera motion. Timings: '+JSON.stringify(await p.evaluate(()=>window.__events)));await b.close();return;
}
if(process.env.QA_NATIVE_POPUP==='1'){
 if(!native)throw Error('Native engine expected');
 const initial=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
 await p.evaluate(()=>__qaMap.setView([35.6584,139.7454],14,{animate:false}));
 await p.locator('.places-gl-pin[aria-label="Tokyo Tower"]').waitFor({state:'visible',timeout:3000});
 const pin=p.locator('.places-gl-pin[aria-label="Tokyo Tower"]'),pop=p.locator('.places-gl-popup');
 const preview=p.locator('.places-gl-hover-preview');
 if(Number(process.env.PHONE_W||390)>=768){
  await pin.hover();await p.waitForTimeout(200);if(await preview.count())throw Error('Hover preview appeared prematurely');
  await preview.waitFor({state:'visible',timeout:2000});if(!(await preview.innerText()).includes('Tokyo Tower'))throw Error('Wrong hover preview');
  await snap('01 Delayed hover preview');await p.mouse.move(45,p.viewportSize().height-45);await preview.waitFor({state:'detached'});
  await pin.hover();await p.waitForTimeout(100);await p.mouse.move(45,p.viewportSize().height-45);await p.waitForTimeout(900);if(await preview.count())throw Error('Stale hover preview');
  await pin.hover();await preview.waitFor({state:'visible',timeout:2000});
 }else{if(await preview.count())throw Error('Preview on touch');}
 await pin.click();if(await preview.count())throw Error('Hover preview remained after clicking pin');await pop.locator('.spot-popup-card').waitFor({state:'visible'});
 await p.waitForFunction(()=>!__qaMap.gl.isMoving()&&document.querySelector('.places-gl-popup .maplibregl-popup-content')?.getBoundingClientRect().top>=75);
 const geometry=await p.evaluate(()=>{const pin=document.querySelector('.places-gl-pin[aria-label="Tokyo Tower"]').getBoundingClientRect(),pop=document.querySelector('.places-gl-popup .maplibregl-popup-content').getBoundingClientRect();return {gap:pin.top-pop.bottom,popTop:pop.top,pinBottom:pin.bottom,h:innerHeight,center:Math.abs((pin.left+pin.right-pop.left-pop.right)/2)}});
 if(geometry.gap<5||geometry.popTop<75||geometry.pinBottom>geometry.h||geometry.center>2)throw Error('Popup geometry '+JSON.stringify(geometry));
 if(await pop.locator('.maplibregl-popup-close-button').count()||await pin.getAttribute('aria-expanded')!=='true')throw Error('Unexpected close control/state');
 await snap('02 Native place popup');
 if(!await pop.innerText().then(x=>x.includes('Tokyo Tower')))throw Error('Wrong native popup');
 await pin.click();await pop.waitFor({state:'detached'});if(await pin.getAttribute('aria-expanded')!=='false')throw Error('Pin did not collapse');
 await pin.press('Enter');await pop.waitFor({state:'visible'});await pin.press('Escape');await pop.waitFor({state:'detached'});
 await pin.click();await pop.waitFor({state:'visible'});await p.waitForFunction(()=>!__qaMap.gl.isMoving());await p.locator('#worldMap').click({position:{x:35,y:p.viewportSize().height-40}});await pop.waitFor({state:'detached'});
 await p.locator('#brandLogoCapsule').click();await p.locator('#toggleSettingsBtn').click();await p.locator('[data-map-style=dark]').click();
 await p.waitForFunction(()=>__qaMap.theme==='dark'&&__qaMap.gl.isStyleLoaded());
 if(await p.locator('.places-gl-pin[aria-label="Tokyo Tower"]').count()!==1)throw Error('Style update lost saved pin');
 if(await p.evaluate(()=>[...__qaMap.geoLayers].some(g=>!__qaMap.gl.getSource(g.id))))throw Error('Theme lost country overlay');
 if(await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==initial)throw Error('Native renderer altered stored places');
 if(errors.length)throw Error(errors.join('; '));
 console.log('PASS: native saved marker, popup, overlay and theme switch; no stored-place changes.');await b.close();return;
}
if(process.env.QA_SAVED_RAIL==='1'){
 const desktop=Number(process.env.PHONE_W||390)>=768;
 await p.locator('#toggleSidebarBtn').click();await p.waitForTimeout(350);
 const rects=()=>p.evaluate(()=>Object.fromEntries(['unifiedTopLeftDock','brandLogoCapsule','toggleSidebarBtn','topCountrySearchWrapper','bucketListSidebar'].map(id=>{const e=document.getElementById(id),r=e.getBoundingClientRect();return [id,{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width}]})));
 const a=await rects(),d=a.bucketListSidebar;
 if(desktop&&(Math.abs(d.left-a.brandLogoCapsule.left)>1||Math.abs(d.right-a.topCountrySearchWrapper.right)>1||Math.abs(d.top-a.brandLogoCapsule.bottom-8)>1))throw Error('Desktop rail not aligned: '+JSON.stringify(a));
 if(!desktop&&(d.left<0||d.right>Number(process.env.PHONE_W||390)))throw Error('Phone drawer overflows');
 if(!desktop){
  const gaps=[a.toggleSidebarBtn.left-a.brandLogoCapsule.right,a.topCountrySearchWrapper.left-a.toggleSidebarBtn.right];
  if(Math.abs(gaps[0]-gaps[1])>1||gaps[0]<3)throw Error('Phone toolbar gaps uneven '+JSON.stringify(a));
  const delta=await p.evaluate(()=>{const b=document.getElementById('brandLogoCapsule').getBoundingClientRect(),c=document.querySelector('#brandLogoCapsule .brand-menu-chevron').getBoundingClientRect();return (b.top+b.bottom-c.top-c.bottom)/2;});
  if(Math.abs(delta)>1)throw Error('Brand chevron not vertically centered');
 }
 await snap('02 Aligned saved rail');
 if(desktop){
  await p.locator('#topCountrySearchTriggerBtn').click();await p.waitForTimeout(350);
  await p.locator('#topCountrySearchClearBtn').click();await p.waitForTimeout(350);
  await p.locator('#toggleSidebarBtn').click();await p.waitForTimeout(350);
  const r=await rects();if(Math.abs(r.bucketListSidebar.right-r.topCountrySearchWrapper.right)>1)throw Error('Rail shifted after search');
 }
 if(errors.length)throw Error(errors.join(';'));
 console.log('PASS: '+JSON.stringify(a));await b.close();return;
}
if(process.env.QA_PIN_STROKES_ONLY==='1'){
 const rims=await p.locator('.place-pin-silhouette path,.place-cluster').evaluateAll(els=>els.map(el=>({className:el.className,border:el.tagName.toLowerCase()==='path'?getComputedStyle(el).strokeWidth:getComputedStyle(el).borderTopWidth})));
 if(!rims.length)throw Error('No pin rims visible');
 if(Number(process.env.PHONE_W||390)>=768&&Number(process.env.QA_DPR||1)<1.5&&rims.some(r=>r.border!=='2px'))throw Error('Desktop rim still rounds down');
 console.log(JSON.stringify({dpr:Number(process.env.QA_DPR||1),rims,errors}));await b.close();return;
}
if(process.env.QA_HOVER==='1'){
 await p.evaluate(()=>__qaMap.setView([36.15,138.2],7,{animate:false}));
 await p.waitForTimeout(250);
 const pos=await p.evaluate(()=>[__qaMap.latLngToContainerPoint([36.15,138.2]),__qaMap.latLngToContainerPoint([36.7,138.1])].map(p=>[p.x,p.y]));
 const isDesktop=Number(process.env.PHONE_W||390)>=768;
 await p.mouse.move(...pos[0]);
 if(isDesktop){
  await p.waitForFunction(()=>document.getElementById('countryHoverLabel').classList.contains('is-visible'),{},{timeout:3000});
  if(await p.locator('#countryHoverLabel span').textContent()!=='Japan')throw Error('Wrong hover label');
  await p.waitForTimeout(180);
  const ty=()=>p.locator('#countryHoverLabel').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m42);
  const before=await ty();
  await p.mouse.move(...pos[1]);
  const immediate=await ty();
  await p.waitForTimeout(260);
  const after=await ty(),target=pos[1][1]-14;
  if(Math.abs(before-after)<10||Math.abs(after-target)>1.1||Math.abs(immediate-target)<0.5)throw Error('Tooltip does not glide and settle');
  const horizontal=await p.evaluate(()=>[__qaMap.latLngToContainerPoint([36.15,138.0]),__qaMap.latLngToContainerPoint([36.15,138.7])].map(p=>[p.x,p.y]));
  const angle=()=>p.locator('#countryHoverLabel span').evaluate(el=>Math.atan2(new DOMMatrix(getComputedStyle(el).transform).b,new DOMMatrix(getComputedStyle(el).transform).a)*180/Math.PI);
  await p.mouse.move(...horizontal[0]);await p.waitForTimeout(240);
  await p.mouse.move(...horizontal[1]);await p.waitForTimeout(35);
  const right=await angle();
  await p.mouse.move(...horizontal[0]);await p.waitForTimeout(70);
  const left=await angle();
  await p.waitForTimeout(330);
  if(right<0.25||left> -0.2||Math.abs(await angle())>0.2)throw Error('Label tilt failed: '+right+' '+left);
  await snap('01a Smooth country tooltip');
  await p.evaluate(()=>__qaMap.setView([36.15,138.2],10,{animate:false}));
  await p.waitForTimeout(180);
  if(await p.locator('#countryHoverLabel').evaluate(el=>el.classList.contains('is-visible')))throw Error('Country tooltip remains visible at local zoom');
 }else if(await p.locator('#countryHoverLabel').evaluate(el=>getComputedStyle(el).display)!=='none')throw Error('Touch tooltip visible');
 if(errors.length)throw Error(errors.join('; '));
 console.log('PASS: '+(isDesktop?'desktop label glides then settles, hides at local zoom':'no mobile pointer-follow label'));await b.close();return;
}
if(process.env.QA_REGION==='1'){
 const beforeData=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
 await p.evaluate(()=>__qaMap.setView([36.15,138.2],6,{animate:false}));
 await p.waitForTimeout(350);
 const countryPoint=await p.evaluate(()=>{const pt=__qaMap.latLngToContainerPoint([36.15,138.2]);return [pt.x,pt.y]});
 await p.mouse.click(...countryPoint);
 await p.waitForFunction(()=>document.getElementById('inspectorCountryName').textContent==='Japan'&&!document.getElementById('countryInspectorDrawer').classList.contains('is-minimized'),{},{timeout:4000});
 if(await p.evaluate(()=>__qaMap.getZoom())!==6)throw Error('Country click zoomed automatically');
 await p.locator('#closeInspectorBtn').click();await p.waitForTimeout(350);
 await p.mouse.click(...countryPoint);
 await p.waitForFunction(()=>!document.getElementById('countryInspectorDrawer').classList.contains('is-minimized'),{},{timeout:4000});
 if(await p.evaluate(()=>__qaMap.getZoom())!==6)throw Error('Repeated country click zoomed');
 await p.locator('#closeInspectorBtn').click();await p.waitForTimeout(350);
 const faded=await p.locator('.country-status-overlay').evaluate(el=>parseFloat(getComputedStyle(el).opacity));
 if(!(faded>0&&faded<1))throw Error('Country overlay did not fade at regional scale');
 await p.evaluate(()=>__qaMap.setView([36.15,138.2],10,{animate:false}));
 await p.waitForTimeout(350);
 if(await p.locator('.country-status-overlay').evaluate(el=>getComputedStyle(el).opacity)!=='0')throw Error('Country overlay still covers local map detail');
 const center=await p.evaluate(()=>{const pt=__qaMap.latLngToContainerPoint([36.15,138.2]);return [pt.x,pt.y]});
 await p.mouse.click(center[0],center[1]);
 await p.waitForFunction(()=>document.getElementById('activeRegionName').textContent==='Nagano',{},{timeout:5000});
 if(await p.evaluate(()=>__qaMap.getZoom())!==10)throw Error('Local click changed map zoom');
 if(!(await p.locator('#activeRegionDetail').textContent()).includes('Region'))throw Error('Region metadata missing');
 await snap('01a Selected local region');
 const second=await p.evaluate(()=>{const pt=__qaMap.latLngToContainerPoint([36.21,138.25]);return [pt.x,pt.y]});
 await p.mouse.click(second[0],second[1]);
 await p.waitForFunction(()=>document.getElementById('activeRegionName').textContent==='Gunma',{},{timeout:5000});
 await p.locator('#clearActiveRegionBtn').click();
 if(!(await p.locator('#activeRegionBadge').isHidden()))throw Error('Clear region did not clear badge');
 await p.mouse.click(center[0],center[1]);
 await p.waitForFunction(()=>document.getElementById('activeRegionName').textContent==='Nagano',{},{timeout:5000});
 if(await p.evaluate(()=>__qaMap.getZoom())!==10)throw Error('Repeated region selection changed zoom');
 // Town precision is only available after the user changes the scale.
 await p.evaluate(()=>__qaMap.setView([36.15,138.2],14,{animate:false}));await p.waitForTimeout(350);
 await p.mouse.click(...center);
 await p.waitForFunction(()=>document.getElementById('activeRegionName').textContent==='Matsumoto',{},{timeout:5000});
 if(!(await p.locator('#activeRegionDetail').textContent()).includes('Town'))throw Error('Town tier missing');
 await p.mouse.click(...center);
 await p.waitForFunction(()=>document.getElementById('activeRegionName').textContent==='Matsumoto',{},{timeout:5000});
 if(await p.evaluate(()=>__qaMap.getZoom())!==14)throw Error('Repeated town selection changed zoom');
 await p.evaluate(()=>__qaMap.setView([36.15,138.2],10,{animate:false}));await p.waitForTimeout(350);
 await p.mouse.click(...center);
 await p.waitForFunction(()=>document.getElementById('activeRegionName').textContent==='Nagano',{},{timeout:5000});
 const overviewZoom=await p.evaluate(()=>{let japan;__qaMap.eachLayer(l=>{if(l.feature?.properties?.name==='Japan')japan=l;});if(!japan)throw Error('Japan fixture missing');return __qaMap.getBoundsZoom(japan.getBounds(),false,L.point(innerWidth<768?[48,130]:[450,120]));});
 await p.evaluate(()=>__qaMap.setView([36.15,138.2],9,{animate:false}));
 await p.waitForTimeout(260);
 if(await p.locator('#activeRegionBadge').isHidden())throw Error('Region dismissed on minor zoom out');
 await p.evaluate(z=>__qaMap.setView([36.15,138.2],z,{animate:false}),overviewZoom);
 await p.waitForFunction(()=>document.getElementById('activeRegionBadge').hidden,{},{timeout:3000});
 if(await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==beforeData)throw Error('Selecting region changed saved data');
 await p.evaluate(()=>__qaMap.setView([24,14],3,{animate:false}));
 await p.waitForTimeout(350);
 if(await p.locator('.country-status-overlay').evaluate(el=>getComputedStyle(el).opacity)!=='1')throw Error('Overview lost country markings');
 console.log('PASS: regional fade, click preserves zoom, real polygon scope, clear, no data changes.');await b.close();return;
}
if(process.env.QA_GUEST==='1'){
 await p.locator('[data-login]').waitFor({state:'visible'});
 if(!await p.evaluate(()=>document.body.classList.contains('access-locked')&&getComputedStyle(document.getElementById('worldMap')).visibility==='hidden'))throw Error('Guest can view map');
 if(await p.locator('#closeAccountPopoverBtn').isVisible())throw Error('Guest can dismiss login gate');
 if(errors.length)throw Error(errors.join('; '));console.log('PASS: guest wall hides all map controls and preserves data.');await b.close();return;
}
if(!(await p.evaluate(()=>document.getElementById('settingsPopover').inert&&document.getElementById('accountPopover').inert&&document.getElementById('photoLightboxOverlay').inert)))throw Error('Closed panels must not be focusable');
const click=sel=>p.locator(sel).click({timeout:4000});
const inspectorTrigger=Number(process.env.PHONE_W||390)<768?'#mobileInspectorTrigger':'#topRightCountryToggleBtn';
await click('#toggleSidebarBtn');await snap('02 Saved places');await checkCredits('#bucketListSidebar');await click('#savedViewTrigger');await click('[data-saved-view=nearby]');await snap('02a Nearby saved places');if(await p.locator('.saved-discovery-row').count()!==4)throw Error('Nearby fixture missing');await click('#savedViewTrigger');await click('[data-saved-view=collections]');await snap('02b Collections');await p.locator('[data-saved-collection="tag:architecture"]').click();await snap('02c Tag collection expanded');if(await p.locator('.saved-collection-list .saved-discovery-row').count()!==3)throw Error('Collection fixture wrong');const fixtureBeforeMap=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
await click('[data-map-collection="tag:architecture"]');await p.waitForTimeout(1100);await snap('02d View collection on map');
if(await p.locator('#mapFocusLabel').textContent()!=='architecture · 3 pins')throw Error('Incorrect focused collection');
if(Number(process.env.PHONE_W||390)<768){
 if(!(await p.locator('#bucketListSidebar').getAttribute('class')).includes('drawer-minimized'))throw Error('Mobile drawer did not collapse');
}
const markerCount=()=>p.evaluate(()=>[...document.querySelectorAll('.place-pin-marker,.place-cluster-marker')].reduce((count,el)=>count+(el.classList.contains('place-cluster-marker')?Number(el.textContent.trim()):1),0));
if(await markerCount()!==3)throw Error('Collection did not isolate three saved pins');
await click('#clearMapFocusBtn');
if(!(await p.locator('#clearMapFocusBtn').isHidden())||await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==fixtureBeforeMap)throw Error('Map focus changed saved data or did not clear');
if(Number(process.env.PHONE_W||390)<768)await click('#toggleSidebarBtn');
await click('#savedViewTrigger');await click('[data-saved-view=countries]');
await click('#togglePlacesFilterPopoverBtn');await snap('03 Saved filters');
await click('[data-choice-for=filterContinentSelect]');await click('#placesChoiceMenu [data-choice-value="Asia"]');await click('[data-choice-for=filterCategorySelect]');await click('#placesChoiceMenu [data-choice-value="starred"]');if(!(await p.locator('#showFilteredMapBtn').textContent()).includes('1 pin'))throw Error('Combined continent and category filter did not narrow to one');await click('[data-choice-for=filterContinentSelect]');await click('#placesChoiceMenu [data-choice-value="all"]');await click('#showFilteredMapBtn');await p.waitForTimeout(1100);await snap('03a Filtered map pins');
if(await p.locator('#mapFocusLabel').textContent()!=='Filtered places · 2 pins'||await markerCount()!==2)throw Error('Filter did not isolate two must-visit pins');
await click('#clearMapFocusBtn');
if(Number(process.env.PHONE_W||390)<768)await click('#toggleSidebarBtn');
await click('#togglePlacesFilterPopoverBtn');await click('#resetPlacesFiltersBtn');await click('#closePlacesFiltersBtn');await click('#toggleSidebarBtn');
await click('#topCountrySearchTriggerBtn');await snap('04 Search open');
if(process.env.QA_RANKING==='1'){
 await p.locator('#topCountrySearchInput').fill('Colosseum Rome');await p.getByRole('button',{name:'Search for “Colosseum Rome”'}).click();await p.locator('[data-search-add]').first().waitFor({state:'visible'});
 if(!(await p.locator('[data-search-item=city]').first().textContent()).includes('Archaeological site'))throw Error('Landmark did not rank above adjacent pedestrian area');
 await p.locator('[data-search-add]').first().click();await p.locator('#spotNameInput').waitFor({state:'visible'});
 if(await p.locator('#spotLatInput').inputValue()!=='41.890300')throw Error('Ranked result populated the wrong coordinates');
 await p.locator('#pasteMapsLinkInput').fill('Colosseum Rome');await click('#resolveMapsLinkBtn');await p.locator('[data-place-result]').first().waitFor({state:'visible'});
 if(!(await p.locator('[data-place-result]').first().textContent()).includes('Archaeological site'))throw Error('Add Location did not rank landmark first');
 await p.locator('[data-place-result]').first().click();await click('#cancelEditSpotBtn');
 await p.locator('#countryLocalSearchInput').fill('Colosseum');await click('#submitCountryLocalSearchBtn');await p.locator('[data-local-view]').first().waitFor({state:'visible'});
 if(!(await p.locator('[data-local-view]').first().textContent()).includes('Archaeological site'))throw Error('Country search did not rank landmark first');
 await click('#clearCountryLocalSearchBtn');await click('#closeInspectorBtn');await click('#topCountrySearchTriggerBtn');
}
await p.locator('#topCountrySearchInput').fill('Tokyo Tower');
if(process.env.QA_KEYBOARD==='1'){
 const keyboardTop=Number(process.env.PHONE_H||844)-300;
 await p.evaluate(h=>{Object.defineProperty(visualViewport,'height',{configurable:true,value:h});visualViewport.dispatchEvent(new Event('resize'));},keyboardTop);
 await p.waitForFunction(()=>document.body.classList.contains('mobile-keyboard-open'));await p.waitForTimeout(300);
 if(await p.locator('#topCountrySearchWrapper').evaluate(el=>el.getBoundingClientRect().bottom)>keyboardTop)throw Error('Map search extends under keyboard');
 await snap('04a Search keyboard viewport');
 await p.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));});
 await p.waitForFunction(()=>!document.body.classList.contains('mobile-keyboard-open'));
}
await p.getByRole('button',{name:'Search for “Tokyo Tower”'}).click();await p.locator('[data-search-add]').first().waitFor({state:'visible'});await snap('05 Search results');
if(process.env.QA_INTERRUPTION==='1'&&Number(process.env.PHONE_W||390)<768){
 await p.locator('[data-search-add]').first().click();
 await p.locator('#toggleSidebarBtn').click();
 await p.waitForTimeout(400);
 if(!(await p.locator('#tabPanelAddSpot').evaluate(el=>el.classList.contains('hidden')))||await p.locator('#bucketListSidebar').evaluate(el=>el.classList.contains('drawer-minimized')))throw Error('Interrupted search-to-add opened a late draft');
 await click('#toggleSidebarBtn');await click('#topCountrySearchTriggerBtn');await p.locator('#topCountrySearchInput').fill('Tokyo Tower');await p.getByRole('button',{name:'Search for “Tokyo Tower”'}).click();await p.locator('[data-search-add]').first().waitFor({state:'visible'});
}
await p.locator('[data-search-add]').first().click();
if(process.env.QA_TRANSITIONS==='1'&&Number(process.env.PHONE_W||390)<768){
 await p.waitForFunction(()=>!document.getElementById('countryInspectorDrawer').classList.contains('is-minimized'));
 const geometry=await p.evaluate(()=>{const drawer=document.getElementById('countryInspectorDrawer'),r=drawer.getBoundingClientRect();return {clip:getComputedStyle(drawer).clipPath,width:r.width,left:r.left,viewport:innerWidth};});
 if(geometry.clip!=='none'||geometry.width<geometry.viewport-30||geometry.left<0||geometry.left>20)throw Error('Mobile sheet morph is clipping or changing width');
 await p.screenshot({path:path.join(out,'06-motion-frame.png')});
}
await p.locator('#spotNameInput').waitFor({state:'visible'});await p.waitForTimeout(1450);if(Number(process.env.PHONE_W||390)>=375&&Number(process.env.PHONE_W||390)<768){const visible=await p.evaluate(()=>{const pin=document.querySelector('.place-pin-draft'),sheet=document.getElementById('countryInspectorDrawer');return pin&&pin.getBoundingClientRect().bottom<sheet.getBoundingClientRect().top;});if(!visible)throw Error('Draft pin is hidden behind the sheet');}await snap('06 Add location draft');await checkCredits('#countryInspectorDrawer');
if((process.env.QA_INTERRUPTION==='1'||process.env.QA_COLLAPSE==='1')&&Number(process.env.PHONE_W||390)<768){
 await click('#closeInspectorBtn');
 await p.waitForFunction(()=>{const sheet=document.getElementById('countryInspectorDrawer'),trigger=document.getElementById('mobileInspectorTrigger'),style=getComputedStyle(sheet);return sheet.classList.contains('is-minimized')&&style.opacity==='0'&&style.visibility==='hidden'&&getComputedStyle(trigger).visibility==='visible';},{},{timeout:2000});
 if(!(await p.locator('#mobileInspectorBadge').textContent()).includes('Draft'))throw Error('Minimized draft has no resume indicator');
 await snap('06c Minimized draft');
 await click(inspectorTrigger);
 if(await p.locator('#spotNameInput').inputValue()!=='Tokyo Tower')throw Error('Minimizing a populated draft discarded it');
 await click('#toggleSidebarBtn');await click('#savedViewTrigger');await click('[data-saved-view=countries]');await click('[data-sidebar-open-country="France"]');
 if(await p.locator('#spotNameInput').inputValue()!=='Tokyo Tower'||await p.locator('#inspectorCountryName').textContent()!=='Japan')throw Error('Country navigation silently replaced draft');
}

if(process.env.QA_KEYBOARD==='1'){
 const keyboardTop=Number(process.env.PHONE_H||844)-300;
 await p.locator('#spotNameInput').focus();
 await p.evaluate(h=>{Object.defineProperty(visualViewport,'height',{configurable:true,value:h});visualViewport.dispatchEvent(new Event('resize'));},keyboardTop);
 await p.waitForFunction(()=>document.body.classList.contains('mobile-keyboard-open'));
 const bottom=await p.locator('#countryInspectorDrawer').evaluate(el=>el.getBoundingClientRect().bottom);
 const saveBottom=await p.locator('#saveSpotSubmitBtn').evaluate(el=>el.getBoundingClientRect().bottom);
 if(bottom>keyboardTop||saveBottom>keyboardTop)throw Error('Editor or Save is under the simulated keyboard');
 await snap('06a Keyboard reduced viewport');
 await p.locator('#addNotesDetails summary').click();await p.locator('#spotNotesInput').focus();await p.waitForTimeout(100);
 const noteVisible=await p.evaluate(()=>{const field=document.getElementById('spotNotesInput').getBoundingClientRect(),panel=document.getElementById('tabPanelAddSpot').getBoundingClientRect();return field.top>=panel.top-1&&field.bottom<=panel.bottom+1;});
 if(!noteVisible)throw Error('Focused Notes field is hidden behind the form viewport');
 await snap('06b Keyboard notes focus');
 await p.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));document.activeElement.blur();});
 await p.waitForFunction(()=>!document.body.classList.contains('mobile-keyboard-open'));
 await p.locator('#addNotesDetails summary').click();
}
let accidentalSubmit=false;
const accidentalDialog=async d=>{accidentalSubmit=true;await d.dismiss();};
p.on('dialog',accidentalDialog);
await p.locator('#spotNameInput').press('Enter');await p.waitForTimeout(120);
p.off('dialog',accidentalDialog);
if(accidentalSubmit||await p.locator('#statTotalPinsCount').textContent()!=='4')throw Error('Keyboard Done implicitly saved a draft');
await click('#saveSpotSubmitBtn');await p.locator('#placesConfirmDialog[open]').waitFor();await p.locator('#placesConfirmDialog button[value=cancel]').click();if(await p.locator('#statTotalPinsCount').textContent()!=='4')throw Error('Duplicate protection failed');
await click('#categoryPickerBtn');await snap('07 Category picker');await click('#customCategoryTab');await snap('08 Custom categories');await click('[data-edit-category="custom_12345678"]');await snap('08a Edit personal category');await p.locator('#customCategoryName').fill('Observation towers');const originalColor=await p.evaluate(()=>JSON.parse(localStorage.getItem('places_plus_travel_data_v4')).customCategories.find(c=>c.id==='custom_12345678').color||'#b0d881');await click('#createCustomCategoryBtn');const renamed=await p.evaluate(()=>JSON.parse(localStorage.getItem('places_plus_travel_data_v4')).customCategories.find(c=>c.id==='custom_12345678').label);if(renamed!=='Observation towers')throw Error('Category ID changed or rename failed');const color=await p.evaluate(()=>JSON.parse(localStorage.getItem('places_plus_travel_data_v4')).customCategories.find(c=>c.id==='custom_12345678').color);if(color!==originalColor)throw Error('Existing category color metadata was changed');await click('#showCategoryCreateBtn');await snap('09 Create category');await click('#closeCategoryPickerBtn');
await p.locator('#addNotesDetails summary').click();await snap('10 Notes and tags');await p.locator('#addNotesDetails summary').click();
await click('#cancelEditSpotBtn');await snap('11 Country places');
if(phoneCredits){await checkCredits('#countryInspectorDrawer');const full=await p.locator('#countryInspectorDrawer').evaluate(el=>{const r=el.getBoundingClientRect();return r.height/innerHeight>.80&&r.top>=0&&r.bottom<=innerHeight;});if(!full)throw Error('Mobile country panel does not fill the available screen');}

await p.locator('[data-card-photo="qa-tokyo"]').click();
await p.locator('#photoLightboxOverlay.is-open').waitFor({state:'visible'});
if(await p.locator('#photoLightboxCounter').textContent()!=='1 / 2')throw Error('Saved photo gallery did not open');
await click('#nextLightboxPhotoBtn');if(await p.locator('#photoLightboxCounter').textContent()!=='2 / 2')throw Error('Next photo did not select');
await snap('11a Saved place photo gallery');
await p.keyboard.press('ArrowLeft');if(await p.locator('#photoLightboxCounter').textContent()!=='1 / 2')throw Error('Keyboard photo navigation failed');
await p.keyboard.press('Escape');if(!(await p.locator('[data-card-photo="qa-tokyo"]').evaluate(el=>document.activeElement===el)))throw Error('Gallery focus did not return to saved card');

await p.locator('[data-spot-card="qa-tokyo"] .spot-card-name').click();
await p.locator('.spot-popup-card').waitFor({state:'visible',timeout:12000});if(!(await p.locator('.spot-popup-card a').last().getAttribute('href')).startsWith('https://www.google.com/maps/search/'))throw Error('Unsafe imported Maps URL was not replaced');await p.waitForTimeout(350);
if(await p.locator('.leaflet-popup').evaluate(el=>el.getBoundingClientRect().top)<75)throw Error('Map popup overlaps the phone toolbar');
await snap('11b Map place popup');
await p.locator('.spot-bento-item').nth(1).click();
if(await p.locator('#photoLightboxCounter').textContent()!=='2 / 2')throw Error('Map popup did not open shared gallery at selected photo');
await p.keyboard.press('Escape');
await p.keyboard.press('Escape');
await p.waitForTimeout(300);
if(await p.locator('#countryInspectorDrawer').evaluate(el=>el.classList.contains('mobile-sheet-peeking'))){
 await click('#closeInspectorBtn');if(await p.locator('#countryInspectorDrawer').evaluate(el=>el.classList.contains('mobile-sheet-peeking')))throw Error('Peek did not expand to full saved list');
}

await p.locator('#countryLocalSearchInput').fill('Tokyo Tower');await p.waitForTimeout(600);if(countryLookups!==0)throw Error('Country search must not request on typing');await click('#submitCountryLocalSearchBtn');await p.locator('[data-local-save]').first().waitFor({state:'visible'});if(countryLookups!==1)throw Error('Explicit country search did not run');await snap('11c Country search results');await p.locator('#clearCountryLocalSearchBtn').click();
await p.locator('[data-card-actions] summary').first().click();await snap('11d Saved place actions');await p.locator('[data-edit-spot]').first().click();await snap('12 Edit saved place');if(await p.locator('[data-preview-photo-idx]').count()){await p.locator('[data-preview-photo-idx]').first().click();await snap('13 Photo preview');if(await p.evaluate(()=>document.activeElement.id)!=='closePhotoLightboxBtn')throw Error('Photo dialog should receive focus');await p.keyboard.press('Tab');if(!(await p.evaluate(()=>document.getElementById('photoLightboxOverlay').contains(document.activeElement))))throw Error('Photo dialog focus escaped');await p.keyboard.press('Tab');await p.keyboard.press('Tab');if(!(await p.evaluate(()=>document.getElementById('photoLightboxOverlay').contains(document.activeElement))))throw Error('Photo dialog tab loop failed');await p.keyboard.press('Escape');if(!(await p.locator('[data-preview-photo-idx]').first().evaluate(el=>document.activeElement===el)))throw Error('Photo focus did not return');}await click('#cancelEditSpotBtn');await click('#closeInspectorBtn');
await click('#brandLogoCapsule');await snap('14 Main menu');await click('#toggleAccountBtn');await snap('15 Account sign in');await click('#closeAccountPopoverBtn');
await click('#brandLogoCapsule');const profile=p.getByRole('button',{name:'Travel Profile'});if(await profile.count()){await profile.click();await snap('16 Travel profile');if(await p.evaluate(()=>document.activeElement.id)!=='closeWorldProgressModalBtn')throw Error('Travel profile focus did not enter');await p.keyboard.press('Escape');if(await p.evaluate(()=>document.activeElement.id)!=='brandLogoCapsule')throw Error('Travel profile focus did not return');}
await click('#brandLogoCapsule');await click('#toggleSettingsBtn');await snap('17 Settings');await checkCredits('#settingsPopover');await click('#closeSettingsPopoverBtn');
// Quick context pin enters the same unsaved review form, never saves immediately.
await p.locator('#worldMap').click({button:'right',position:{x:Math.min(180,Number(process.env.PHONE_W||390)-40),y:110}});await p.locator('#quickPinPopover').waitFor({state:'visible'});await snap('25 Quick pin');await p.locator('#quickPinNameInput').fill('QA quick pin');await click('#quickPinSaveBtn');await p.locator('#spotNameInput').waitFor({state:'visible'});if(await p.locator('#spotNameInput').inputValue()!=='QA quick pin'||await p.locator('#statTotalPinsCount').textContent()!=='4')throw Error('Quick pin should review without saving');await snap('26 Quick pin review');await click('#cancelEditSpotBtn');
if(accessibility.length)fs.writeFileSync(path.join(out,'accessibility.json'),JSON.stringify(accessibility,null,2));
fs.writeFileSync(path.join(out,'shots.json'),JSON.stringify({errors,shots},null,2));console.log(JSON.stringify({shots:shots.length,errors}));await b.close();if(accessibility.some(row=>row.violations.length))throw Error('Automated accessibility violations; see audit JSON');
})().catch(e=>{console.error(e);process.exit(1)});
