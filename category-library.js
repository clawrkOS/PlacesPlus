/* Private PlacesPlus categories. Built-in IDs stay compatible with existing maps. */
(() => {
  const builtins = Object.freeze({
    cafe:{label:'Cafe & Bar',emoji:'☕',color:'#b0d881',group:'Food & drink'},
    food:{label:'Food',emoji:'🍜',color:'#adf08b',group:'Food & drink'},
    bakery:{label:'Bakery',emoji:'🥐',color:'#d5c291',group:'Food & drink'},
    nightlife:{label:'Nightlife',emoji:'🎵',color:'#b2a3e0',group:'Food & drink'},
    sight:{label:'Sights',emoji:'🏛️',color:'#1cb60e',group:'Culture & sights'},
    museum:{label:'Museums & galleries',emoji:'🖼️',color:'#d7c6a0',group:'Culture & sights'},
    architecture:{label:'Architecture',emoji:'🏙️',color:'#a1c9db',group:'Culture & sights'},
    entertainment:{label:'Entertainment',emoji:'🎬',color:'#c6b3e4',group:'Culture & sights'},
    nature:{label:'Nature',emoji:'🌲',color:'#1cb60e',group:'Outdoors'},
    viewpoint:{label:'Viewpoints',emoji:'⛰️',color:'#9bbf98',group:'Outdoors'},
    beach:{label:'Beaches',emoji:'🏖️',color:'#b2d9da',group:'Outdoors'},
    stay:{label:'Stay',emoji:'🛏️',color:'#daffd6',group:'Travel & services'},
    shopping:{label:'Shopping & markets',emoji:'🛍️',color:'#e2bdca',group:'Travel & services'},
    transport:{label:'Transport',emoji:'🚉',color:'#a0bedc',group:'Travel & services'},
    other:{label:'Other',emoji:'📍',color:'#dbdbdb',group:'Other'}
  });
  const colors=Object.freeze({'#b0d881':'Sage','#adf08b':'Lime','#a0bedc':'Blue','#b2a3e0':'Violet','#d5c291':'Sand','#e2bdca':'Rose','#b2d9da':'Aqua','#dbdbdb':'Silver'});
  const icons=['📍','🏛️','🏙️','🗼','☕','🍜','🥐','🌲','⛰️','🏖️','🖼️','🎬','🎵','🛍️','🚉','🛏️','⭐','📷','🏰','🎮'];
  const norm=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const stem=w=>w.length>4&&w.endsWith('ies')?w.slice(0,-3)+'y':w.length>4&&/(ches|shes|xes|zes)$/.test(w)?w.slice(0,-2):w.length>3&&w.endsWith('s')&&!w.endsWith('ss')?w.slice(0,-1):w;
  const words=s=>norm(s).split(' ').filter(Boolean).map(stem).join(' ');
  const sanitize=raw=>{
    if(!raw||typeof raw.id!=='string'||!/^custom_[a-z0-9-]{8,64}$/i.test(raw.id))return null;
    const label=String(raw.label||'').trim().slice(0,48);if(!label)return null;
    const emoji=icons.includes(raw.emoji)?raw.emoji:'📍';
    const keywords=[...new Set((Array.isArray(raw.keywords)?raw.keywords:[]).map(v=>String(v||'').trim().slice(0,64)).filter(Boolean))].slice(0,16);
    return {id:raw.id,label,emoji,color:Object.hasOwn(colors,String(raw.color).toLowerCase())?String(raw.color).toLowerCase():'#b0d881',group:'Custom',keywords};
  };
  function library(data){const list=[],seen=new Set();const add=v=>{const c=sanitize(v);if(c&&!seen.has(c.id)){seen.add(c.id);list.push(c);}};for(const c of (Array.isArray(data?.customCategories)?data.customCategories:[]))add(c);for(const country of Object.values(data?.countries||{}))for(const sp of Array.isArray(country?.spots)?country.spots:[])add(sp.categoryDefinition);return list;}
  function registry(data){return [...Object.entries(builtins).map(([id,c])=>({id,...c})),...library(data)];}
  function meta(id,data){return Object.hasOwn(builtins,id)?builtins[id]:library(data).find(c=>c.id===id)||builtins.other;}
  function matchCustom(text,data){const hay=' '+words(text)+' ';let best=null,score=0,tied=false;for(const c of library(data)){let matched=0;for(const phrase of [c.label,...c.keywords]){const needle=words(phrase);if(needle&&hay.includes(' '+needle+' '))matched=Math.max(matched,needle.length);}if(matched>score){score=matched;best=c.id;tied=false;}else if(matched&&matched===score&&c.id!==best)tied=true;}return tied?null:best;}
  function mergeCategories(a,b){const out=library(a),seen=new Set(out.map(x=>x.id));for(const c of library(b))if(!seen.has(c.id)){out.push(c);seen.add(c.id);}return out;}
  function shareCategories(data){const copy=JSON.parse(JSON.stringify(data));const used=new Set();for(const country of Object.values(copy.countries||{}))for(const sp of Array.isArray(country?.spots)?country.spots:[])used.add(sp.category);copy.customCategories=library(data).filter(c=>used.has(c.id));return copy;}
  function upsertCustomCategory(data,raw){
    const item=sanitize(raw);if(!item)return null;
    const list=library(data),found=list.findIndex(c=>c.id===item.id);
    if(found<0)list.push(item);else list[found]=item;
    return list;
  }
  window.PlacesCategories={builtins,icons,colors,sanitize,norm,library,registry,meta,matchCustom,mergeCategories,shareCategories,upsertCustomCategory};
})();
