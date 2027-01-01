/* Private approved-account circle; no account directory or permanent friend photo cache. */
(function(global){
 'use strict';
 const validImage=v=>typeof v==='string'&&v.length<=100000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
 const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
 const btn=(text,cls='glass-btn circle-button')=>{const b=make('button',cls,text);b.type='button';return b};
 function create({mount,getOwner,enabled,rpc}){
  let owner=null,epoch=0,loadSequence=0,opened=false,expanded=false,pending=false,rows=[],active=false;
  const head=btn('Friends','glass-btn circle-header');head.setAttribute('aria-expanded','false');head.setAttribute('aria-label','Friends');
  const icon=make('i','fa-solid fa-user-group');icon.setAttribute('aria-hidden','true');head.prepend(icon);
  const count=make('span','circle-count');head.append(count);
  const chevron=make('i','fa-solid fa-chevron-down');chevron.setAttribute('aria-hidden','true');head.append(chevron);
  const content=make('div','circle-content');content.hidden=true;content.id='profileCircleContent';head.setAttribute('aria-controls',content.id);
  const form=make('form','circle-invite');const alias=make('input','glass-input');alias.type='text';alias.placeholder='@username';alias.maxLength=25;alias.autocomplete='off';alias.setAttribute('aria-label','Exact username');alias.required=true;alias.setAttribute('autocapitalize','none');alias.spellcheck=false;
  const invite=btn('Invite');invite.type='submit';form.append(alias,invite);
  const status=make('p','circle-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');const list=make('div','circle-list');
  content.append(status,list,form);mount.append(head,content);
  const safeOwner=()=>enabled()?getOwner()||null:null;
  const current=(who,run)=>opened&&owner===who&&safeOwner()===who&&epoch===run;
  function reset(){epoch++;loadSequence++;opened=false;expanded=false;pending=false;active=false;rows=[];alias.value='';status.textContent='';list.replaceChildren();count.textContent='';content.hidden=true;head.setAttribute('aria-expanded','false');invite.disabled=true;alias.disabled=true}
  function refresh(){const next=safeOwner();if(next!==owner){reset();owner=next}mount.hidden=!owner;return owner}
  function inputs(){alias.disabled=invite.disabled=pending||!active;}
  function text(name,handle){return (name||handle||'Member').slice(0,100)}
  function render(who,run){
   if(!current(who,run))return;list.replaceChildren();const acceptedCount=rows.filter(r=>r.state==='accepted').length;
   count.textContent=String(acceptedCount);
   if(!acceptedCount)list.append(make('p','circle-empty','No friends yet.'));
   for(const [title,filter] of [['Friends',r=>r.state==='accepted'],['Incoming requests',r=>r.state==='pending'&&r.direction==='incoming'],['Sent requests',r=>r.state==='pending'&&r.direction==='outgoing']]){
    const members=rows.filter(filter);if(!members.length)continue;
    if(title!=='Friends')list.append(make('h4','circle-section-title',title+' · '+members.length));
    for(const person of members){
     const accepted=person.state==='accepted',name=accepted?text(person.display_name,person.username):'@'+String(person.username||'').slice(0,24);
     const row=make('article','circle-person');row.dataset.state=accepted?'accepted':person.direction;const avatar=make('span','circle-person-avatar',name.replace(/^@/,'').split(/\s+/).slice(0,2).map(v=>Array.from(v)[0]||'').join('').toUpperCase()||'·');avatar.setAttribute('aria-hidden','true');
     const identity=make('div','circle-person-name');identity.append(make('strong','',name));
     if(accepted)identity.append(make('small','','@'+String(person.username||'').slice(0,24)));
     const actions=make('div','circle-person-actions');
     const action=(label,value)=>{
      const b=btn(label);b.disabled=pending; b.dataset.circleAction=value;
      b.addEventListener('click',async()=>{
       if(!current(who,run)||pending||!b.isConnected)return;
       if(value==='remove'&&!b.dataset.confirm){
        b.dataset.confirm='1';b.textContent='Confirm';b.classList.add('circle-remove-confirm');
        const cancel=btn('Cancel');cancel.dataset.circleAction='cancel-remove';
        cancel.addEventListener('click',()=>{if(!current(who,run)||pending||!cancel.isConnected)return;delete b.dataset.confirm;b.textContent='Remove';b.classList.remove('circle-remove-confirm');cancel.remove();b.focus({preventScroll:true})});
        actions.prepend(cancel);cancel.focus({preventScroll:true});return;
       }
       pending=true;inputs();for(const q of list.querySelectorAll('button'))q.disabled=true;status.textContent='Updating…';
       try{const result=await rpc('circle_respond',{p_relation:person.relation_id,p_action:value});if(!current(who,run))return;status.textContent=result===true?'Updated.':'Request no longer available.';await load(who,run)}
       catch{if(current(who,run)){status.textContent='Could not update. Try again.';pending=false;inputs();render(who,run)}}
      });actions.append(b);
     };
     if(accepted)action('Remove','remove');else if(person.direction==='incoming'){action('Accept','accept');action('Decline','decline')}else action('Cancel','cancel');
     row.append(avatar,identity,actions);list.append(row);
     if(accepted&&person.user_id)Promise.resolve(rpc('circle_read_avatar',{p_owner:person.user_id})).then(result=>{
      if(!current(who,run)||!row.isConnected||!Array.isArray(result))return;const data=result[0]?.jpeg_data_url;if(!validImage(data))return;
      const image=make('img');image.src=data;image.alt='';avatar.replaceChildren(image)
     }).catch(()=>{});
    }
   }
  }
  async function load(who,run){
   if(!current(who,run))return;const sequence=++loadSequence;
   try{const response=await rpc('circle_people',{});if(!current(who,run)||sequence!==loadSequence)return;
    if(!Array.isArray(response))throw Error('CIRCLE_UNAVAILABLE');
    rows=response.filter(r=>r&&typeof r.relation_id==='string'&&typeof r.username==='string'&&['accepted','pending'].includes(r.state)&&['incoming','outgoing'].includes(r.direction)&&(!r.user_id||r.user_id!==who));
    active=true;pending=false;inputs();render(who,run);
   }catch{if(current(who,run)&&sequence===loadSequence){rows=[];active=false;pending=false;inputs();count.textContent='';list.replaceChildren();status.textContent='Private circle unavailable.'}}
  }
  function open(){
   if(!refresh())return;opened=true;expanded=true;content.hidden=false;head.setAttribute('aria-expanded','true');const who=owner,run=++epoch;status.textContent='Checking private circle…';active=false;inputs();load(who,run).then(()=>{if(current(who,run)&&active&&status.textContent==='Checking private circle…')status.textContent=''});
  }
  head.addEventListener('click',()=>{if(!opened||!owner)return;expanded=!expanded;content.hidden=!expanded;head.setAttribute('aria-expanded',String(expanded));if(expanded&&!pending){status.textContent='Checking private circle…';load(owner,epoch).then(()=>{if(active&&status.textContent==='Checking private circle…')status.textContent=''})}});
  content.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();expanded=false;content.hidden=true;head.setAttribute('aria-expanded','false');head.focus()}});
  form.addEventListener('submit',async e=>{
   e.preventDefault();const who=owner,run=epoch;if(!current(who,run)||pending||!active)return;
   const username=alias.value.trim().toLowerCase().replace(/^@/,'');
   if(!/^[a-z][a-z0-9_]{2,23}$/.test(username)){status.textContent='Enter the exact username.';return}
   pending=true;inputs();status.textContent='Sending request…';
   try{const result=await rpc('circle_request',{p_username:username});if(!current(who,run))return;if(result!=='Request processed')throw Error('CIRCLE_UNAVAILABLE');alias.value='';status.textContent='Request processed.';await load(who,run)}
   catch{if(current(who,run)){pending=false;inputs();status.textContent='Could not send request. Try again.'}}
  });
  return {refresh,open,close:()=>{reset();mount.hidden=!owner}};
 }
 global.PlacesPrivateCircle={create};
})(window);
