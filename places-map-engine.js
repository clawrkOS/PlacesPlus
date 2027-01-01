// MapLibre camera and renderer with a small compatibility surface for the
// existing PlacesPlus map UI. Neither accounts nor saved-data logic lives here.
import {styledMap} from './map-styles.js';
const timeout=(p,ms)=>{let timer;return Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Map engine startup timed out')),ms))]).finally(()=>clearTimeout(timer))};
import {groupNearbyPins} from './pin-clustering.js';
export async function createMapFacade(L,defaultTheme='light'){
 if(new URLSearchParams(location.search).get('mapEngine')==='leaflet')return L;
 const [GL,initialStyle]=await Promise.all([timeout(import('https://unpkg.com/maplibre-gl@6.23.1/dist/maplibre-gl.mjs'),8000),styledMap(defaultTheme)]);
 const vec=point=>L.point(point||[0,0]),ll=coords=>L.latLng(coords),lnglat=coords=>{const p=ll(coords);return[p.lng,p.lat]};
 const boundsOf=b=>L.latLngBounds(b), glBounds=b=>{b=boundsOf(b);return[[b.getWest(),b.getSouth()],[b.getEast(),b.getNorth()]]};
 let uid=0;
 const waitPaint=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,0))));
 class NativeMap extends L.Evented{
  constructor(container,options){
   super();this.container=typeof container==='string'?document.getElementById(container):container;this.options=options;this.layers=new Set();this.panes=new Map();this.geoLayers=new Set();this.theme=defaultTheme;this.themeGen=0;this.activePopup=null;this.hoverPreviewMarker=null;this.hovered=null;this.ready=false;this.hoverFrame=0;this.hoverEvent=null;this.desktopHover=matchMedia('(min-width: 768px) and (hover: hover) and (pointer: fine)');
   this.gl=new GL.Map({container:this.container,style:initialStyle,center:lnglat(options.center),zoom:options.zoom-1,minZoom:options.minZoom-1,maxZoom:options.maxZoom-1,attributionControl:false,pitchWithRotate:false,dragRotate:false,touchPitch:false,maxPitch:0,renderWorldCopies:true,fadeDuration:180});
   // Wheel sensitivity is independent of the default trackpad and touch-pinch rates.
   this.gl.scrollZoom.setWheelZoomRate(1/310);
   this.gl.touchZoomRotate.disableRotation();
   this.basemapReady=new Promise(resolve=>{let timer;const done=()=>{clearTimeout(timer);this.gl.off('load',done);resolve()};this.gl.once('load',done);timer=setTimeout(done,1800)});this.container.classList.add('places-gl-map','leaflet-container');this.container.dataset.mapEngine='maplibre';
   this.attributionControl={setPrefix:()=>this.attributionControl};
   this.credit=document.createElement('div');this.credit.className='leaflet-control-attribution places-gl-credit';this.credit.hidden=true;this.container.append(this.credit);this.setCredits(defaultTheme);
   this.creditButton=document.createElement('button');this.creditButton.type='button';this.creditButton.id='mapCreditsShortcut';this.creditButton.className='map-credits-shortcut';this.creditButton.setAttribute('aria-label','Map sources and credits');this.creditButton.title='Map sources and credits';this.creditButton.innerHTML='<span aria-hidden="true">i</span>';this.container.append(this.creditButton);
   for(const event of ['pointerdown','mousedown','touchstart','dblclick'])this.creditButton.addEventListener(event,e=>e.stopPropagation());
   this.creditButton.addEventListener('click',e=>{e.stopPropagation();this.container.dispatchEvent(new CustomEvent('openmapcredits'));});
   // Full attribution remains a one-action settings disclosure and is included in exported snapshots.
   for(const type of ['movestart','moveend','zoom','zoomend','resize'])this.gl.on(type,e=>{if(type==='movestart'){this.clearHover(e);this.hidePinPreview();}this.fire(type,e)});
   this.gl.on('style.load',()=>{this.ready=true;for(const group of this.geoLayers)group.sync();});
   this.gl.on('idle',()=>{this.ready=true;for(const group of this.geoLayers)if(!this.gl.getSource(group.id)||!this.gl.getLayer(group.fillId))group.sync();else group.flush();});
   this.gl.on('click',e=>this.dispatch('click',e));
   this.gl.on('mousemove',e=>{if(!this.desktopHover.matches||this.gl.isMoving()||this.toolActive?.())return;this.hoverEvent=e;if(!this.hoverFrame)this.hoverFrame=requestAnimationFrame(()=>{this.hoverFrame=0;const event=this.hoverEvent;this.hoverEvent=null;if(event&&!this.gl.isMoving())this.dispatch('mousemove',event)});});
   this.gl.on('mouseout',e=>this.clearHover(e));
   this.gl.on('contextmenu',e=>{e.originalEvent?.preventDefault();this.fire('contextmenu',this.event(e))});
   this.gl.on('error',e=>{if(e.error)console.warn('Map source:',e.error.message);});
  }
  event(e){return {originalEvent:e.originalEvent,latlng:e.lngLat?L.latLng(e.lngLat.lat,e.lngLat.lng):this.getCenter(),containerPoint:e.point?L.point(e.point.x,e.point.y):this.getSize().divideBy(2)}}
  clearHover(e){if(this.hoverFrame)cancelAnimationFrame(this.hoverFrame);this.hoverFrame=0;this.hoverEvent=null;if(this.hovered){this.hovered.fire('mouseout',this.event(e||{}));this.hovered=null;}}
  dispatch(type,e){
   if(e.originalEvent?.target?.closest?.('.maplibregl-marker,.maplibregl-popup'))return;
   if(type==='click'&&this.toolTap?.(this.event(e).latlng))return;
   let hit=null;
   for(const group of this.geoLayers){
    if(!group.interactive||!group.isHitEnabled()||!this.gl.getLayer(group.fillId))continue;
    const f=this.gl.queryRenderedFeatures(e.point,{layers:[group.fillId]})[0];
    if(f){hit=group.features[Number(f.properties.ppIndex)];if(hit)break;}
   }
   const event=this.event(e);
   if(type==='mousemove'){
    if(hit!==this.hovered){this.clearHover(e);if(hit)hit.fire('mouseover',event);this.hovered=hit;}
    if(hit)hit.fire('mousemove',event);return;
   }
   this.closePopup();
   if(hit)hit.fire('click',event);
   else this.fire('click',event);
  }
  getContainer(){return this.container}
  getCenter(){const p=this.gl.getCenter();return L.latLng(p.lat,p.lng)}
  getZoom(){return this.gl.getZoom()+1}
  getMinZoom(){return this.gl.getMinZoom()+1}
  getMaxZoom(){return this.gl.getMaxZoom()+1}
  setMinZoom(z){this.gl.setMinZoom(z-1);return this}
  getSize(){return L.point(this.container.clientWidth,this.container.clientHeight)}
  project(p,z=this.getZoom()){return L.CRS.EPSG3857.latLngToPoint(ll(p),z)}
  unproject(p,z=this.getZoom()){return L.CRS.EPSG3857.pointToLatLng(vec(p),z)}
  latLngToContainerPoint(p){const q=this.gl.project(lnglat(p));return L.point(q.x,q.y)}
  containerPointToLatLng(p){const q=this.gl.unproject([vec(p).x,vec(p).y]);return L.latLng(q.lat,q.lng)}
  setView(p,z,o={}){this.gl.jumpTo({center:lnglat(p),zoom: Math.max(this.getMinZoom(),Math.min(this.getMaxZoom(),z))-1});return this}
  flyTo(p,z,o={}){this.gl.flyTo({center:lnglat(p),zoom:Math.max(this.getMinZoom(),Math.min(this.getMaxZoom(),z))-1,duration:(o.duration||.9)*1000,essential:false});return this}
  boundsOptions(o,animate){const a=vec(o.paddingTopLeft||o.padding),b=vec(o.paddingBottomRight||o.padding);return{padding:{top:Math.max(0,a.y),left:Math.max(0,a.x),bottom:Math.max(0,b.y),right:Math.max(0,b.x)},maxZoom:(o.maxZoom||this.getMaxZoom())-1,duration:animate?(o.duration||.9)*1000:0,essential:false};}
  fitBounds(b,o={}){if(boundsOf(b).isValid())this.gl.fitBounds(glBounds(b),this.boundsOptions(o,false));return this}
  flyToBounds(b,o={}){if(boundsOf(b).isValid())this.gl.fitBounds(glBounds(b),this.boundsOptions(o,true));return this}
  getBoundsZoom(b,inside=false,padding=[0,0]){b=boundsOf(b);const d=this.project(b.getSouthEast(),0).subtract(this.project(b.getNorthWest(),0)),s=this.getSize().subtract(vec(padding));const q=[s.x/Math.max(1e-8,Math.abs(d.x)),s.y/Math.max(1e-8,Math.abs(d.y))];return Math.max(this.getMinZoom(),Math.min(this.getMaxZoom(),Math.log2(inside?Math.max(...q):Math.min(...q))))}
  createPane(name){const el=document.createElement('div');el.className='places-gl-pane';el.style.pointerEvents='none';el.setAttribute('aria-hidden','true');this.container.append(el);this.panes.set(name,el);return el}
  addLayer(layer){if(!this.layers.has(layer)){this.layers.add(layer);layer.onAdd?.(this);}return this}
  removeLayer(layer){if(this.layers.delete(layer))layer.onRemove?.(this);return this}
  eachLayer(fn){this.layers.forEach(fn);this.geoLayers.forEach(g=>g.features.forEach(fn));return this}
  hasLayer(layer){return this.layers.has(layer)}
  hidePinPreview(){const marker=this.hoverPreviewMarker;this.hoverPreviewMarker=null;if(marker){clearTimeout(marker.hoverTimer);marker.hoverTimer=0;marker.hoverPopup?.remove();marker.hoverPopup=null;}}
  closePopup(){this.hidePinPreview();this.activePopup?.remove();return this}
  setCredits(mode){this.credit.innerHTML=(mode==='satellite'?'Powered by <a href="https://www.esri.com/">Esri</a> · Esri World Imagery and contributors · ':'')+'<a href="https://openfreemap.org/">OpenFreeMap</a> · © <a href="https://openmaptiles.org/">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}
  async setTheme(mode){
   const gen=++this.themeGen;if(mode===this.theme)return;await waitPaint();
   try{const style=await styledMap(mode);if(gen!==this.themeGen)return;
    // Street themes share every source, layer and layout. Recolor in place so
    // switching light/dark cannot restart vector tile loading or rebuild overlays.
    if(this.theme!=='satellite'&&mode!=='satellite'&&style.layers.every(layer=>this.gl.getLayer(layer.id))){
     let recolored=false;
     try{
      for(const layer of style.layers)for(const [key,value] of Object.entries(layer.paint||{})){
       if(key.endsWith('-color')&&JSON.stringify(this.gl.getPaintProperty(layer.id,key))!==JSON.stringify(value))this.gl.setPaintProperty(layer.id,key,value);
      }
      recolored=true;
     }catch{}
     if(recolored){this.theme=mode;this.setCredits(mode);return}
    }
    // Satellite changes the base imagery, while keeping saved/region overlays.
    for(const group of this.geoLayers)group.inject(style);
    this.ready=false;this.gl.setStyle(style,{diff:true});this.theme=mode;this.setCredits(mode);
   }catch(e){console.warn('Map style unavailable',e)}
  }
  captureCanvas(){return new Promise((resolve,reject)=>{this.gl.once('render',()=>{try{resolve(this.gl.getCanvas().toDataURL('image/png'))}catch(e){reject(e)}});this.gl.triggerRepaint()})}
 }
 class Feature extends L.Evented{
  constructor(group,feature,index,style){super();this.group=group;this.feature=feature;this.index=index;this.style=style||{};}
  setStyle(style){const next={...this.style,...style};if(Object.keys(next).some(k=>next[k]!==this.style[k])){this.style=next;this.group.schedule(this);}return this}
  getBounds(){if(!this.bounds){const b=L.latLngBounds([]);const visit=a=>{if(typeof a[0]==='number'){b.extend([a[1],a[0]]);return}for(const part of a)visit(part)};visit(this.feature.geometry.coordinates);this.bounds=b;}return this.bounds}
 }
 class GeoLayer{
  constructor(data,options={}){
   this.options=options;this.interactive=options.interactive!==false;this.id='pp-geo-'+(++uid);this.fillId=this.id+'-fill';this.lineId=this.id+'-line';this.dirty=new Set();this.features=(data.type==='FeatureCollection'?data.features:[data.type==='Feature'?data:{type:'Feature',properties:{},geometry:data}]).map((f,i)=>{
    const child=new Feature(this,f,i,typeof options.style==='function'?options.style(f):options.style);options.onEachFeature?.(f,child);return child;
   });
  }
  addTo(map){map.addLayer(this);return this}
  isHitEnabled(){return !this.pane?.classList.contains('is-local-scale')&&this.options.interactive!==false}
  opacity(){return this.pane?Number(this.pane.style.opacity||1):1}
  getBounds(){const b=L.latLngBounds([]);for(const f of this.features)b.extend(f.getBounds());return b}
  setStyle(style){for(const f of this.features)f.setStyle(typeof style==='function'?style(f.feature):style);return this}
  resetStyle(f){f.setStyle(typeof this.options.style==='function'?this.options.style(f.feature):this.options.style||{});return this}
  properties(f){const s=f.style;return{ppIndex:f.index,fillColor:s.fillColor||s.color||'#fff',strokeColor:s.color||'#fff',fillOpacity:s.fillOpacity??.1,lineOpacity:s.opacity??1,lineWidth:s.weight??1}}
  data(){return this.sourceData??=( {type:'FeatureCollection',features:this.features.map(f=>({type:'Feature',id:f.index,geometry:f.feature.geometry,properties:this.properties(f)}))} )}
  value(key){return ['coalesce',['feature-state',key],['get',key]]}
  opacityExpression(key){return this.options.pane==='countryStatusPane'?['interpolate',['linear'],['zoom'],4,this.value(key),7,0]:['*',this.value(key),this.opacity()]}
  specs(){const zoomLimit=this.options.pane==='countryStatusPane'?{maxzoom:7}:{};return[{id:this.fillId,type:'fill',source:this.id,...zoomLimit,paint:{'fill-color':this.value('fillColor'),'fill-opacity':this.opacityExpression('fillOpacity')}},{id:this.lineId,type:'line',source:this.id,...zoomLimit,paint:{'line-color':this.value('strokeColor'),'line-opacity':this.opacityExpression('lineOpacity'),'line-width':this.value('lineWidth')}}]}
  sourceSpec(){return{type:'geojson',data:this.data(),...(this.options.pane==='countryStatusPane'?{maxzoom:7}:{})}}
  inject(style){style.sources[this.id]=this.sourceSpec();for(const f of this.features)this.dirty.add(f);const i=style.layers.findIndex(l=>l.type==='symbol');style.layers.splice(i<0?style.layers.length:i,0,...this.specs())}
  onAdd(map){this.map=map;this.pane=map.panes.get(this.options.pane);map.geoLayers.add(this);if(this.pane&&this.options.pane!=='countryStatusPane'){this.observer=new MutationObserver(()=>this.updateOpacity());this.observer.observe(this.pane,{attributes:true,attributeFilter:['style','class']});}this.sync()}
  updateOpacity(){const gl=this.map?.gl;if(!gl)return;const o=this.opacity();if(gl.getLayer(this.fillId))gl.setPaintProperty(this.fillId,'fill-opacity',['*',this.value('fillOpacity'),o]);if(gl.getLayer(this.lineId))gl.setPaintProperty(this.lineId,'line-opacity',['*',this.value('lineOpacity'),o]);}
  sync(){const gl=this.map?.gl;if(!gl||!this.map.ready)return;try{if(!gl.getSource(this.id))gl.addSource(this.id,this.sourceSpec());const before=gl.getStyle().layers.find(l=>l.type==='symbol')?.id;for(const spec of this.specs())if(!gl.getLayer(spec.id))gl.addLayer(spec,before);this.flush();}catch(e){console.warn('Map overlay:',e.message)}}
  schedule(feature){this.dirty.add(feature);if(!this.map||this.frame)return;this.frame=requestAnimationFrame(()=>{this.frame=0;this.flush()});}
  flush(){const gl=this.map?.gl;if(!gl?.getSource(this.id))return;for(const f of this.dirty)gl.setFeatureState({source:this.id,id:f.index},this.properties(f));this.dirty.clear();}
  onRemove(map){this.observer?.disconnect();if(this.frame)cancelAnimationFrame(this.frame);this.frame=0;map.geoLayers.delete(this);const gl=map.gl;for(const id of [this.lineId,this.fillId])if(gl.getLayer(id))gl.removeLayer(id);if(gl.getSource(this.id))gl.removeSource(this.id);this.map=null;}
 }
 class Marker extends L.Evented{
  constructor(coords,options={}){super();this.coords=ll(coords);this.options=options;this.el=document.createElement('div');this.el.classList.add('places-gl-pin');this.offset=[0,0];this.setIcon(options.icon);}
  setIcon(icon){this.options.icon=icon;const o=icon?.options||icon||{},size=vec(o.iconSize||[40,46]),anchor=vec(o.iconAnchor||[size.x/2,size.y/2]);const nativeClasses=[...this.el.classList].filter(c=>c.startsWith('maplibregl-marker'));this.el.className=['places-gl-pin','leaflet-marker-icon',...nativeClasses,o.className||''].join(' ');this.el.innerHTML=o.html||'';this.el.style.width=size.x+'px';this.el.style.height=size.y+'px';this.el.style.zIndex=10+(this.options.zIndexOffset||0);this.offset=[size.x/2-anchor.x,size.y/2-anchor.y];this.el.title=this.options.hoverPreview?'':(this.options.title||'');if(this.options.placesSavedRef)this.el.dataset.mapToolsPlace=JSON.stringify([this.options.placesSavedRef.country,this.options.placesSavedRef.spotId]);if(this.options.interactive===false){this.el.style.pointerEvents='none';this.el.tabIndex=-1;}else{this.el.style.pointerEvents='auto';this.el.tabIndex=0;this.el.setAttribute('role','button');this.el.setAttribute('aria-label',this.options.title||this.el.textContent.trim()||'Map pin');}this.native?.setOffset(this.offset);return this}
  getElement(){return this.el}
  getLatLng(){return this.coords}
  addTo(map){map.addLayer(this);return this}
  onAdd(map){this.map=map;this.native=new GL.Marker({element:this.el,anchor:'center',offset:this.offset}).setLngLat(lnglat(this.coords)).addTo(map.gl);this.el.onclick=e=>{e.stopPropagation();if(this.options.interactive===false)return;map.hidePinPreview();if(this.options.placesSavedRef&&map.toolPinTap?.(this.options.placesSavedRef))return;this.fire('click',{originalEvent:e,latlng:this.coords});if(this.popup){if(this.popup.native?.isOpen())this.popup.native.remove();else this.openPopup()}};this.el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();this.el.click()}};this.el.onpointerenter=e=>{if(e.pointerType==='mouse')this.schedulePreview()};this.el.onpointerleave=()=>{if(map.hoverPreviewMarker===this)map.hidePinPreview()};return this}
  onRemove(){if(this.map?.hoverPreviewMarker===this)this.map.hidePinPreview();if(this.popup?.native?.isOpen())this.popup.native.remove();this.native?.remove();this.native=null;this.lastClusterOffset=null;this.map=null;}
  bindPopup(html,options){this.popup={html,options:{...options},getElement:()=>this.popup.native?.getElement()};this.el.setAttribute('aria-expanded','false');return this}
  getPopup(){return this.popup}
  schedulePreview(){const map=this.map,info=this.options.hoverPreview;if(!map||!info||!map.desktopHover.matches||map.activePopup||map.gl.isMoving()||map.toolActive?.())return;
   map.hidePinPreview();map.hoverPreviewMarker=this;
   this.hoverTimer=setTimeout(()=>{this.hoverTimer=0;if(this.map!==map||map.hoverPreviewMarker!==this||map.activePopup||map.gl.isMoving()||!this.el.matches(':hover')){if(map.hoverPreviewMarker===this)map.hidePinPreview();return;}
    const card=document.createElement('div');card.className='places-pin-preview-card';card.setAttribute('aria-hidden','true');
    const media=document.createElement('span');media.className='places-pin-preview-media';const glyph=info.glyph?document.createElement('i'):document.createElement('span');if(info.glyph)glyph.className='fa-solid fa-'+info.glyph;else glyph.textContent=info.emoji||'•';media.append(glyph);
    if(info.photo){const img=document.createElement('img');img.alt='';img.width=44;img.height=44;img.decoding='async';img.referrerPolicy='no-referrer';img.addEventListener('error',()=>img.remove(),{once:true});img.src=info.photo;media.append(img);}
    const text=document.createElement('span');text.className='places-pin-preview-text';const name=document.createElement('strong');name.textContent=info.name;const caption=document.createElement('small');caption.textContent=info.category+(info.country?' · '+info.country:'');text.append(name,caption);card.append(media,text);
    this.hoverPopup=new GL.Popup({closeButton:false,closeOnClick:false,focusAfterOpen:false,anchor:'bottom',offset:this.popupOffset(),maxWidth:'240px',className:'places-gl-hover-preview'}).setDOMContent(card).setLngLat(lnglat(this.coords)).addTo(map.gl);
   },850);
  }
  popupOffset(offset=this.lastClusterOffset||this.offset){return [offset[0],offset[1]-(this.el.offsetHeight||46)/2-8]}
  openPopup(){if(!this.map||!this.popup||this.popup.native?.isOpen())return this;const map=this.map,p=this.popup;map.closePopup();const body=document.createElement('div');body.className='leaflet-popup-content';body.innerHTML=p.html;
   const a=vec(p.options.autoPanPaddingTopLeft||[16,88]),b=vec(p.options.autoPanPaddingBottomRight||[16,16]);
   body.style.setProperty('--spot-popup-max-height',Math.max(96,Math.min(680,map.getSize().y-a.y-b.y-(this.el.offsetHeight||46)-16))+'px');
   // Let the native popup choose a side when a tall card cannot fit above its marker.
   // Every anchor accounts for the original pin's true hitbox and gap.
   const offset=this.lastClusterOffset||this.offset,halfH=(this.el.offsetHeight||46)/2+8,halfW=(this.el.offsetWidth||40)/2+8;
   const [ox,oy]=offset,up=[ox,oy-halfH],down=[ox,oy+halfH],left=[ox-halfW,oy],right=[ox+halfW,oy];
   const offsets={bottom:up,top:down,left:right,right:left,'bottom-left':[ox+halfW,oy-halfH],'bottom-right':[ox-halfW,oy-halfH],'top-left':[ox+halfW,oy+halfH],'top-right':[ox-halfW,oy+halfH],center:[ox,oy]};
   const popup=new GL.Popup({closeButton:false,closeOnClick:false,focusAfterOpen:false,offset:offsets,maxWidth:(p.options.maxWidth||340)+'px',className:'places-gl-popup'}).setDOMContent(body).setLngLat(lnglat(this.coords)).addTo(map.gl);p.native=popup;map.activePopup=popup;this.el.setAttribute('aria-expanded','true');
   const el=popup.getElement(),content=el.querySelector('.maplibregl-popup-content');content?.classList.add('leaflet-popup-content-wrapper');
   const escape=e=>{if(e.key==='Escape'&&popup.isOpen()){e.preventDefault();e.stopPropagation();popup.remove();if(this.el.isConnected)this.el.focus({preventScroll:true})}};
   map.container.addEventListener('keydown',escape);
   popup.on('close',()=>{map.container.removeEventListener('keydown',escape);this.el.setAttribute('aria-expanded','false');if(map.activePopup===popup)map.activePopup=null;this.fire('popupclose',{popup:p});});this.fire('popupopen',{popup:p});map.fire('popupopen',{popup:p});
   requestAnimationFrame(()=>requestAnimationFrame(()=>{if(!popup.isOpen()||map.gl.isMoving())return;const rect=el.getBoundingClientRect(),pin=this.el.getBoundingClientRect(),bounds=map.container.getBoundingClientRect();const top=Math.min(rect.top,pin.top),bottom=Math.max(rect.bottom,pin.bottom),left=Math.min(rect.left,pin.left),right=Math.max(rect.right,pin.right);let x=0,y=0;if(left<bounds.left+a.x)x=left-bounds.left-a.x;else if(right>bounds.right-b.x)x=right-bounds.right+b.x;if(top<bounds.top+a.y)y=top-bounds.top-a.y;else if(bottom>bounds.bottom-b.y)y=bottom-bounds.bottom+b.y;if(x||y)map.gl.panBy([x,y],{duration:200});}));return this}

 }
 class Cluster{
  constructor(opts){this.options=opts;this.markers=new Set();this.visible=new Set();this.clusterMarkers=new Map();this.ids=new WeakMap();this.nextId=0;this.forced=null;this.expanded=null;}
  onAdd(map){this.map=map;
   this.moveStart=()=>{this.expanded=null;if(!this.forced?.popup?.native?.isOpen())this.forced=null;};
   this.refreshBound=()=>this.refresh();
   map.on('movestart',this.moveStart);map.on('zoom moveend resize',this.refreshBound);this.refresh();
  }
  onRemove(map){map.off('movestart',this.moveStart);map.off('zoom moveend resize',this.refreshBound);this.map=null;this.forced=null;this.expanded=null;for(const m of this.visible)m.onRemove();for(const m of this.clusterMarkers.values())m.onRemove();this.visible.clear();this.clusterMarkers.clear();this.map=null;}
  hasLayer(m){return this.markers.has(m)}
  addLayers(arr){for(const m of arr){this.markers.add(m);if(!this.ids.has(m)){this.ids.set(m,++this.nextId);m.on('popupclose',()=>{if(this.forced===m)this.forced=null;queueMicrotask(()=>{if(this.map&&this.markers.has(m))this.refresh();});});}}this.refresh();return this}
  removeLayers(arr){for(const m of arr){this.markers.delete(m);if(this.forced===m)this.forced=null;}this.expanded=null;this.refresh();return this}
  zoomToShowLayer(m,done){this.forced=m;this.refresh();done();}
  refresh(){if(!this.map)return;const map=this.map,r=this.options.maxClusterRadius||42,s=map.getSize(),desired=new Set(),points=[];
   // Spatial hash is only a neighbor lookup, never the grouping boundary.
   // Use fractional zoom and compare actual screen distances across adjacent cells.
   for(const m of this.markers){if(m===this.forced||m.popup?.native?.isOpen()||this.expanded?.includes(m)){desired.add(m);continue;}
    const p=map.latLngToContainerPoint(m.coords);if(p.x< -2*r||p.y< -2*r||p.x>s.x+2*r||p.y>s.y+2*r)continue;
    points.push({m,x:p.x,y:p.y});
   }
   const groups=groupNearbyPins(points,r);
   const next=new Map();
   for(const batch of groups){
    if(batch.length===1){desired.add(batch[0].m);continue;}
    const members=batch.map(p=>p.m);
    const key=members.map(m=>this.ids.get(m)).sort((a,b)=>a-b).join(',');
    let marker=this.clusterMarkers.get(key);
    if(!marker){
     const cx=batch.reduce((n,p)=>n+p.x,0)/batch.length,cy=batch.reduce((n,p)=>n+p.y,0)/batch.length;
     const center=map.containerPointToLatLng([cx,cy]);
     const icon=this.options.iconCreateFunction({getChildCount:()=>members.length});
     marker=new Marker(center,{icon,title:members.length+' saved places'});
     marker.on('click',()=>{if(map.getZoom()>=16){this.expanded=members;this.refresh();}else map.flyTo(marker.coords,Math.min(18,map.getZoom()+2),{duration:.55})});
    }
    next.set(key,marker);
   }
   // Remove outgoing representations before adding incoming ones: never display
   // an individual pin and its cluster in the same frame. Reuse unchanged bubbles.
   for(const m of this.visible)if(!desired.has(m))m.onRemove();
   for(const [key,m] of this.clusterMarkers)if(!next.has(key))m.onRemove();
   for(const m of desired)if(!this.visible.has(m))m.onAdd(map);
   for(const [key,m] of next)if(!this.clusterMarkers.has(key))m.onAdd(map);
   this.visible=desired;this.clusterMarkers=next;
   for(const m of desired){let offset=m.offset;if(this.expanded?.includes(m)){const i=this.expanded.indexOf(m),count=this.expanded.length,angle=(i/count)*Math.PI*2-Math.PI/2,radius=Math.max(40,count*8);offset=[m.offset[0]+Math.cos(angle)*radius,m.offset[1]+Math.sin(angle)*radius];}if(!m.lastClusterOffset||offset[0]!==m.lastClusterOffset[0]||offset[1]!==m.lastClusterOffset[1]){m.native?.setOffset(offset);m.lastClusterOffset=offset;if(m.popup?.native?.isOpen())m.popup.native.setOffset(m.popupOffset(offset));}}
  }
 }
 const facade=Object.create(L);
 Object.assign(facade,{nativeEngine:true,map:(id,opts)=>new NativeMap(id,opts),geoJSON:(data,opts)=>new GeoLayer(data,opts),marker:(coords,opts)=>new Marker(coords,opts),markerClusterGroup:opts=>new Cluster(opts),mapThemes:Object.fromEntries(['light','dark','satellite'].map(mode=>[mode,{addTo(map){map.setTheme(mode);return this}}]))});
 return facade;
}
