/* Private, device-local profile photo. No image upload or network service. */
(function(global){
 'use strict';
 const PREFIX='placesplus.profile-avatar.v1.';
 const MAX_FILE=8*1024*1024, MAX_DATA=100000, SIZE=192;
 const allowed=new Set(['image/jpeg','image/png','image/webp']);
 function key(owner){return PREFIX+encodeURIComponent(owner)}
 function validData(v){return typeof v==='string'&&v.length<=MAX_DATA&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v)}
 async function validate(file){
  if(!file||!allowed.has(file.type)||file.size<=0||file.size>MAX_FILE)throw new Error('Choose a JPEG, PNG or WebP image up to 8 MB.');
  const b=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const jpeg=b[0]===255&&b[1]===216&&b[2]===255;
  const png=[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v);
  const webp=String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP';
  if(!((file.type==='image/jpeg'&&jpeg)||(file.type==='image/png'&&png)||(file.type==='image/webp'&&webp)))throw new Error('That file is not a supported image.');
 }
 async function crop(file){
  await validate(file);
  let image, url;
  try{
   if(typeof createImageBitmap==='function')image=await createImageBitmap(file);
   else{
    url=URL.createObjectURL(file);image=new Image();image.src=url;await image.decode();
   }
   const w=image.width,h=image.height;
   if(!w||!h||w>12000||h>12000||w*h>50000000)throw new Error('Choose a smaller image.');
   const canvas=document.createElement('canvas');canvas.width=canvas.height=SIZE;
   const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw new Error('Image processing is unavailable.');
   ctx.fillStyle='#343434';ctx.fillRect(0,0,SIZE,SIZE);
   const side=Math.min(w,h);ctx.drawImage(image,(w-side)/2,(h-side)/2,side,side,0,0,SIZE,SIZE);
   const data=canvas.toDataURL('image/jpeg',.84);
   if(!validData(data))throw new Error('Could not prepare that image.');return data;
  }finally{image?.close?.();if(url)URL.revokeObjectURL(url)}
 }
 function create(options){
  const get=id=>document.getElementById(id);
  const avatar=get('profileAvatar'),dock=get('dockAvatarInitials'),button=get('profileAvatarButton');
  const editor=get('profileAvatarEditor'),preview=get('profileAvatarPreview'),file=get('profileAvatarFile');
  const save=get('profileAvatarSave'),cancel=get('profileAvatarCancel'),remove=get('profileAvatarRemove'),status=get('profileAvatarStatus');
  let owner=null,current=null,draft=null,token=0,busy=false,editing=false,storageError=false;
  const ownerNow=()=>{try{const id=options.getOwner();return typeof id==='string'&&id.length>0?id:null}catch{return null}};
  const identity=()=>options.getInitials()||'·';
  function paint(target,data,initials){
   target.replaceChildren();if(data){const img=document.createElement('img');img.src=data;img.alt='';img.draggable=false;target.append(img)}else target.textContent=initials;
  }
  function controls(){save.disabled=busy||storageError||draft===current||!owner;remove.disabled=busy||!draft;file.disabled=busy||storageError;button.disabled=!owner;}
  function clearEditor(restore=false){
   token++;busy=false;editing=false;draft=null;file.value='';preview.replaceChildren();status.textContent='';editor.hidden=true;button.setAttribute('aria-expanded','false');controls();if(restore&&button.isConnected&&!button.disabled)button.focus({preventScroll:true});
  }
  function refresh(){
   const next=ownerNow();
   if(next!==owner){
    clearEditor(false);owner=next;current=null;storageError=false;
    if(owner)try{const value=localStorage.getItem(key(owner));if(validData(value))current=value;}catch{storageError=true}
   }
   const letters=owner?identity():'·';
   paint(avatar,current,letters);paint(dock,current,letters);controls();
  }
  function open(){
   refresh();if(!owner)return;
   editing=true;draft=current;editor.hidden=false;button.setAttribute('aria-expanded','true');paint(preview,draft,identity());
   status.textContent=storageError?'Browser storage unavailable.':'On this device only.';controls();file.focus({preventScroll:true});
  }
  function active(captured,generation){return editing&&owner===captured&&ownerNow()===captured&&token===generation&&!editor.hidden}
  button.addEventListener('click',()=>editing?clearEditor(true):open());
  cancel.addEventListener('click',()=>clearEditor(true));
  file.addEventListener('change',async()=>{
   if(!editing||!owner||ownerNow()!==owner)return;
   const selected=file.files?.[0];if(!selected)return;
   file.value='';const captured=owner,generation=++token;busy=true;status.textContent='Preparing image…';controls();
   try{const data=await crop(selected);if(!active(captured,generation))return;draft=data;paint(preview,draft,identity());status.textContent='On this device only.'}
   catch(e){if(active(captured,generation))status.textContent=e?.message?.startsWith('Choose')||e?.message?.startsWith('That')?e.message:'Could not open that image.'}
   finally{if(active(captured,generation)){busy=false;controls()}}
  });
  remove.addEventListener('click',()=>{
   if(!editing||busy||ownerNow()!==owner)return;draft=null;paint(preview,null,identity());status.textContent='Photo removed. Save to apply.';controls();
  });
  save.addEventListener('click',()=>{
   if(!editing||busy||storageError||!owner||ownerNow()!==owner||draft===current)return;
   try{if(draft===null)localStorage.removeItem(key(owner));else if(validData(draft))localStorage.setItem(key(owner),draft);else return;}
   catch{status.textContent='Could not save on this device. Try again.';return}
   current=draft;refresh();clearEditor(true);
  });
  editor.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();clearEditor(true)}});
  return {refresh,close:()=>clearEditor(false)};
 }
 global.PlacesProfileAvatar={create};
})(window);
