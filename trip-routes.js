/* PlacesPlus trip route model. Pure reference/geometry helpers only.
 * No inferred routing, network requests, storage, auth, or map mutations.
 * Every leg belongs to one exact, directed pair of adjacent saved-place refs.
 */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.PlacesTripRoutes=api;
})(typeof window==='object'?window:null,function(){
  'use strict';
  const MODES=Object.freeze([
    Object.freeze({id:'walk',label:'Walk',icon:'person-walking'}),
    Object.freeze({id:'car',label:'Car',icon:'car'}),
    Object.freeze({id:'bus',label:'Bus',icon:'bus'}),
    Object.freeze({id:'train',label:'Train',icon:'train'}),
    Object.freeze({id:'flight',label:'Flight',icon:'plane'}),
    Object.freeze({id:'boat',label:'Boat',icon:'ship'})
  ]);
  const DEFAULT_MODE=null;
  const MAX_WAYPOINTS=40;
  const MODE_IDS=new Set(MODES.map(mode=>mode.id));
  const GROUND_MODES=new Set(['walk','car','bus','train']);
  const EARTH_RADIUS_KM=6371.0088;
  const DEG_RAD=Math.PI/180;
  const EPS=1e-10;

  // Preserve exact reference identity. Country and spot ID are a composite key:
  // imported records may reuse IDs in another country or include punctuation.
  function validRef(ref){
    return !!ref&&typeof ref==='object'&&!Array.isArray(ref)&&
      typeof ref.country==='string'&&ref.country.length>0&&
      typeof ref.spotId==='string'&&ref.spotId.length>0;
  }
  function copyRef(ref){return {country:ref.country,spotId:ref.spotId};}
  function refKey(ref){return validRef(ref)?JSON.stringify([ref.country,ref.spotId]):null;}
  function sameRef(a,b){return validRef(a)&&validRef(b)&&a.country===b.country&&a.spotId===b.spotId;}
  function legKey(from,to){
    return validRef(from)&&validRef(to)?JSON.stringify([from.country,from.spotId,to.country,to.spotId]):null;
  }
  function safeRefs(refs){
    if(!Array.isArray(refs))return [];
    const seen=new Set(),out=[];
    for(const ref of refs){
      const key=refKey(ref);
      if(key===null||seen.has(key))continue;
      seen.add(key);out.push(copyRef(ref));
    }
    return out;
  }
  function validPoint(point){
    return !!point&&typeof point==='object'&&!Array.isArray(point)&&
      Number.isFinite(point.lat)&&point.lat>=-90&&point.lat<=90&&
      Number.isFinite(point.lng)&&point.lng>=-180&&point.lng<=180;
  }
  function copyPoint(point){return {lat:point.lat,lng:point.lng};}
  function wrapLongitude(lng){
    if(!Number.isFinite(lng))return null;
    if(lng>=-180&&lng<=180)return lng===0?0:lng;
    const value=((lng+180)%360+360)%360-180;
    return value===0?0:value;
  }
  // MapLibre may hand back an otherwise valid longitude in a wrapped world
  // copy; normalize it explicitly at the UI boundary, not on imported data.
  function normalizePoint(point){
    if(!point||typeof point!=='object'||Array.isArray(point)||
       !Number.isFinite(point.lat)||point.lat< -90||point.lat>90||
       !Number.isFinite(point.lng))return null;
    return {lat:point.lat===0?0:point.lat,lng:wrapLongitude(point.lng)};
  }
  const isGroundMode=mode=>GROUND_MODES.has(mode);
  function validWaypoints(points){
    if(!Array.isArray(points)||points.length>MAX_WAYPOINTS)return false;
    // Array.every skips holes, so iterate by value to reject sparse input.
    for(const point of points)if(!validPoint(point))return false;
    return true;
  }
  function copyLeg(leg){
    return {from:copyRef(leg.from),to:copyRef(leg.to),mode:leg.mode,
      waypoints:leg.waypoints.map(copyPoint)};
  }

  /**
   * Return every current directed adjacent leg in the trip's order.
   * Invalid, duplicate, reversed and nonadjacent stored records do not carry
   * across mutations. An unconfigured leg stays null rather than pretending
   * that a route or transport mode was inferred.
   */
  function legsFor(refs,stored){
    const order=safeRefs(refs),byKey=new Map(),pairs=[];
    for(let i=1;i<order.length;i++){
      const from=order[i-1],to=order[i];
      const key=legKey(from,to);
      const leg={from,to,mode:DEFAULT_MODE,waypoints:[]};
      byKey.set(key,leg);pairs.push(leg);
    }
    const accepted=new Set();
    if(Array.isArray(stored)){
      for(const record of stored){
        if(!record||typeof record!=='object'||Array.isArray(record))continue;
        const key=legKey(record.from,record.to);
        if(!byKey.has(key)||accepted.has(key)||!MODE_IDS.has(record.mode))continue;
        accepted.add(key);
        const leg=byKey.get(key);
        leg.mode=record.mode;
        if(isGroundMode(record.mode)&&validWaypoints(record.waypoints)){
          leg.waypoints=record.waypoints.map(copyPoint);
        }
        // Never silently salvage a partial malformed manual path: keep the
        // chosen mode, but display no manual points until edited explicitly.
      }
    }
    return pairs.map(copyLeg);
  }
  /** Canonical storage contains only configured current pairs. */
  function explicitLegs(refs,stored){
    return legsFor(refs,stored).filter(leg=>leg.mode!==DEFAULT_MODE);
  }
  function setMode(refs,stored,from,to,mode){
    if(mode==='')mode=DEFAULT_MODE;
    if(mode!==DEFAULT_MODE&&!MODE_IDS.has(mode))return null;
    const key=legKey(from,to);
    if(key===null)return null;
    const legs=legsFor(refs,stored),target=legs.find(leg=>legKey(leg.from,leg.to)===key);
    if(!target)return null;
    target.mode=mode;
    if(!isGroundMode(mode))target.waypoints=[];
    return legs.filter(leg=>leg.mode!==DEFAULT_MODE);
  }
  function setWaypoints(refs,stored,from,to,points){
    if(!validWaypoints(points))return null;
    const key=legKey(from,to);
    if(key===null)return null;
    const legs=legsFor(refs,stored),target=legs.find(leg=>legKey(leg.from,leg.to)===key);
    if(!target||(!isGroundMode(target.mode)&&points.length))return null;
    target.waypoints=points.map(copyPoint);
    return legs.filter(leg=>leg.mode!==DEFAULT_MODE);
  }

  /** Signed shortest longitude change, in degrees. At exactly 180 degrees,
   * choose the sign of the original difference for antisymmetric direction. */
  function shortestLongitudeDelta(from,to){
    if(!Number.isFinite(from)||!Number.isFinite(to))return null;
    const raw=to-from;
    if(!Number.isFinite(raw))return null;
    let d=((raw+180)%360+360)%360-180;
    if(d===-180&&raw>0)d=180;
    return d===0?0:d;
  }
  /** Haversine endpoint distance. This is not a road/transit/sea route. */
  function distanceKm(a,b){
    if(!validPoint(a)||!validPoint(b))return null;
    const p1=a.lat*DEG_RAD,p2=b.lat*DEG_RAD;
    const dp=(b.lat-a.lat)*DEG_RAD;
    const dl=shortestLongitudeDelta(a.lng,b.lng)*DEG_RAD;
    const h=Math.sin(dp/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;
    return 2*EARTH_RADIUS_KM*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
  }
  function pathDistanceKm(points){
    if(!Array.isArray(points))return null;
    let total=0,previous=null;
    for(const point of points){
      if(!validPoint(point))return null;
      if(previous)total+=distanceKm(previous,point);
      previous=point;
    }
    return total;
  }
  /** Sequential shortest-world display geometry. Returned lng can be outside
   * [-180,180]; this is a rendering representation, not persisted points. */
  function unwrapPath(points){
    if(!Array.isArray(points))return null;
    const out=[];
    for(const p of points){
      if(!validPoint(p))return null;
      const prev=out[out.length-1];
      out.push({lat:p.lat,lng:prev?prev.lng+shortestLongitudeDelta(prev.lng,p.lng):p.lng});
    }
    return out;
  }
  function pointOnEdge(x,y,a,b){
    const dx=b.lng-a.lng,dy=b.lat-a.lat;
    const px=x-a.lng,py=y-a.lat;
    if(Math.abs(dx*py-dy*px)>EPS*Math.max(1,Math.abs(dx),Math.abs(dy)))return false;
    return x>=Math.min(a.lng,b.lng)-EPS&&x<=Math.max(a.lng,b.lng)+EPS&&
      y>=Math.min(a.lat,b.lat)-EPS&&y<=Math.max(a.lat,b.lat)+EPS;
  }
  function ringContainsAt(x,y,ring){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[j],b=ring[i];
      if(pointOnEdge(x,y,a,b))return true;
      if((a.lat>y)!==(b.lat>y)){
        const intersection=a.lng+(y-a.lat)*(b.lng-a.lng)/(b.lat-a.lat);
        if(x<intersection)inside=!inside;
      }
    }
    return inside;
  }
  /**
   * Inclusive point-in-polygon in the latitude/longitude plane, suitable for
   * a user-drawn local map selection, including the antimeridian. It is not
   * spherical polygon area/containment for polar or globe-winding shapes.
   * Rings whose short edges wind entirely around the world are ambiguous and
   * are rejected instead of selecting their opposite half.
   */
  function polygonContains(point,vertices){
    if(!validPoint(point)||!Array.isArray(vertices)||vertices.length<3)return false;
    const ring=unwrapPath(vertices);
    if(!ring||ring.length<3)return false;
    const first=ring[0],last=ring[ring.length-1];
    if(Math.abs(last.lng+shortestLongitudeDelta(last.lng,first.lng)-first.lng)>EPS)return false;
    // Closed and unclosed rings both work. Remove duplicated closing vertex.
    if(Math.abs(last.lng-first.lng)<=EPS&&Math.abs(last.lat-first.lat)<=EPS)ring.pop();
    if(ring.length<3)return false;
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,area2=0;
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      minX=Math.min(minX,a.lng);maxX=Math.max(maxX,a.lng);
      minY=Math.min(minY,a.lat);maxY=Math.max(maxY,a.lat);
      // Shift the coordinate origin to reduce cancellation near antimeridian.
      area2+=(a.lng-first.lng)*(b.lat-first.lat)-(b.lng-first.lng)*(a.lat-first.lat);
    }
    if(Math.abs(area2)<=EPS*EPS||maxX-minX>=360-EPS||
      point.lat<minY-EPS||point.lat>maxY+EPS)return false;
    const center=(minX+maxX)/2;
    const near=point.lng+360*Math.round((center-point.lng)/360);
    for(const x of [near,near-360,near+360]){
      if(x>=minX-EPS&&x<=maxX+EPS&&ringContainsAt(x,point.lat,ring))return true;
    }
    return false;
  }


  function edgeOrientation(a,b,c){
    const dx=b.lng-a.lng,dy=b.lat-a.lat;
    const cross=dx*(c.lat-a.lat)-dy*(c.lng-a.lng);
    return Math.abs(cross)<=EPS*Math.max(1,Math.abs(dx),Math.abs(dy))?0:Math.sign(cross);
  }
  function edgesIntersect(a,b,c,d){
    const o1=edgeOrientation(a,b,c),o2=edgeOrientation(a,b,d),
      o3=edgeOrientation(c,d,a),o4=edgeOrientation(c,d,b);
    if(o1*o2<0&&o3*o4<0)return true;
    return (!o1&&pointOnEdge(c.lng,c.lat,a,b))||(!o2&&pointOnEdge(d.lng,d.lat,a,b))||
      (!o3&&pointOnEdge(a.lng,a.lat,c,d))||(!o4&&pointOnEdge(b.lng,b.lat,c,d));
  }
  function simpleRing(ring){
    const n=ring.length;
    for(let i=0;i<n;i++){
      const a=ring[i],b=ring[(i+1)%n];
      if(a.lat===b.lat&&a.lng===b.lng)return false;
      for(let j=i+2;j<n;j++){
        if(i===0&&j===n-1)continue; // adjacent closing edge
        if(edgesIntersect(a,b,ring[j],ring[(j+1)%n]))return false;
      }
    }
    return true;
  }

  /**
   * Approximate Earth-surface area (km²) of a simple user-drawn selection.
   * Uses authalic Earth radius and the same shortest-world latitude/longitude
   * edges as containment. It integrates sin(latitude) along each edge instead
   * of treating longitude degrees as constant-width Cartesian distances.
   * Not a cadastral measurement or spherical great-circle boundary area.
   */
  function polygonAreaKm2(vertices){
    if(!Array.isArray(vertices)||vertices.length<3)return null;
    const ring=unwrapPath(vertices);
    if(!ring||ring.length<3)return null;
    const first=ring[0],last=ring[ring.length-1];
    if(Math.abs(last.lng+shortestLongitudeDelta(last.lng,first.lng)-first.lng)>EPS)return null;
    if(Math.abs(last.lng-first.lng)<=EPS&&Math.abs(last.lat-first.lat)<=EPS)ring.pop();
    if(ring.length<3||!simpleRing(ring))return null;
    let minX=Infinity,maxX=-Infinity,sum=0;
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      minX=Math.min(minX,a.lng);maxX=Math.max(maxX,a.lng);
      const phi1=a.lat*DEG_RAD,phi2=b.lat*DEG_RAD;
      const deltaPhi=phi2-phi1;
      // Average sin(latitude) along a latitude-linear edge. Stable
      // midpoint limit avoids catastrophic cancellation at tiny deltas.
      const averageSin=Math.abs(deltaPhi)<1e-7?Math.sin((phi1+phi2)/2):
        (Math.cos(phi1)-Math.cos(phi2))/deltaPhi;
      sum+=(b.lng-a.lng)*DEG_RAD*averageSin;
    }
    if(maxX-minX>=360-EPS)return null;
    const area=Math.abs(sum)*EARTH_RADIUS_KM**2;
    return Number.isFinite(area)?area:null;
  }

  return Object.freeze({
    MODES,DEFAULT_MODE,MAX_WAYPOINTS,EARTH_RADIUS_KM,
    validRef,refKey,sameRef,legKey,safeRefs,legsFor,explicitLegs,setMode,setWaypoints,
    isGroundMode,validPoint,normalizePoint,wrapLongitude,shortestLongitudeDelta,
    distanceKm,pathDistanceKm,unwrapPath,polygonContains,polygonAreaKm2
  });
});
