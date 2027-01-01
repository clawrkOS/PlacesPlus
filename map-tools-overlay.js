/* PlacesPlus: display-only map sketches. Manual legs are straight planning
   lines; a flight arc is a visual screen-space curve, not a real flight path. */
(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    else root.PlacesMapToolsOverlay=api;
})(typeof globalThis==='object'?globalThis:this,function(){
    'use strict';
    const SVG_NS='http://www.w3.org/2000/svg',EPS=1e-8;
    const finite=Number.isFinite,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
    const mod=(n,d)=>((n%d)+d)%d;
    const wrap=lng=>mod(lng+180,360)-180;
    const shortest=(from,to)=>{const d=mod(to-from+180,360)-180;return d===-180&&to-from>0?180:d};
    const point=p=>p&&finite(p.lat)&&finite(p.lng)&&Math.abs(p.lat)<=90?{lat:p.lat,lng:wrap(p.lng)}:null;
    const clean=points=>{
        if(!Array.isArray(points)||points.length>10000)return [];
        const out=points.map(point);
        return out.every(Boolean)?out:[];
    };
    const modeOf=mode=>{
        const m=String(mode||'').toLowerCase();
        if(['flight','fly','plane','air','airplane','aircraft'].includes(m))return 'flight';
        if(['walk','walking','foot','hike','hiking','pedestrian'].includes(m))return 'walk';
        if(['cycle','cycling','bicycle','bike','biking'].includes(m))return 'cycle';
        if(['train','rail','railway','transit','tram','metro','subway'].includes(m))return 'train';
        if(['boat','ferry','sailing','ship','sea','water'].includes(m))return 'boat';
        if(['bus','coach'].includes(m))return 'bus';
        if(['drive','driving','car','road','motorcycle','motorbike'].includes(m))return 'car';
        return 'ground';
    };
    function unwrapPath(points,centerLng){
        let reference=finite(centerLng)?centerLng:0;
        return clean(points).map(p=>{
            const lng=reference+shortest(reference,p.lng);reference=lng;
            return {lat:p.lat,lng};
        });
    }
    function camera(map){
        try{
            const center=map.getCenter(),size=map.getSize();
            if(!center||!size||![center.lat,center.lng,size.x,size.y].every(finite)||size.x<=0||size.y<=0)return null;
            const zoom=map.getZoom?.();
            return {center:{lat:center.lat,lng:center.lng},w:size.x,h:size.y,zoom:finite(zoom)?zoom:-1};
        }catch{return null;}
    }
    function worldWidth(map,cam){
        try{
            const a=map.project?.([0,0]),b=map.project?.([0,360]);
            if(a&&b&&finite(b.x-a.x)&&Math.abs(b.x-a.x)>1)return Math.abs(b.x-a.x);
        }catch{}
        try{
            const a=map.latLngToContainerPoint([0,cam.center.lng]),b=map.latLngToContainerPoint([0,cam.center.lng+360]);
            if(a&&b&&finite(b.x-a.x)&&Math.abs(b.x-a.x)>1)return Math.abs(b.x-a.x);
        }catch{}
        return cam.zoom>=0?256*Math.pow(2,cam.zoom):0;
    }
    function projector(map,cam){
        const width=worldWidth(map,cam);
        let cx=cam.w/2;
        try{const centerPx=map.latLngToContainerPoint([cam.center.lat,cam.center.lng]);if(finite(centerPx?.x))cx=centerPx.x;}catch{}
        const project=p=>{
            try{
                const coord=[clamp(p.lat,-85.05112878,85.05112878),p.lng];
                const raw=map.latLngToContainerPoint(coord);
                if(!raw||!finite(raw.x)||!finite(raw.y))return null;
                let x=raw.x;
                if(width>1){
                    // Both wrapped and unwrapped project() implementations are
                    // supported, using the visible camera center as reference.
                    const target=cx+(p.lng-cam.center.lng)*width/360;
                    x+=Math.round((target-x)/width)*width;
                }
                return {x,y:raw.y};
            }catch{return null;}
        };
        return {width,project};
    }
    function flightControl(a,b){
        const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
        if(len<EPS)return {x:a.x,y:a.y};
        let nx=dy/len,ny=-dx/len;
        // Prefer the upper side of a chord. Vertical legs bend consistently
        // to the right so every nonzero leg remains visibly curved.
        if(ny>EPS||(Math.abs(ny)<=EPS&&nx<0)){nx=-nx;ny=-ny;}
        const lift=Math.min(260,len*.42);
        return {x:(a.x+b.x)/2+nx*lift,y:(a.y+b.y)/2+ny*lift};
    }
    function curveMid(a,c,b){return{x:(a.x+2*c.x+b.x)/4,y:(a.y+2*c.y+b.y)/4};}
    const fmt=n=>String(Math.round(n*100)/100);
    const xy=p=>fmt(p.x)+' '+fmt(p.y);
    function geometry(points,flight=false,closed=false){
        if(!points.length)return null;
        let d='M'+xy(points[0]),minX=points[0].x,maxX=points[0].x,minY=points[0].y,maxY=points[0].y,legs=[];
        const include=p=>{minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);};
        for(let i=1;i<points.length;i++){
            const a=points[i-1],b=points[i];include(b);
            let control=null,mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
            if(flight){control=flightControl(a,b);include(control);d+=' Q'+xy(control)+' '+xy(b);mid=curveMid(a,control,b);}
            else d+=' L'+xy(b);
            legs.push({mid,length:Math.hypot(b.x-a.x,b.y-a.y),angle:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI});
        }
        if(closed&&points.length>=3)d+=' Z';
        return {d,points,legs,minX,maxX,minY,maxY};
    }
    function copyOffsets(g,world,viewportWidth,viewportHeight,margin=28){
        if(!g||g.maxY<-margin||g.minY>viewportHeight+margin)return [];
        if(!finite(world)||world<=1)return g.maxX<-margin||g.minX>viewportWidth+margin?[]:[0];
        let low=Math.ceil((-margin-g.maxX)/world),high=Math.floor((viewportWidth+margin-g.minX)/world);
        if(low>high)return [];
        // Avoid pathological allocations if a tiny mock world or extreme
        // route winding would otherwise require hundreds of repeated copies.
        if(high-low+1>11){
            const k=Math.round((viewportWidth/2-(g.minX+g.maxX)/2)/world);
            low=Math.max(low,k-5);high=Math.min(high,k+5);
        }
        const out=[];for(let k=low;k<=high;k++)out.push(k===0?0:k*world);
        return out;
    }
    function snapshot(data){
        const routes=Array.isArray(data?.routes)?data.routes.slice(0,200).map(r=>({mode:modeOf(r?.mode),points:clean(r?.points)})).filter(r=>r.points.length):[];
        return {routes,measure:clean(data?.measure),polygon:clean(data?.polygon),closed:data?.closed!==false};
    }
    const ICONS={
        // Short SVG line drawings on 16×16 local coordinates; no external font.
        flight:['M1 7.5l5.8-.8L10 2l1.5.3L10 7l4 0.9v1.3l-4 .8 1.5 4.5-1.5.3-3.2-4.7L1 9.3z','fill'],
        car:['M2 10v-2l1.5-3.4h9L14 8v2.7 M2 8h12 M2 11h12 M4 11v1 M12 11v1 M4.4 9.5h.2 M11.4 9.5h.2'],
        bus:['M3 12V4q0-1.4 1.5-1.4h7Q13 2.6 13 4v8z M3 7.5h10 M5 10h.2 M11 10h.2 M5 12v1.5 M11 12v1.5'],
        walk:['M8 3.1a1 1 0 1 0 0 .1 M7 5l-1.4 3.2-3 1.4 M7 5l2 2.2 2.5.7 M6 8.5l2.5 2.1 2 3.1 M6 9l-1.1 4.7'],
        cycle:['M4 8.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6 M12 8.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6 M4 11.5l3-6 2.5 6H4 M9.5 11.5h2.5L10 4h2 M5.5 5.5H8'],
        train:['M4 12V4q0-2 2-2h4q2 0 2 2v8z M4 7.5h8 M6.2 10h.2 M9.6 10h.2 M5.5 12l-1 2 M10.5 12l1 2'],
        boat:['M2.5 10l5.5-2.3 5.5 2.3-2 3.4h-7z M8 7.4V3 M6 6.8V4.8h4v2 M2.5 14.3h11'],
        ground:['M2 8h12 M11 5l3 3-3 3']
    };
    function create({map,container}={}){
        if(!map||!container||typeof container.appendChild!=='function')throw TypeError('Map and container are required.');
        const doc=container.ownerDocument||document,win=doc.defaultView||globalThis;
        const svg=doc.createElementNS(SVG_NS,'svg');
        svg.setAttribute('class','places-map-tools-overlay');svg.setAttribute('aria-hidden','true');
        svg.setAttribute('focusable','false');svg.setAttribute('role','presentation');svg.setAttribute('pointer-events','none');
        // Inline positioning protects the map even before the optional CSS
        // has loaded. The CSS reinforces contrast, stacking and interaction.
        Object.assign(svg.style,{position:'absolute',left:'0px',top:'0px',overflow:'hidden',pointerEvents:'none',userSelect:'none'});
        let layer=null,engine='generic';
        const place=()=>{
            const canvas=container.querySelector?.('.maplibregl-canvas-container .maplibregl-canvas');
            if(canvas?.parentElement){
                layer=canvas.parentElement;engine='maplibre';
                if(svg.parentElement!==layer||canvas.nextElementSibling!==svg)layer.insertBefore(svg,canvas.nextSibling);
            }else{
                let pane=null;
                try{pane=map.getPane?.('overlayPane');}catch{}
                if(pane&&container.contains(pane)){engine='leaflet';layer=pane;if(svg.parentElement!==pane)pane.appendChild(svg);}
                else{engine='generic';layer=container;if(svg.parentElement!==container)container.appendChild(svg);}
            }
            svg.dataset.engine=engine;
            svg.classList.toggle('leaflet-zoom-animated',engine==='leaflet');
        };
        place();
        const element=(tag,attrs={})=>{
            const el=doc.createElementNS(SVG_NS,tag);
            for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));
            return el;
        };
        let data=snapshot(),frame=0,dirty=true,destroyed=false,lastSignature='',listeners=[],leafletZoom=false;
        let playback=null,playbackPaths=[],playbackMarker=null,playbackMode='',playbackCamera=null;
        function removePlaybackMarker(){playbackMarker?.remove();playbackMarker=null;playbackMode='';}
        function drawPlayback(){
            if(!playback||!playbackCamera){removePlaybackMarker();return;}
            const cam=playbackCamera,paths=playbackPaths[playback.index]||[];
            let chosen=null;
            for(const entry of paths){
                try{
                    const distance=entry.length*playback.progress,p=entry.path.getPointAtLength(distance);
                    const x=p.x+entry.dx,y=p.y;
                    if(x< -16||x>cam.w+16||y< -16||y>cam.h+16)continue;
                    const score=Math.abs(x-cam.w/2)+Math.abs(y-cam.h/2);
                    if(!chosen||score<chosen.score)chosen={entry,x,y,distance,score};
                }catch{}
            }
            if(!chosen){removePlaybackMarker();return;}
            const {entry,x,y,distance}=chosen,mode=entry.mode;
            if(!playbackMarker||playbackMode!==mode){
                removePlaybackMarker();playbackMode=mode;
                playbackMarker=element('g',{'data-route-playback-marker':mode,class:'places-tools-playback-marker'});
                playbackMarker.appendChild(element('circle',{cx:0,cy:0,r:12,class:'places-tools-playback-disc'}));
                const glyph=element('g',{'data-playback-glyph':'','transform':'translate(-8 -8)'});
                const [d,fill]=ICONS[mode]||ICONS.ground;
                glyph.appendChild(element('path',{d,class:fill?'places-tools-playback-fill':'places-tools-playback-stroke'}));playbackMarker.appendChild(glyph);
                svg.appendChild(playbackMarker);
            }
            playbackMarker.setAttribute('transform','translate('+fmt(x)+' '+fmt(y)+')');
            if(mode==='flight'){
                try{
                    const a=entry.path.getPointAtLength(Math.max(0,distance-1)),b=entry.path.getPointAtLength(Math.min(entry.length,distance+1));
                    const angle=Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;
                    playbackMarker.querySelector('[data-playback-glyph]')?.setAttribute('transform','rotate('+fmt(angle)+') translate(-8 -8)');
                }catch{}
            }
        }
        function drawPlaybackLengths(){
            for(const entry of playbackPaths[playback?.index]||[]){
                if(entry.measured)continue;
                try{entry.length=entry.path.getTotalLength();entry.measured=true;}catch{}
            }
        }
        function setPlayback(next){
            playback=next&&Number.isInteger(next.index)&&next.index>=0&&finite(next.progress)?{index:next.index,progress:clamp(next.progress,0,1)}:null;
            svg.classList.toggle('route-playback-active',!!playback);
            if(playback)drawPlaybackLengths();
            drawPlayback();
        }
        const active=()=>data.routes.length||data.measure.length||data.polygon.length;
        const raf=typeof win.requestAnimationFrame==='function'?win.requestAnimationFrame.bind(win):fn=>win.setTimeout(fn,16);
        const caf=typeof win.cancelAnimationFrame==='function'?win.cancelAnimationFrame.bind(win):id=>win.clearTimeout(id);
        function schedule(){
            if(destroyed||frame||!active())return;
            frame=raf(()=>{frame=0;draw();});
        }
        const on=(source,type,fn)=>{
            if(typeof source?.on!=='function')return;
            source.on(type,fn);listeners.push(()=>source.off?.(type,fn));
        };
        for(const type of ['move','zoom','moveend','resize'])on(map,type,schedule);
        on(map,'zoomend',()=>{
            if(leafletZoom){leafletZoom=false;svg.style.transform='';dirty=true;}
            schedule();
        });
        // Leaflet's animated wheel zoom does not emit continuous camera
        // callbacks. During that short CSS animation, transform the existing
        // overlay alongside Leaflet's zoom-animated panes, then reproject.
        on(map,'zoomanim',event=>{
            if(engine!=='leaflet'||!active()||!event?.center||!finite(event.zoom))return;
            const cam=camera(map);if(!cam)return;
            try{
                const scale=map.getZoomScale(event.zoom,cam.zoom),p=map.latLngToContainerPoint(event.center);
                if(!finite(scale)||scale<=0||!finite(p.x)||!finite(p.y))return;
                leafletZoom=true;svg.style.transformOrigin='0 0';
                svg.style.transform='translate('+fmt(cam.w/2-scale*p.x)+'px,'+fmt(cam.h/2-scale*p.y)+'px) scale('+fmt(scale)+')';
            }catch{}
        });
        // MapLibre facade forwards settled camera events; GL's move event
        // also follows animated pans frame by frame. Never create an idle loop.
        if(map.gl){
            on(map.gl,'move',schedule);
            on(map.gl,'render',()=>{if(map.gl.isMoving?.())schedule();});
        }
        let resizeObserver=null;
        if(typeof win.ResizeObserver==='function'){
            resizeObserver=new win.ResizeObserver(()=>schedule());resizeObserver.observe(container);
        }
        function draw(){
            if(destroyed||leafletZoom)return;
            const cam=camera(map);
            if(!cam){svg.replaceChildren();removePlaybackMarker();playbackPaths=[];playbackCamera=null;lastSignature='';return;}
            place();
            let left=0,top=0;
            if(engine==='leaflet'){
                try{const origin=map.containerPointToLayerPoint([0,0]);if(finite(origin?.x)&&finite(origin?.y)){left=origin.x;top=origin.y;}}catch{}
            }
            svg.style.left=fmt(left)+'px';svg.style.top=fmt(top)+'px';
            const signature=[cam.center.lat,cam.center.lng,cam.zoom,cam.w,cam.h,left,top,engine].join('|');
            if(!dirty&&lastSignature===signature)return;
            dirty=false;lastSignature=signature;
            svg.setAttribute('width',cam.w);svg.setAttribute('height',cam.h);svg.setAttribute('viewBox','0 0 '+cam.w+' '+cam.h);
            svg.style.width=cam.w+'px';svg.style.height=cam.h+'px';
            const {project,width}=projector(map,cam),rootGroup=element('g'),iconPositions=[];
            playbackPaths=[];playbackCamera=cam;
            const build=(coordinates,kind,mode,routeIndex)=>{
                const projected=unwrapPath(coordinates,cam.center.lng).map(project);
                if(!projected.length||!projected.every(Boolean))return;
                const g=geometry(projected,mode==='flight',kind==='polygon'&&data.closed);
                for(const dx of copyOffsets(g,width,cam.w,cam.h)){
                    const group=element('g',{'class':'places-map-tools-'+kind+(mode?' is-'+mode:''),'transform':'translate('+fmt(dx)+' 0)','data-tool-kind':kind});
                    if(mode)group.setAttribute('data-route-mode',mode);
                    if(projected.length>=2){
                        if(kind==='polygon'&&data.closed&&projected.length>=3)group.appendChild(element('path',{d:g.d,class:'places-tools-fill'}));
                        group.appendChild(element('path',{d:g.d,class:'places-tools-casing'}));
                        const line=element('path',{d:g.d,class:'places-tools-line'});group.appendChild(line);
                        if(kind==='route'&&Number.isInteger(routeIndex)){
                            group.setAttribute('data-route-index',routeIndex);
                            (playbackPaths[routeIndex]||(playbackPaths[routeIndex]=[])).push({path:line,mode,dx,length:0});
                        }
                    }
                    for(const p of projected){
                        if(p.x+dx< -12||p.x+dx>cam.w+12||p.y< -12||p.y>cam.h+12)continue;
                        group.appendChild(element('circle',{cx:fmt(p.x),cy:fmt(p.y),r:kind==='route'?3:3.4,class:'places-tools-node'}));
                    }
                    if(kind==='route'&&ICONS[mode])for(const leg of g.legs){
                        const x=leg.mid.x+dx,y=leg.mid.y;
                        if(leg.length<64||x<14||x>cam.w-14||y<14||y>cam.h-14||iconPositions.length>=32||iconPositions.some(p=>Math.hypot(p.x-x,p.y-y)<34))continue;
                        iconPositions.push({x,y});
                        const badge=element('g',{class:'places-tools-mode-icon',transform:'translate('+xy(leg.mid)+')'});
                        badge.appendChild(element('circle',{cx:0,cy:0,r:9,class:'places-tools-icon-disc'}));
                        const glyph=element('g',{transform:(mode==='flight'?'rotate('+fmt(leg.angle)+') ':'')+'translate(-8 -8)'});
                        const [d,fill]=ICONS[mode];
                        glyph.appendChild(element('path',{d,class:fill?'places-tools-icon-fill':'places-tools-icon-stroke'}));
                        badge.appendChild(glyph);group.appendChild(badge);
                    }
                    rootGroup.appendChild(group);
                }
            };
            // Draw shaded areas first, then routes, then the active measure
            // so the temporary reading stays visible above planning lines.
            if(data.polygon.length)build(data.polygon,'polygon');
            data.routes.forEach((route,index)=>build(route.points,'route',route.mode,index));
            if(data.measure.length)build(data.measure,'measure');
            removePlaybackMarker();svg.replaceChildren(rootGroup);
            // Cache actual drawn path lengths only on a map/geometry redraw.
            // During playback frames only move one small marker, not the route DOM.
            if(playback)drawPlaybackLengths();
            drawPlayback();
        }
        function render(next){
            if(destroyed)return;
            data=snapshot(next);dirty=true;
            if(!active()){clear();return;}
            schedule();
        }
        function clear(){
            if(frame)caf(frame);frame=0;data=snapshot();playback=null;playbackPaths=[];playbackCamera=null;svg.classList.remove('route-playback-active');removePlaybackMarker();dirty=true;lastSignature='';leafletZoom=false;svg.style.transform='';svg.replaceChildren();
        }
        function destroy(){
            if(destroyed)return;
            clear();destroyed=true;listeners.forEach(off=>{try{off()}catch{}});listeners=[];resizeObserver?.disconnect();svg.remove();
        }
        return {render,setPlayback,clear,destroy};
    }
    return {create,geometry:{unwrapPath,flightControl,curveMid,geometry,copyOffsets,projector,worldWidth,modeOf,snapshot}};
});
