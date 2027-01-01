const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
const html=`<!doctype html><meta charset="utf-8"><details id="panel" open><summary>Saved views</summary>
<form><input aria-label="View name"><button>Save current view</button></form>
<div data-map-views-list></div><p role="status"></p></details>
<script src="/planning-store.js"></script><script src="/saved-map-views.js"></script><script>
window.owner='a';PlacesPlanning.setAccountProvider(()=>owner);
window.viewUI=PlacesMapViews.mount({panel:document.querySelector('#panel'),store:PlacesPlanning,getAccountId:()=>owner,getCamera:()=>({lat:10,lng:20,zoom:7,theme:'dark'}),applyView:()=>({ok:true})});
viewUI.refresh();
window.switchOwner=id=>{owner=id;PlacesPlanning.clearUndo();viewUI.clear();document.querySelector('#panel').open=true;viewUI.refresh()};
</script>`;
const server=http.createServer((req,res)=>{
 if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});return res.end(html);}
 if(['/planning-store.js','/saved-map-views.js'].includes(req.url)){res.writeHead(200,{'Content-Type':'application/javascript'});return res.end(fs.readFileSync(path.join(__dirname,'..',req.url.slice(1))));}
 res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.QA_CHROME||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 const p=await browser.newPage();
 await p.goto('http://127.0.0.1:'+server.address().port+'/');
 const save=async name=>{await p.getByLabel('View name').fill(name);await p.getByRole('button',{name:'Save current view'}).click();};
 const remove=async name=>{await p.getByRole('button',{name:'Remove saved view '+name}).click();await p.getByRole('button',{name:'Remove',exact:true}).click();};
 const stored=owner=>p.evaluate(owner=>PlacesPlanning.get('mapViews',owner),owner);
 await save('Coast');await save('City');const original=await stored('a');
 await remove('Coast');assert.equal((await stored('a')).length,1);
 await p.getByRole('button',{name:'Undo removal'}).click();assert.deepEqual(await stored('a'),original);
 assert.equal(await p.getByRole('status').innerText(),'Saved view restored.');
 await remove('Coast');const stale=await p.getByRole('button',{name:'Undo removal'}).elementHandle();
 await p.evaluate(()=>switchOwner('b'));await save('Friend');
 await stale.evaluate(el=>el.click());assert.deepEqual((await stored('b')).map(x=>x.name),['Friend']);
 await p.evaluate(()=>switchOwner('a'));assert.deepEqual((await stored('a')).map(x=>x.name),['City']);
 assert.equal(await p.getByRole('button',{name:'Undo removal'}).count(),0);
 await p.clock.install();await remove('City');await p.clock.fastForward(31000);assert.equal(await p.getByRole('button',{name:'Undo removal'}).count(),0);
 assert.deepEqual(await stored('a'),[]);
 console.log('PASS: real removal/undo click, exact restoration, stale cross-account button denied, expiry; isolated localhost fixture');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
})().catch(e=>{console.error(e);process.exitCode=1});
