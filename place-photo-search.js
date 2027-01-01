// Search public, openly licensed photo collections. Nearby or ambiguous
// candidates are never attached automatically.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PlacesPhotos=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 const normalize=value=>String(value||'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const text=value=>String(value||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
 const safe=value=>{try{const url=new URL(String(value||'').replace(/^\/\//,'https://'));return url.protocol==='https:'?url.href:''}catch{return ''}};
 const generic=new Set(['the','of','and','at','de','la','cafe','coffee','restaurant','hotel','bar','park','shop','building','place','museum','station','tower']);
 const terms=value=>normalize(value).split(' ').filter(w=>w.length>1&&!['the','of','and','at','de','la'].includes(w));
 const aliasTerms=name=>[...new Set([name,...name.split(/\s*[,/|]\s*|\s*\([^)]*\)\s*/).filter(Boolean),...(name.match(/\(([^)]+)\)/g)||[]).map(s=>s.slice(1,-1))])].map(terms).filter(t=>t.length&&t.some(w=>!generic.has(w)));
 const bad=/\b(map|logo|illustration|drawing|diagram|replica|toy run|motorcycle rally|festival|portrait)\b|\b(view|taken|photographed) from\b/;
 function rank(name,country,title,tags='',nearby=false){
  const normalized=normalize(title),hay=normalize(title+' '+tags),titleSet=new Set(normalized.split(' ')),allSet=new Set(hay.split(' '));
  if(bad.test(normalized)&&!bad.test(normalize(name)))return 0;
  const aliases=aliasTerms(name),local=terms(country),context=local.length&&local.every(w=>allSet.has(w));
  let score=0;
  for(const words of aliases){
   const meaningful=words.filter(w=>!generic.has(w)),matched=words.filter(w=>titleSet.has(w)),full=matched.length===words.length;
   const compact=words.join(''),compactTitle=normalized.replace(/ /g,'');
   if(full||(compact.length>5&&compactTitle.includes(compact))){
    if(words.length>=2||context||nearby||normalized===compact)score=Math.max(score,nearby||context?105:92);
   }else if(meaningful.length&&meaningful.every(w=>allSet.has(w))&&(context||nearby))score=Math.max(score,65);
   else if(meaningful.some(w=>allSet.has(w)))score=Math.max(score,35);
  }
  return score|| (nearby?20:0);
 }
 function openverseItem(item,name,country,qualified){
  if(!['cc0','pdm','by','by-sa'].includes(item.license)||item.category&&item.category!=='photograph')return null;
  const src=safe(item.thumbnail)||safe(item.url),source=safe(item.foreign_landing_url),licenseUrl=safe(item.license_url);
  if(!src||!source||!licenseUrl)return null;
  const title=text(item.title),tags=(item.tags||[]).map(t=>t.name||t).join(' '),score=rank(name,country,title,tags);
  if(!score)return null;
  // A broad name-only result without location signals is for review, except
  // distinct multi-word titles from the original qualified query.
  const local=terms(country),context=local.length>0&&local.every(w=>normalize(title+' '+tags).split(' ').includes(w));
  return {src,source,licenseUrl,title,creator:text(item.creator)||'Unknown creator',license:item.license.toUpperCase(),provider:'Openverse',score,confident:score>=92&&(qualified||context)};
 }
 function commonsItem(page,name,country,nearby,qualified=false){
  const info=page.imageinfo?.[0],m=info?.extmetadata||{};if(!info||!/^image\/(jpeg|png|webp)$/i.test(info.mime||''))return null;
  const license=text(m.LicenseShortName?.value),licenseUrl=safe(m.LicenseUrl?.value)||(/^public domain/i.test(license)?'https://creativecommons.org/publicdomain/mark/1.0/':/^CC0/i.test(license)?'https://creativecommons.org/publicdomain/zero/1.0/':'');
  if(!/^(CC BY(?:-SA)?\s|CC0|Public domain)/i.test(license)||!licenseUrl)return null;
  const src=safe(info.thumburl)||safe(info.url),source=safe(info.descriptionurl);if(!src||!source)return null;
  const title=text(m.ObjectName?.value||page.title).replace(/^File:/i,'').replace(/\.(jpe?g|png|webp)$/i,'');
  const description=text(m.ImageDescription?.value),score=rank(name,country,title,description,nearby);if(!score)return null;
  return{src,source,licenseUrl,title,creator:text(m.Artist?.value)||'Unknown creator',license,provider:'Wikimedia Commons',score,nearby,confident:score>=100||(qualified&&score>=92)};
 }
 async function search({name,lat,lng,country,limit=3,exclude=[],signal},fetcher=fetch){
  name=String(name||'').trim();country=String(country||'').trim();
  const excluded=new Set(exclude),found=new Map(),failures=[];
  const add=items=>{for(const item of items)if(item&&!excluded.has(item.src)&&!excluded.has(item.source)){const old=found.get(item.src)||[...found.values()].find(x=>x.source===item.source);if(!old||item.score>old.score){if(old)found.delete(old.src);found.set(item.src,item)}}};
  const get=async(url,provider)=>{
   if(signal?.aborted)throw new DOMException('Request superseded','AbortError');
   const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,5000);
   signal?.addEventListener('abort',abort,{once:true});
   try{if(signal?.aborted)abort();const r=await fetcher(url,{signal:controller.signal});if(!r.ok)throw Error(String(r.status));const data=await r.json();if(signal?.aborted)throw new DOMException('Request superseded','AbortError');return data;}
   catch(e){if(signal?.aborted)throw e;failures.push(provider);return null}
   finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  };
  const openverse=async(query,qualified)=>{if(!query.trim())return;
   const p=new URLSearchParams({q:query.slice(0,180),page_size:'18',license:'cc0,pdm,by,by-sa',category:'photograph',mature:'false'});
   let d=await get('https://api.openverse.org/v1/images/?'+p,'Openverse');
   if(!d)return;
   add((d.results||[]).map(x=>openverseItem(x,name,country,qualified)));
   if(!(d.results||[]).length){p.delete('category');d=await get('https://api.openverse.org/v1/images/?'+p,'Openverse');add((d?.results||[]).map(x=>openverseItem(x,name,country,qualified)))}
  };
  const commons=async(byLocation)=>{
   const near=byLocation&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180;
   if(!name&&!near)return;
   const p=new URLSearchParams({action:'query',format:'json',origin:'*',prop:'imageinfo',iiprop:'url|mime|extmetadata',iiurlwidth:'480',iiextmetadatafilter:'LicenseShortName|LicenseUrl|Artist|ObjectName|ImageDescription'});
   if(near){p.set('generator','geosearch');p.set('ggsnamespace','6');p.set('ggscoord',lat+'|'+lng);p.set('ggsradius','250');p.set('ggslimit','18');}
   else{p.set('generator','search');p.set('gsrnamespace','6');p.set('gsrsearch',name+' '+country);p.set('gsrlimit','15');}
   const d=await get('https://commons.wikimedia.org/w/api.php?'+p,'Wikimedia Commons');
   add(Object.values(d?.query?.pages||{}).map(x=>commonsItem(x,name,country,near,!near&&Boolean(country))));
  };
  if(name)await openverse([name,country].filter(Boolean).join(' '),Boolean(country));
  if([...found.values()].filter(x=>x.confident).length<limit){
   // Try a broader candidate name and the nearby collection in parallel.
   const shortened=name.split(/\s*[,|/]\s*|\s*\(/)[0].trim();
   const hasCoords=Number.isFinite(lat)&&Number.isFinite(lng);
   await Promise.all([name&&!failures.includes('Openverse')&&(country||shortened!==name)?openverse(shortened,false):Promise.resolve(),commons(true),name&&hasCoords?commons(false):Promise.resolve()]);
  }
  const items=[...found.values()].sort((a,b)=>Number(b.confident)-Number(a.confident)||b.score-a.score||a.title.length-b.title.length);
  return {matches:items.filter(x=>x.confident).slice(0,limit),suggestions:items.filter(x=>!x.confident).slice(0,9),failures:[...new Set(failures)]};
 }
 return{search,rank,openverseItem,commonsItem};
});
