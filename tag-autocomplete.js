/* Local-only suggestions from the active approved account's own existing tags. */
(function(root){
  'use strict';
  const clean=tag=>String(tag||'').trim().replace(/^#+/,'');
  const key=tag=>clean(tag).normalize('NFKC').toLocaleLowerCase();
  const valid=tag=>!!tag&&tag.length<=64&&!/[\s,]/u.test(tag);
  function fragment(value,caret){
    const text=String(value||''),pos=Math.max(0,Math.min(text.length,Number.isFinite(caret)?caret:text.length));
    let start=pos,end=pos;
    while(start>0&&!/[\s,]/u.test(text[start-1]))start--;
    while(end<text.length&&!/[\s,]/u.test(text[end]))end++;
    return {start,end,raw:text.slice(start,end),text};
  }
  function suggest(value,caret,tags,limit=6){
    const part=fragment(value,caret);
    if(!part.raw)return [];
    const prefix=key(part.raw),others=new Set((part.text.slice(0,part.start)+' '+part.text.slice(part.end)).split(/[\s,]+/).map(key).filter(Boolean)),counts=new Map();
    for(const item of tags||[]){
      const name=clean(item),id=key(name);
      if(!valid(name)||others.has(id)||!id.startsWith(prefix))continue;
      if(counts.has(id))counts.get(id).count++;
      else counts.set(id,{tag:'#'+name,count:1});
    }
    const candidates=[...counts.values()].sort((a,b)=>b.count-a.count||a.tag.localeCompare(b.tag));
    return candidates.slice(0,Math.max(0,Math.min(12,limit))).map(item=>item.tag);
  }
  function replaceFragment(value,caret,tag){
    const name=clean(tag);if(!valid(name))return {value:String(value||''),caret};
    const part=fragment(value,caret),suffix=part.text.slice(part.end),canonical='#'+name,space=suffix?'':' ';
    return {value:part.text.slice(0,part.start)+canonical+space+suffix,caret:part.start+canonical.length+space.length};
  }
  function attach({input,getApprovedUserId,getTags}){
    if(!input)return {close(){}};
    const list=document.createElement('div');list.id='placeTagSuggestions';list.className='tag-autocomplete-list';list.setAttribute('role','listbox');list.setAttribute('aria-label','Existing tag suggestions');list.hidden=true;input.after(list);
    input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',list.id);input.setAttribute('aria-haspopup','listbox');input.setAttribute('aria-expanded','false');
    let active=-1,items=[],owner=null,currentValue='',currentCaret=0;
    function close(){
      active=-1;items=[];owner=null;list.hidden=true;list.replaceChildren();input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');
    }
    function pick(index,node){
      if(!input.isConnected||!node?.isConnected||!list.contains(node)||list.hidden||!owner||getApprovedUserId?.()!==owner||!items[index]||input.value!==currentValue||input.selectionStart!==currentCaret)return;
      const next=replaceFragment(currentValue,currentCaret,items[index]);
      close();input.value=next.value;input.focus();input.setSelectionRange(next.caret,next.caret);
      input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
      close();
    }
    function highlight(index){
      active=index;
      const nodes=[...list.children];nodes.forEach((node,i)=>node.setAttribute('aria-selected',String(i===index)));
      if(index>=0&&nodes[index])input.setAttribute('aria-activedescendant',nodes[index].id);else input.removeAttribute('aria-activedescendant');
    }
    function render(){
      close();
      const accountId=getApprovedUserId?.();
      if(!accountId||!input.isConnected||document.activeElement!==input)return;
      const value=input.value,caret=input.selectionStart;
      const found=suggest(value,caret,getTags?.()||[]);
      if(!found.length)return;
      items=found;owner=accountId;currentValue=value;currentCaret=caret;
      found.forEach((tag,index)=>{
        const node=document.createElement('div');node.id='placeTagSuggestion-'+index;node.setAttribute('role','option');node.setAttribute('aria-selected','false');node.textContent=tag;
        node.addEventListener('pointerdown',event=>event.preventDefault());
        node.addEventListener('click',()=>pick(index,node));list.append(node);
      });
      list.hidden=false;input.setAttribute('aria-expanded','true');
    }
    input.addEventListener('input',render);
    input.addEventListener('focus',render);
    input.addEventListener('blur',close);
    input.addEventListener('click',render);
    input.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!list.hidden){event.preventDefault();event.stopPropagation();close();return;}
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        if(list.hidden||input.selectionStart!==currentCaret||input.value!==currentValue)render();if(list.hidden)return;
        event.preventDefault();
        const step=event.key==='ArrowDown'?1:-1,next=active<0?(step===1?0:items.length-1):(active+step+items.length)%items.length;
        highlight(next);return;
      }
      if(event.key==='Enter'&&!list.hidden&&active>=0){
        event.preventDefault();event.stopPropagation();pick(active,list.children[active]);return;
      }
      if(event.key==='Tab')close();
      else if(['Home','End','ArrowLeft','ArrowRight'].includes(event.key))requestAnimationFrame(render);
    });
    return {close};
  }
  const api={fragment,suggest,replaceFragment,attach};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PlacesTagAutocomplete=api;
})(typeof window!=='undefined'?window:globalThis);
