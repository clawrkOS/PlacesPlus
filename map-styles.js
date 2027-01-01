const imagery='https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false';
const styleUrl='https://tiles.openfreemap.org/styles/positron';
let baseStylePromise=null;
async function baseStyle(){
 if(!baseStylePromise)baseStylePromise=fetch(styleUrl,{signal:AbortSignal.timeout(6500)}).then(r=>{if(!r.ok)throw Error('Street style unavailable: '+r.status);return r.json()}).catch(e=>{baseStylePromise=null;throw e});
 return structuredClone(await baseStylePromise);
}
const paintCanvas=document.createElement('canvas').getContext('2d');
function darkColor(value,layerId,key){
 if(typeof value!=='string'||!/^\s*(#|rgba?\(|hsla?\()/i.test(value)||!CSS.supports('color',value))return value;
 paintCanvas.fillStyle='#000000';paintCanvas.fillStyle=value;
 const normalized=paintCanvas.fillStyle;
 let rgb,alpha=1;
 if(/^#[0-9a-f]{6}$/i.test(normalized)){rgb=normalized.slice(1).match(/../g).map(n=>parseInt(n,16))}
 else {const m=normalized.match(/^rgba?\(([^)]+)\)$/);if(!m)return value;const a=m[1].split(/[, ]+/).map(Number);rgb=a.slice(0,3);alpha=a[3]??1;}
 if(rgb.some(n=>!Number.isFinite(n))||alpha===0)return value;
 const lum=(rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722)/255;
 let target=0,palette=[0,0,0];
 if(key==='text-color'||key==='icon-color'){target=92+145*(1-lum);palette=[0,0,0]}
 else if(key.includes('halo')){target=18+18*(1-lum);palette=[0,0,0]}
 else if(/building/i.test(layerId)){target=key.includes('outline')?47+10*(1-lum):43+12*(1-lum);palette=[0,0,0]}
 else if(/water|ocean|river/i.test(layerId)){target=25+8*(1-lum);palette=[0,0,0]}
 else if(/park|forest|grass|wood|landcover|landuse/i.test(layerId)){target=32+10*(1-lum);palette=[0,0,0]}
 else if(/road|highway|bridge|tunnel|rail|transport/i.test(layerId)){
  // Quiet local streets, readable arterial routes. Casings support hierarchy
  // without turning every block into a heavy double-outline.
  const major=/motorway|trunk|primary|major/.test(layerId),medium=/secondary|tertiary/.test(layerId),fine=/path|track|service|rail/.test(layerId),casing=/casing|outline|_case|[-_]background/.test(layerId);
  target=casing?(major?35:29):major?59+9*(1-lum):medium?49+7*(1-lum):fine?35+5*(1-lum):42+6*(1-lum);
  palette=[0,0,0];
 }
 else if(/boundary|admin/i.test(layerId)){target=46+46*(1-lum);palette=[0,0,0]}
 else {target=30+38*(1-lum);palette=[0,0,0]}
 const dark=palette.map(offset=>Math.max(0,Math.min(255,Math.round(target+offset))));
 return 'rgba('+dark.join(',')+','+alpha+')';
}
function colorExpression(value,id,key){
 if(typeof value==='string')return darkColor(value,id,key);
 if(Array.isArray(value))return value.map(v=>colorExpression(v,id,key));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,colorExpression(v,id,key)]));
 return value;
}
function recolor(style,labelsOnly=false){
 style.layers=style.layers.map(layer=>{
   if(labelsOnly&&layer.type!=='symbol')return layer;
   const paint={...layer.paint};
   for(const [key,value] of Object.entries(paint))if(key.endsWith('-color'))paint[key]=colorExpression(value,layer.id,key);
   return {...layer,paint};
 });
 return style;
}
export async function styledMap(mode){
 const style=await baseStyle();
 if(mode==='light')return style;
 if(mode==='dark')return recolor(style);
 const shared=recolor(style,true);
 const imagerySource={type:'raster',tiles:[imagery],tileSize:256,maxzoom:18};
 return {...shared,sources:{...shared.sources,placesplusSatellite:imagerySource},layers:[{id:'satellite-imagery',type:'raster',source:'placesplusSatellite',paint:{'raster-fade-duration':150}},...shared.layers.filter(layer=>layer.type==='symbol')]};
}
