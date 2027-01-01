/* Public fallback shell only. No application, account, photo, API, or tile cache. */
'use strict';
const scope=new URL(self.registration.scope);
const prefix='placesplus-public-offline:'+scope.pathname+':';
const cacheName=prefix+'v1';
const shellUrl=new URL('offline.html',scope).href;
const rootPath=scope.pathname;
const indexPath=new URL('index.html',scope).pathname;
const fallbackMarkup='<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PlacesPlus — Offline</title><main><h1>You are offline</h1><p>Connect to the internet to securely access your places. Your saved data is not displayed offline.</p><a href="./">Try again</a></main></html>';
self.addEventListener('install',event=>{
  // Never cache redirects, HTML app pages, user-specific responses, or opaque responses.
  event.waitUntil((async()=>{
    const response=await fetch(shellUrl,{credentials:'omit',cache:'reload',redirect:'error'});
    if(!response.ok||response.redirected||!response.headers.get('content-type')?.startsWith('text/html'))throw new Error('Public shell unavailable');
    const cache=await caches.open(cacheName);
    await cache.put(shellUrl,response);
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==cacheName)await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||request.mode!=='navigate')return;
  const url=new URL(request.url);
  if(url.origin!==scope.origin||![rootPath,indexPath].includes(url.pathname))return;
  // Always request current app from the network; never cache response.
  event.respondWith((async()=>{
    try{return await fetch(request,{cache:'no-store'});}
    catch{
      try{
        const cache=await caches.open(cacheName),offline=await cache.match(shellUrl);
        if(offline)return offline;
      }catch{}
      return new Response(fallbackMarkup,{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
    }
  })());
});
