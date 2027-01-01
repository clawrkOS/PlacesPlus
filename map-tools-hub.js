/* Contextual map workspace, separate from individual interactive map tools.
   All navigation is local; visibility changes do not alter saved records. */
(function(root){
 'use strict';
 const sections=['home','trips','views','visibility'],tools=['routes','measure','area','compare'];
 const pins=['all','favorites','visited','hidden'];
 function create(options){
  const {mount,trigger,getOwner,onOpen,onClose,onTool,onTrips,onViews,onLeaveSection,onVisibility,getVisibility,isToolActive,closeTool}=options;
  if(!mount||!trigger||typeof getOwner!=='function')throw TypeError('Tools hub mount, trigger and owner resolver required.');
  const header=mount.querySelector('[data-tools-hub-title]'),back=mount.querySelector('[data-tools-hub-action="home"]'),body=mount.querySelector('.tools-hub-body');
  let owner=null,section='home';
  const identity=()=>{try{return getOwner()||null}catch{return null}};
  const active=()=>!!owner&&owner===identity()&&!mount.hidden;
  function syncVisibility(){
   const state=getVisibility?.()||{};
   for(const button of mount.querySelectorAll('[data-tools-pins]'))button.setAttribute('aria-pressed',String(button.dataset.toolsPins===(state.pins||'all')));
   const country=mount.querySelector('[data-tools-layer="country"]');
   if(country)country.setAttribute('aria-checked',String(state.country!==false));
  }
  function paint(){
   header.textContent=section==='views'?'Saved map views':section==='visibility'?'Map visibility':'Map tools';
   back.hidden=section==='home'||section==='trips'; // Trip board supplies its own contextual Back.
   for(const pane of mount.querySelectorAll('[data-tools-hub-content]'))pane.hidden=pane.dataset.toolsHubContent!==section;
   syncVisibility();
   if(body)body.scrollTop=0;
  }
  function close(focus=true){
   if(!owner&&mount.hidden)return;
   const previous=section;owner=null;section='home';
   mount.hidden=true;mount.inert=true;
   document.body.classList.remove('map-tools-hub-open');
   if(!isToolActive?.())trigger.setAttribute('aria-expanded','false');
   onLeaveSection?.(previous);onClose?.();
   if(focus&&trigger.getClientRects().length)trigger.focus({preventScroll:true});
  }
  function open(next='home',seed=null){
   const id=identity();if(!id)return false;
   if(!sections.includes(next))next='home';
   if(owner&&owner!==id)close(false);
   const wasActive=active();
   if(!wasActive){if(onOpen?.()===false||identity()!==id)return false;owner=id;}
   else if(section!==next)onLeaveSection?.(section);
   section=next;mount.hidden=false;mount.inert=false;trigger.setAttribute('aria-expanded','true');
   document.body.classList.add('map-tools-hub-open');paint();
   if(section==='trips')onTrips?.(Array.isArray(seed)?seed:null);
   else if(section==='views')onViews?.();
   if(section!=='trips'){
    const pane=mount.querySelector('[data-tools-hub-content="'+section+'"]');
    (section==='home'?pane?.querySelector('button'):back)?.focus({preventScroll:true});
   }
   return true;
  }
  function refresh(){
   if(owner&&!active()){close(false);return;}
   if(active())syncVisibility();
  }
  mount.addEventListener('click',e=>{
   if(!active())return;
   const control=e.target.closest?.('button');
   if(!control||!mount.contains(control)||control.disabled)return;
   const action=control.dataset.toolsHubAction;
   if(action==='close'){close();return;}
   if(sections.includes(action)){open(action);return;}
   if(tools.includes(action)){onTool?.(action);return;}
   if(pins.includes(control.dataset.toolsPins)){
    onVisibility?.({pins:control.dataset.toolsPins});syncVisibility();return;
   }
   if(control.dataset.toolsLayer==='country'){
    const state=getVisibility?.()||{};
    onVisibility?.({country:state.country===false});syncVisibility();
   }
  });
  trigger.addEventListener('click',()=>{
   if(isToolActive?.()){closeTool?.();return;}
   if(active())close();else open();
  });
  document.addEventListener('keydown',event=>{
   if(event.key!=='Escape'||!active())return;
   if(event.target.closest?.('.plan-leg-options:not([hidden]),.plan-leg-toggle[aria-expanded="true"]'))return;
   event.preventDefault();event.stopPropagation();close();
  });
  return {open,close,refresh,active,getSection:()=>section};
 }
 root.PlacesMapToolsHub={create};
})(window);
