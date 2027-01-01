// Connected components of actual proximity, independent of the screen grid.
export function groupNearbyPins(points,radius){
 const parent=points.map((_,i)=>i),rank=points.map(()=>0),cells=new Map(),r2=radius*radius;
 const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
 const join=(i,j)=>{i=root(i);j=root(j);if(i===j)return;if(rank[i]<rank[j])[i,j]=[j,i];parent[j]=i;if(rank[i]===rank[j])rank[i]++;};
 for(let i=0;i<points.length;i++){
  const p=points[i],x=Math.floor(p.x/radius),y=Math.floor(p.y/radius);
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const j of cells.get((x+dx)+':'+(y+dy))||[]){
   const q=points[j];if((p.x-q.x)**2+(p.y-q.y)**2<=r2)join(i,j);
  }
  const key=x+':'+y;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);
 }
 const batches=new Map();for(let i=0;i<points.length;i++){const key=root(i);if(!batches.has(key))batches.set(key,[]);batches.get(key).push(points[i]);}
 return [...batches.values()];
}
