const fs=require('fs'),path=require('path'),{feature}=require('topojson-client'),{chromium:pw}=require('playwright');
const root=path.resolve(__dirname,'../..'), out=process.env.ARTBOARD_OUT||path.join(root,'qa-artboard');
fs.mkdirSync(out,{recursive:true});
const n=process.env.QA_NODE_MODULES||path.join(root,'node_modules'),atlas=require('world-atlas/countries-110m.json'),world=feature(atlas,atlas.objects.countries);
const fixturePhoto=(color,label)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420"><rect width="600" height="420" fill="${color}"/><path d="M0 360L150 180 260 290 400 110 600 350V420H0Z" fill="#92a89a" opacity=".4"/><text x="300" y="390" fill="white" font-family="sans-serif" font-size="24" text-anchor="middle">${label} · QA</text></svg>`);
const fixture={countries:{Japan:{code:'JPN',status:'want',spots:[{id:'qa-tokyo',name:'Tokyo Tower',category:'sight',starred:true,lat:35.6584,lng:139.7454,notes:'Evening city views',tags:['#architecture','#night'],photos:[fixturePhoto('#354b64','Tokyo'),fixturePhoto('#64504a','Tower')]},{id:'qa-coffee',name:'Kiyosumi Coffee',category:'cafe',starred:false,lat:35.681,lng:139.798,notes:'Quiet coffee stop',tags:['#coffee'],photos:[]}]},France:{code:'FRA',status:'visited',spots:[{id:'qa-paris',name:'Musée d’Orsay',category:'museum',starred:false,visited:true,lat:48.86,lng:2.326,notes:'Art and design',tags:['#architecture'],photos:[fixturePhoto('#765f54','Museum')]}]},Italy:{code:'ITA',status:'want',spots:[{id:'qa-rome',name:'Colosseum',category:'sight',starred:true,lat:41.89,lng:12.49,notes:'Morning visit',tags:['#architecture'],photos:[]}]}},customCategories:[{id:'custom_12345678',label:'Towers',emoji:'🗼',keywords:['tower']}]};
// Additional deterministic synthetic pins, isolated from any real data.
for(let i=0;i<300;i++){fixture.countries.Japan.spots.push({id:'qa-extra-'+i,name:'Test place '+i,category:i%2?'cafe':'nature',lat:34+(i%20)*.07,lng:135+Math.floor(i/20)*.12,notes:'',tags:['#test'],photos:[]});}
const type=f=>f.endsWith('.css')?'text/css':f.endsWith('.js')?'application/javascript':f.endsWith('.woff2')?'font/woff2':f.endsWith('.png')?'image/png':'text/html';
const emptyTile=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
(async()=>{
const chromium=process.env.QA_SERVERLESS_CHROME==='1'?(await import(require('url').pathToFileURL(require.resolve('@sparticuz/chromium')).href)).default:null;
const b=await pw.launch(chromium?{executablePath:await chromium.executablePath(),args:chromium.args,headless:true}:{headless:true});
const c=await b.newContext({viewport:{width:Number(process.env.PHONE_W||390),height:Number(process.env.PHONE_H||844)},deviceScaleFactor:1,isMobile:true,hasTouch:true});
await c.addInitScript(data=>{if(location.hostname==='placesplus.test')localStorage.setItem('places_plus_travel_data_v4',JSON.stringify(data));},fixture);
await c.route('**/*',async r=>{
 const u=new URL(r.request().url()), p=u.pathname, h=u.hostname;
 let f;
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
 else if(h==='api.openverse.org')return r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"results":[]}'});
 else if(h==='tile.openstreetmap.org'||h.includes('cartocdn.com')||h.includes('arcgisonline.com'))return r.fulfill({contentType:'image/png',body:emptyTile});
 else if(h==='cdn.jsdelivr.net'&&p.includes('supabase-js'))return r.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:'export const createClient=()=>({auth:{getSession:async()=>({data:{session:null},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}});'});
 if(f&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f,contentType:type(f),headers:{'access-control-allow-origin':'*'}});
 return r.abort();
});
const p=await c.newPage(),errors=[],shots=[];p.on('pageerror',e=>errors.push(e.message));
async function snap(label){await p.waitForTimeout(400);const file=label.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.png';await p.screenshot({path:path.join(out,file)});shots.push({label,file});}
await p.goto('http://placesplus.test/?mapEngine=leaflet',{waitUntil:'domcontentloaded'});await p.waitForSelector('.leaflet-container');await p.waitForTimeout(500);
const click=sel=>p.locator(sel).click({timeout:4000});
const inspectorTrigger=Number(process.env.PHONE_W||390)<768?'#mobileInspectorTrigger':'#topRightCountryToggleBtn';
const savedCount=await p.locator('#statTotalPinsCount').textContent();if(savedCount!=='304')throw Error('Wrong pin count '+savedCount);
const originalData=await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'));
await click('#toggleSidebarBtn');await click('#togglePlacesFilterPopoverBtn');await p.locator('#filterCategorySelect').selectOption('starred');await click('#showFilteredMapBtn');await p.waitForTimeout(1100);
const represented=await p.evaluate(()=>[...document.querySelectorAll('.place-pin-marker,.place-cluster-marker')].reduce((n,el)=>n+(el.classList.contains('place-cluster-marker')?Number(el.textContent.trim()):1),0));
if(represented!==2||await p.locator('#mapFocusLabel').textContent()!=='Filtered places · 2 pins')throw Error('304-place filter failed');
await click('#clearMapFocusBtn');if(await p.evaluate(()=>localStorage.getItem('places_plus_travel_data_v4'))!==originalData)throw Error('Filter changed stored places');
await click('#toggleSidebarBtn');await click('#togglePlacesFilterPopoverBtn');await click('#showFilteredMapBtn');await p.waitForTimeout(900);await click('#toggleSidebarBtn');await click('[data-sidebar-open-country="Japan"]');await p.locator('[data-spot-card="qa-tokyo"] [data-card-actions] summary').click();await p.locator('[data-edit-spot="qa-tokyo"]').waitFor({state:'visible',timeout:10000});
await click('[data-edit-spot="qa-tokyo"]');if(!(await p.locator('#addNotesDetails').getAttribute('open')) && !(await p.locator('#spotNotesInput').isVisible()))await p.locator('#addNotesDetails summary').click();
await p.locator('#spotNotesInput').fill('QA edited only');await click('#spotVisitedToggleBtn');
await click('#saveSpotSubmitBtn');await p.waitForTimeout(600);const local=await p.evaluate(()=>JSON.parse(localStorage.getItem('places_plus_travel_data_v4')));
if(local.countries.Japan.spots.find(s=>s.id==='qa-tokyo').notes!=='QA edited only')throw Error('Edit not persisted');if(!local.countries.Japan.spots.find(s=>s.id==='qa-tokyo').visited)throw Error('Visit status did not persist');
if(local.countries.Japan.spots.length!==302 || local.countries.France.spots.length!==1 || local.countries.Italy.spots.length!==1)throw Error('Unrelated places changed');
const finalCount=await p.locator('#statTotalPinsCount').textContent();if(finalCount!=='304')throw Error('Pins lost after edit');
if(!(await p.locator('#clearMapFocusBtn').isHidden()))throw Error('Editing must clear a stale map focus');
console.log('PASS: 304 fixture places, reversible map filtering, marker refresh after edit, existing records retained.');
fs.writeFileSync(path.join(out,'stress-test.json'),JSON.stringify({errors,shots},null,2));console.log(JSON.stringify({shots:shots.length,errors}));await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
