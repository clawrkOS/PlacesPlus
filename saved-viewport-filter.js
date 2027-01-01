/* A session-only library filter. The map adapter may return unwrapped
   longitudes; preserve the span rather than splitting a dateline viewport. */
(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    else root.PlacesViewportFilter=api;
})(typeof globalThis==='object'?globalThis:this,function(){
    'use strict';
    const finite=Number.isFinite;
    const modulo=(x,n)=>((x%n)+n)%n;
    function normalizeBounds(raw){
        if(!raw)return null;
        const west=raw.west,east=raw.east,south=raw.south,north=raw.north;
        if(![west,east,south,north].every(finite)||south>north||south>90||north< -90)return null;
        const signedWidth=east-west;
        if(!finite(signedWidth))return null;
        const width=Math.abs(signedWidth)>=360?360:modulo(signedWidth,360);
        return {west:modulo(west+180,360)-180,width,south:Math.max(-90,south),north:Math.min(90,north)};
    }
    function readMapBounds(map){
        try{
            const size=map?.getSize?.();
            if(size&&(!finite(size.x)||!finite(size.y)||size.x<=0||size.y<=0))return null;
            const b=map?.gl?.getBounds?.()||map?.getBounds?.();
            if(!b)return null;
            return normalizeBounds({west:b.getWest(),east:b.getEast(),south:b.getSouth(),north:b.getNorth()});
        }catch{return null;}
    }
    function contains(bounds,spot){
        if(!bounds||!spot||!finite(spot.lat)||!finite(spot.lng)||spot.lat< -90||spot.lat>90)return false;
        if(spot.lat<bounds.south||spot.lat>bounds.north)return false;
        const delta=modulo(spot.lng-bounds.west,360);
        return bounds.width>=360||delta<=bounds.width+1e-9||delta>=360-1e-9;
    }
    function same(a,b){
        return !!a&&!!b&&a.west===b.west&&a.width===b.width&&a.south===b.south&&a.north===b.north;
    }
    function create(map){
        let enabled=false,bounds=readMapBounds(map),moving=false;
        return {
            get enabled(){return enabled},
            get available(){return !!bounds},
            start(){moving=true},
            refresh(settled=false){
                if(settled)moving=false;
                if(moving||map?.gl?.isMoving?.())return false;
                const next=readMapBounds(map);
                // Keep the last complete viewport if a resize temporarily
                // collapses the map; never replace an active filter with null.
                if(!next)return false;
                const changed=!same(bounds,next);bounds=next;return changed;
            },
            set(value){
                if(value&&!bounds)return false;
                enabled=Boolean(value);return true;
            },
            matches(spot){return !enabled||contains(bounds,spot);}
        };
    }
    return {normalizeBounds,readMapBounds,contains,create};
});
