const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const worker=fs.readFileSync(require.resolve('../offline-worker.js'),'utf8');
const shell=fs.readFileSync(require.resolve('../offline.html'),'utf8');
function fixture(){
  const listeners={},cacheData=new Map(),requests=[],deleted=[];let disconnected=false,invalidShell=false;
  const cache={put:async(url,response)=>cacheData.set(url,response),match:async url=>cacheData.get(url)};
  const ctx={self:{registration:{scope:'https://fixture.test/'},clients:{claim:async()=>{}},addEventListener:(name,fn)=>listeners[name]=fn},URL,Response,
    caches:{open:async()=>cache,keys:async()=>['other','placesplus-public-offline:/:v0','placesplus-public-offline:/:v1'],delete:async n=>deleted.push(n)},
    fetch:async(req,options)=>{requests.push([req,options]);if(disconnected)throw Error('offline');return new Response(typeof req==='string'?shell:'network app',{headers:{'Content-Type':invalidShell?'application/json':'text/html'}});}};
  vm.runInNewContext(worker,ctx);
  let dispatch=(name,extras={})=>{let promise;listeners[name]({...extras,waitUntil:p=>promise=p,respondWith:p=>promise=p});return promise;};
  const navigate=(path,method='GET',mode='navigate')=>dispatch('fetch',{request:{url:new URL(path,'https://fixture.test/').href,method,mode}});
  return {cacheData,requests,deleted,dispatch,navigate,offline:()=>disconnected=true,badShell:()=>invalidShell=true};
}
test('install caches exactly public offline shell with omitted credentials and rejected redirects',async()=>{
  const f=fixture();await f.dispatch('install');assert.deepEqual([...f.cacheData.keys()],['https://fixture.test/offline.html']);
  const [,options]=f.requests[0];assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
  await f.dispatch('activate');assert.deepEqual(f.deleted,['placesplus-public-offline:/:v0']);
  const bad=fixture();bad.badShell();await assert.rejects(bad.dispatch('install'));assert.equal(bad.cacheData.size,0);
});
test('network-first root never cached; disconnected root serves only static reconnect content',async()=>{
  const f=fixture();await f.dispatch('install');
  assert.equal(await (await f.navigate('/')).text(),'network app');
  f.offline();
  assert.match(await (await f.navigate('/index.html')).text(),/Reconnect to securely access/);
  assert.equal(f.cacheData.size,1);
  assert.match(shell,/href="\.\/"/);
  assert.doesNotMatch(shell,/<script|localStorage|sessionStorage|supabase|token|<form/i);
});
test('no interception of API, tiles, photos, script assets, POST or cross-origin navigation',()=>{
  const f=fixture();
  for(const path of ['/api/private','/places.json','/photo.jpg','/map/tile','/cloud-profiles.js','https://other.test/'])assert.equal(f.navigate(path),undefined,path);
  assert.equal(f.navigate('/','POST'),undefined);
  assert.equal(f.navigate('/','GET','cors'),undefined);
  assert.equal(f.requests.length,0);
});
test('missing cached shell fails closed to static reconnect prompt',async()=>{
  const f=fixture();f.offline();const r=await f.navigate('/');assert.equal(r.status,503);assert.match(await r.text(),/not displayed offline/);
});
