const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
const requests=[];
const server=http.createServer((req,res)=>{
  requests.push(req.url);
  const files={'/offline-worker.js':'application/javascript','/offline-register.js':'application/javascript','/offline.html':'text/html'};
  if(files[req.url]){
    res.writeHead(200,{'Content-Type':files[req.url],'Cache-Control':'no-store'});
    return res.end(fs.readFileSync(path.join(__dirname,'..',req.url.slice(1))));
  }
  if(req.url==='/'){
    res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});
    return res.end('<!doctype html><html><main>Mock signed-in private map</main><script src="./offline-register.js"></script></html>');
  }
  if(req.url==='/private-api'){
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end('{"stored":"synthetic secret"}');
  }
  res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/';
let browser;
try{
  browser=await chromium.launch({headless:true,executablePath:process.env.QA_CHROME||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
  const ctx=await browser.newContext({serviceWorkers:'allow'});const p=await ctx.newPage();
  await p.goto(url);await p.evaluate(()=>navigator.serviceWorker.ready);
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await p.evaluate(async()=>{localStorage.setItem('synthetic-private','mock private');return await(await fetch('/private-api')).json();});
  assert.deepEqual(await p.evaluate(async()=>{const names=await caches.keys();return await Promise.all(names.map(async n=>[n,(await (await caches.open(n)).keys()).map(r=>new URL(r.url).pathname)]))}),[['placesplus-public-offline:/:v1',['/offline.html']]]);
  await ctx.setOffline(true);
  await p.reload();assert.match(await p.locator('body').innerText(),/You’re offline/);
  assert.doesNotMatch(await p.locator('body').innerText(),/Mock signed-in private map|mock private|synthetic secret/);
  assert.equal(await p.locator('script').count(),0);
  await ctx.setOffline(false);
  await p.getByRole('link',{name:'Try again'}).click();
  await p.getByText('Mock signed-in private map').waitFor();
  assert.equal(await p.evaluate(()=>localStorage.getItem('synthetic-private')),'mock private');
  console.log('PASS: offline shell, only public cache, reconnect, no storage mutation; localhost-only fixture');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
})().catch(e=>{console.error(e);process.exitCode=1});
