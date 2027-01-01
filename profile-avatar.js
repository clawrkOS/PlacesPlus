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
  const useDevice=document.createElement('button');useDevice.type='button';useDevice.className='glass-btn profile-avatar-use-device';useDevice.textContent='Use device photo';useDevice.hidden=true;editor.insertBefore(useDevice,editor.querySelector('.profile-avatar-editor-actions'));
  let owner=null,current=null,local=null,draft=null,token=0,remoteToken=0,busy=false,editing=false,storageError=false;
  let sync=false,remoteState='off',revision=0,hasRemote=false;
  const ownerNow=()=>{try{const id=options.getOwner();return typeof id==='string'&&id.length>0?id:null}catch{return null}};
  const identity=()=>options.getInitials()||'·';
  function paint(target,data,initials){target.replaceChildren();if(data){const img=document.createElement('img');img.src=data;img.alt='';img.draggable=false;target.append(img)}else target.textContent=initials;}
  function paintCurrent(){const letters=owner?identity():'·';paint(avatar,current,letters);paint(dock,current,letters)}
  function describe(){
   if(!sync)return storageError?'Browser storage unavailable.':'On this device only.';
   if(remoteState==='loading')return 'Checking account photo…';
   if(remoteState!=='ready')return 'Account photo unavailable. Device photo kept.';
   if(!hasRemote&&local)return 'Device photo. Save to sync to your account.';
   return 'Saved to your account; visible to accepted friends.';
  }
  function controls(){
   const canSave=sync?remoteState==='ready':!storageError;
   const migrate=sync&&remoteState==='ready'&&!hasRemote&&!!draft;
   save.disabled=busy||!canSave||(!migrate&&draft===current)||!owner;
   remove.disabled=busy||!draft||!canSave;
   file.disabled=busy||!canSave;
   useDevice.hidden=!sync||remoteState!=='ready'||!local||local===draft;
   useDevice.disabled=busy;
   button.disabled=!owner;
  }
  function clearEditor(restore=false){
   token++;busy=false;editing=false;draft=null;file.value='';preview.replaceChildren();status.textContent='';editor.hidden=true;button.setAttribute('aria-expanded','false');controls();if(restore&&button.isConnected&&!button.disabled)button.focus({preventScroll:true});
  }
  const active=(captured,generation)=>editing&&owner===captured&&ownerNow()===captured&&token===generation&&!editor.hidden;
  async function readRemote({preserveDraft=false}={}){
   if(!owner||!sync)return;
   const captured=owner,generation=++remoteToken,oldCurrent=current;
   remoteState='loading';controls();if(editing)status.textContent=describe();
   try{
    const rows=await options.rpc('circle_read_avatar',{p_owner:captured});
    if(captured!==owner||ownerNow()!==captured||generation!==remoteToken)return;
    if(!Array.isArray(rows)||rows.length>1)throw Error('AVATAR_UNAVAILABLE');
    const row=rows[0];
    const rev=row?Number(row.revision):0;
    if(!Number.isSafeInteger(rev)||rev<0||(row&&rev<1)||(row&&row.jpeg_data_url!==null&&!validData(row.jpeg_data_url)))throw Error('AVATAR_UNAVAILABLE');
    revision=rev;hasRemote=!!row;current=row?row.jpeg_data_url:local;remoteState='ready';paintCurrent();
    if(editing&&!preserveDraft&&draft===oldCurrent){draft=current;paint(preview,draft,identity())}
   }catch{if(captured!==owner||ownerNow()!==captured||generation!==remoteToken)return;remoteState='unavailable';}
   if(editing)status.textContent=describe();controls();
  }
  function refresh(){
   const next=ownerNow(),wantSync=!!options.syncEnabled?.();
   if(next!==owner||wantSync!==sync){
    remoteToken++;clearEditor(false);owner=next;current=null;local=null;storageError=false;sync=wantSync;revision=0;hasRemote=false;remoteState=sync?'loading':'off';
    if(owner)try{const value=localStorage.getItem(key(owner));if(validData(value))local=value;}catch{storageError=true}
    if(!sync)current=local;else if(owner)readRemote();
   }
   paintCurrent();controls();
  }
  function open(){
   refresh();if(!owner)return;
   editing=true;draft=current;editor.hidden=false;button.setAttribute('aria-expanded','true');paint(preview,draft,identity());
   status.textContent=describe();controls();(file.disabled?cancel:file).focus({preventScroll:true});
   if(sync&&remoteState!=='loading')readRemote();
  }
  button.addEventListener('click',()=>editing?clearEditor(true):open());
  cancel.addEventListener('click',()=>clearEditor(true));
  file.addEventListener('change',async()=>{
   if(!editing||!owner||ownerNow()!==owner||file.disabled)return;
   const selected=file.files?.[0];if(!selected)return;
   file.value='';const captured=owner,generation=++token;busy=true;status.textContent='Preparing image…';controls();
   try{const data=await crop(selected);if(!active(captured,generation))return;draft=data;paint(preview,draft,identity());status.textContent=describe()}
   catch(e){if(active(captured,generation))status.textContent=e?.message?.startsWith('Choose')||e?.message?.startsWith('That')?e.message:'Could not open that image.'}
   finally{if(active(captured,generation)){busy=false;controls()}}
  });
  useDevice.addEventListener('click',()=>{if(!editing||busy||ownerNow()!==owner||!local||useDevice.hidden)return;draft=local;paint(preview,draft,identity());status.textContent='Device photo selected. Save to update your account.';controls()});
  remove.addEventListener('click',()=>{if(!editing||busy||ownerNow()!==owner||remove.disabled)return;draft=null;paint(preview,null,identity());status.textContent='Photo removed. Save to apply.';controls()});
  save.addEventListener('click',async()=>{
   if(!editing||save.disabled||!owner||ownerNow()!==owner)return;
   const captured=owner,generation=++token,next=draft;
   if(sync){
    busy=true;status.textContent='Saving account photo…';controls();
    try{
     const result=Number(await options.rpc('circle_save_avatar',{p_jpeg:next,p_expected_revision:revision}));
     if(!active(captured,generation))return;
     if(!Number.isSafeInteger(result)||result!==revision+1)throw Error('AVATAR_UNAVAILABLE');
     revision=result;hasRemote=true;current=next;
     // Reflect the explicit saved version locally if accessible; a removal
     // clears this device only after successful server tombstone.
     try{if(next===null)localStorage.removeItem(key(captured));else localStorage.setItem(key(captured),next);local=next}catch{}
     paintCurrent();clearEditor(true);
    }catch(error){
     if(!active(captured,generation))return;
     busy=false;
     if(String(error?.message||error).includes('AVATAR_CONFLICT')){
      await readRemote({preserveDraft:true});
      if(!active(captured,generation))return;
      status.textContent=remoteState==='ready'?'Changed on another device. Review both photos, then Save to replace.':'Account photo changed. Retry later.';
     }else status.textContent='Account photo not saved. Your selection is kept for retry.';
     controls();
    }
    return;
   }
   try{if(next===null)localStorage.removeItem(key(owner));else if(validData(next))localStorage.setItem(key(owner),next);else return;}
   catch{status.textContent='Could not save on this device. Try again.';return}
   current=next;local=next;paintCurrent();clearEditor(true);
  });
  editor.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();clearEditor(true)}});
  return {refresh,close:()=>clearEditor(false)};
 }
 global.PlacesProfileAvatar={create};
})(window);
