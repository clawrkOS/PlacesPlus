/* A shared accessible, neutral choice menu for all application select fields.
   Native selects remain the state/form controls; no options or data are copied
   outside the app, and normal input/change events are preserved. */
(() => {
  const fields=new Map();
  const icons={'📍':'Location','🏛️':'Landmark','🏙️':'City','🗼':'Tower','☕':'Coffee','🍜':'Food','🥐':'Bakery','🌲':'Nature','⛰️':'Mountain','🏖️':'Beach','🖼️':'Gallery','🎬':'Cinema','🎵':'Music','🛍️':'Shopping','🚉':'Train','🛏️':'Stay','⭐':'Favorite','📷':'Camera','🏰':'Castle','🎮':'Games'};
  const menu=document.createElement('div');
  menu.id='placesChoiceMenu';menu.className='saved-view-menu glass-surface places-choice-menu';menu.setAttribute('role','menu');menu.hidden=true;document.body.append(menu);
  let active=null,visibilityObserver=null,typeahead='',lastTyped=0,positionFrame=0;
  const labelOf=select=>select.getAttribute('aria-label')||(select.hasAttribute('data-recipient')?'Recipient':'Choose an option');
  function displayOption(select,option,container){
    if(!option){container.textContent='Choose';return;}
    if(select.id==='customCategoryIcon'){
      const glyph=document.createElement('span');glyph.className='places-choice-glyph';glyph.textContent=option.value;
      const name=document.createElement('span');name.textContent=icons[option.value]||option.textContent;
      container.append(glyph,name);
    }else container.textContent=option.textContent;
  }
  function sync(select){
    const field=fields.get(select);if(!field)return;
    field.text.replaceChildren();displayOption(select,select.selectedOptions[0],field.text);
    field.button.disabled=select.disabled||!select.options.length;
    field.button.setAttribute('aria-label',field.label+': '+(select.id==='customCategoryIcon'?(icons[select.value]||select.value):(select.selectedOptions[0]?.textContent||'Choose')));
  }
  const syncAll=()=>fields.forEach((_,select)=>sync(select));
  function close(restore=false){
    if(!active)return;const field=active;active=null;
    visibilityObserver?.disconnect();visibilityObserver=null;if(positionFrame)cancelAnimationFrame(positionFrame);positionFrame=0;menu.hidden=true;field.button.setAttribute('aria-expanded','false');
    if(restore&&field.button.isConnected&&!field.button.disabled)field.button.focus({preventScroll:true});
  }
  const buttons=()=>[...menu.querySelectorAll('[role=menuitemradio]:not([disabled])')];
  function visible(field){return field.button.isConnected&&field.button.getClientRects().length&&getComputedStyle(field.button).visibility==='visible'&&!field.button.closest('[inert],[hidden]');}
  function position(field){
    const r=field.button.getBoundingClientRect(),v=window.visualViewport;
    const l=v?.offsetLeft||0,t=v?.offsetTop||0,w=v?.width||innerWidth,h=v?.height||innerHeight;
    const panel=field.button.closest('#bucketListSidebar,#accountPopover,#countryInspectorDrawer,#quickPinPopover')?.getBoundingClientRect();
    const leftLimit=Math.max(l+12,panel?panel.left+8:l+12),rightLimit=Math.min(l+w-12,panel?panel.right-8:l+w-12);
    const width=Math.min(Math.max(r.width,215),280,Math.max(120,rightLimit-leftLimit));
    const left=Math.max(leftLimit,Math.min(r.left,rightLimit-width));
    const below=t+h-r.bottom-12,above=r.top-t-12,down=below>=180||below>=above;
    menu.style.width=width+'px';menu.style.left=left+'px';menu.style.maxHeight=Math.max(48,Math.min(336,down?below:above))+'px';
    menu.style.top=down?r.bottom+6+'px':'auto';
    menu.style.bottom=down?'auto':innerHeight-r.top+6+'px';
  }
  function open(field,edge){
    if(active===field){close(true);return;}
    close();sync(field.select);if(!visible(field)||field.button.disabled)return;
    active=field;typeahead='';lastTyped=0;menu.replaceChildren();menu.setAttribute('aria-label',field.label);
    const add=(option,container)=>{
      const row=document.createElement('button');row.type='button';row.setAttribute('role','menuitemradio');row.setAttribute('aria-checked',String(option.selected));row.tabIndex=-1;row.dataset.choiceValue=option.value;
      row.disabled=option.disabled||option.parentElement?.disabled||false;
      const text=document.createElement('span');text.className='places-choice-option-label';displayOption(field.select,option,text);
      const check=document.createElement('i');check.className='fa-solid fa-check';check.setAttribute('aria-hidden','true');
      row.append(text,check);container.append(row);
      row.addEventListener('click',()=>{
        if(active!==field||row.disabled)return;
        field.select.value=option.value;close(true);sync(field.select);
        field.select.dispatchEvent(new Event('input',{bubbles:true}));field.select.dispatchEvent(new Event('change',{bubbles:true}));
      });
    };
    const ungrouped=document.createElement('div');ungrouped.setAttribute('role','group');
    for(const child of field.select.children){
      if(child.tagName==='OPTION'){if(!ungrouped.isConnected)menu.append(ungrouped);add(child,ungrouped);}
      else if(child.tagName==='OPTGROUP'){
        const group=document.createElement('div');group.setAttribute('role','group');group.setAttribute('aria-label',child.label);
        const title=document.createElement('div');title.className='saved-view-section';title.textContent=child.label;title.setAttribute('aria-hidden','true');group.append(title);
        for(const option of child.children)if(option.tagName==='OPTION')add(option,group);
        menu.append(group);
      }
    }
    if(!buttons().length){close();return;}
    position(field);menu.hidden=false;field.button.setAttribute('aria-expanded','true');
    const choices=buttons(),focus=edge==='first'?choices[0]:edge==='last'?choices.at(-1):choices.find(b=>b.getAttribute('aria-checked')==='true')||choices[0];
    // Scroll the menu itself, never the containing editor or the visual viewport.
    const group=focus.closest('[role=group]');
    menu.scrollTop=group?.querySelector('.saved-view-section')?Math.max(0,group.offsetTop-6):0;
    focusChoice(focus);
    visibilityObserver=new MutationObserver(()=>{if(active===field&&!visible(field))close();});
    for(let el=field.button.parentElement;el&&el!==document.documentElement;el=el.parentElement)visibilityObserver.observe(el,{attributes:true,attributeFilter:['hidden','inert','class','style']});
  }
  function focusChoice(row){
    for(const choice of buttons())choice.tabIndex=choice===row?0:-1;
    row.focus({preventScroll:true});revealChoice(row);
  }
  function revealChoice(row){
    const r=row.getBoundingClientRect(),m=menu.getBoundingClientRect();
    if(r.top<m.top)menu.scrollTop-=m.top-r.top+6;
    else if(r.bottom>m.bottom)menu.scrollTop+=r.bottom-m.bottom+6;
  }
  function queuePosition(){
    if(!active||positionFrame)return;
    positionFrame=requestAnimationFrame(()=>{positionFrame=0;if(active){if(visible(active))position(active);else close();}});
  }
  function manage(select){
    if(fields.has(select))return;
    const label=labelOf(select),button=document.createElement('button');button.type='button';button.className='glass-btn places-choice-trigger';button.dataset.choiceFor=select.id||'recipient';button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-controls',menu.id);button.setAttribute('aria-expanded','false');
    const text=document.createElement('span');text.className='places-choice-label';const chevron=document.createElement('i');chevron.className='fa-solid fa-chevron-down';chevron.setAttribute('aria-hidden','true');button.append(text,chevron);
    select.before(button);select.hidden=true;select.classList.add('places-native-select');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
    const field={select,button,text,label};fields.set(select,field);
    button.addEventListener('click',()=>open(field));
    button.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();open(field,e.key==='ArrowDown'?'first':'last');}});
    select.addEventListener('change',()=>sync(select));
    new MutationObserver(()=>{sync(select);if(active===field)close();}).observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:['selected','disabled','label'],characterData:true});
    sync(select);
  }
  menu.addEventListener('pointerdown',e=>e.stopPropagation());
  menu.addEventListener('click',e=>e.stopPropagation());
  menu.addEventListener('keydown',e=>{
    if(!active)return;const choices=buttons(),i=choices.indexOf(document.activeElement),n=choices.length;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return;}
    if(e.key==='Tab'){close(true);return;}
    let next=-1;
    if(e.key==='ArrowDown')next=(i+1)%n;
    else if(e.key==='ArrowUp')next=(i-1+n)%n;
    else if(e.key==='Home')next=0;
    else if(e.key==='End')next=n-1;
    else if(e.key.length===1&&e.key!==' '&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
      const now=Date.now();typeahead=(now-lastTyped>600?'':typeahead)+e.key.toLowerCase();lastTyped=now;
      for(let k=1;k<=n;k++){const j=(i+k+n)%n;if(choices[j].textContent.trim().toLowerCase().startsWith(typeahead)){next=j;break;}}
    }
    if(next>=0){e.preventDefault();e.stopPropagation();focusChoice(choices[next]);}
  });
  menu.addEventListener('focusin',e=>{if(active&&e.target.matches('[role=menuitemradio]'))for(const choice of buttons())choice.tabIndex=choice===e.target?0:-1;});
  menu.addEventListener('focusout',e=>{if(active&&e.relatedTarget&&!menu.contains(e.relatedTarget)&&e.relatedTarget!==active.button)close();});
  document.addEventListener('pointerdown',e=>{if(active&&!menu.contains(e.target)&&!active.button.contains(e.target))close();},true);
  document.addEventListener('scroll',e=>{if(active&&!menu.contains(e.target))queuePosition();},true);
  window.addEventListener('resize',queuePosition);
  window.visualViewport?.addEventListener('resize',queuePosition);
  document.querySelectorAll('select').forEach(manage);
  window.PlacesSelects={sync,syncAll};
})();
