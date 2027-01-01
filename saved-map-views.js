/* Account-scoped, local-only bookmarks: camera, zoom, and map appearance.
   Never modifies the travel library or its cloud/backup JSON. */
(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    else root.PlacesMapViews=api;
})(typeof globalThis==='object'?globalThis:this,function(){
    'use strict';
    const SECTION='mapViews',MAX=50,THEMES=['light','dark','satellite'];
    const validName=value=>typeof value==='string'&&value.trim().length>0&&value.trim().length<=48;
    const finite=Number.isFinite;
    const wrap=lng=>((lng+180)%360+360)%360-180;
    function validView(v){
        return !!v&&typeof v.id==='string'&&v.id.length>0&&v.id.length<=80&&validName(v.name)&&
            finite(v.lat)&&v.lat>=-90&&v.lat<=90&&finite(v.lng)&&v.lng>=-180&&v.lng<=180&&
            finite(v.zoom)&&v.zoom>=0&&v.zoom<=25&&THEMES.includes(v.theme);
    }
    function capture(map,theme){
        try{
            if(map.gl?.isMoving?.())return null;
            const center=map.getCenter(),zoom=map.getZoom();
            if(!center||!finite(center.lat)||center.lat< -90||center.lat>90||!finite(center.lng)||!finite(zoom)||zoom<0||zoom>25||!THEMES.includes(theme))return null;
            return {lat:center.lat,lng:wrap(center.lng),zoom,theme};
        }catch{return null;}
    }
    function newId(){
        if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
        return Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
    }
    function createModel({store,getAccountId,idFactory=newId}){
        const fail=error=>({ok:false,error});
        const identity=()=>{try{return getAccountId()||null}catch{return null}};
        const list=()=>{
            const id=identity();if(!id||!store)return fail('Sign in to use saved map views.');
            const result=store.read(SECTION,id);
            if(!result?.ok||!result.value.every(validView))return fail('Saved map views are unavailable on this browser.');
            return {ok:true,value:result.value,accountId:id};
        };
        function save(name,camera){
            if(!validName(name))return fail('Enter a name up to 48 characters.');
            const current=list();if(!current.ok)return current;
            let candidate;try{candidate={...camera,id:idFactory(),name:name.trim()}}catch{return fail('Could not create a view ID.')};
            if(!validView(candidate))return fail('Move to a map view and try again.');
            let issue='';
            const result=store.update(SECTION,current.accountId,rows=>{
                if(!rows.every(validView)){issue='Saved views need attention.';throw Error(issue)}
                if(rows.length>=MAX){issue='Remove a saved view before adding another (50 maximum).';throw Error(issue)}
                if(rows.some(row=>row.name.toLowerCase()===candidate.name.toLowerCase()||row.id===candidate.id)){issue='A saved view already uses that name.';throw Error(issue)}
                return [...rows,candidate];
            });
            return result?.ok?{ok:true,value:candidate}:fail(issue||'Could not save this view on this browser.');
        }
        function remove(viewId){
            const current=list();if(!current.ok)return current;
            let missing=false;
            const mutate=store.updateWithUndo||store.update;
            const result=mutate(SECTION,current.accountId,rows=>{
                if(!rows.every(validView))throw Error('invalid');
                if(!rows.some(row=>row.id===viewId)){missing=true;throw Error('missing')}
                return rows.filter(row=>row.id!==viewId);
            });
            return result?.ok?{ok:true,undoToken:result.undoToken,accountId:current.accountId}:fail(missing?'This view no longer exists.':'Could not remove this view on this browser.');
        }
        function undo(owner,token){
            if(!owner||owner!==identity()||typeof store?.undo!=='function')return fail('Undo is no longer available.');
            const result=store.undo(SECTION,owner,token);
            return result?.ok?{ok:true}:fail('Could not undo. Your saved views may have changed.');
        }
        return {list,save,remove,undo};
    }
    function mount({panel,store,getAccountId,getCamera,applyView}){
        if(!panel)return {refresh(){},clear(){}};
        const list=panel.querySelector('[data-map-views-list]'),form=panel.querySelector('form'),input=form.querySelector('input'),message=panel.querySelector('[role=status]');
        const model=createModel({store,getAccountId});
        let shownAccount=null,confirmId=null,undoAction=null,undoTimer=null;
        const undoSlot=document.createElement('div');undoSlot.className='map-view-undo';undoSlot.hidden=true;message.after(undoSlot);
        function clearUndoAction(){
            if(undoTimer!==null)clearTimeout(undoTimer);
            undoTimer=null;undoAction=null;undoSlot.hidden=true;undoSlot.replaceChildren();
        }
        function showUndo(result){
            clearUndoAction();
            if(!result.undoToken)return;
            const action=undoAction={owner:result.accountId,token:result.undoToken};
            const control=button('Undo removal',()=>{
                if(action!==undoAction||shownAccount!==action.owner)return;
                const restored=model.undo(action.owner,action.token);
                clearUndoAction();refresh();announce(restored.ok?'Saved view restored.':restored.error);
                if(restored.ok)list.querySelector('.map-view-open')?.focus({preventScroll:true});
            });
            undoSlot.append(control);undoSlot.hidden=false;control.focus({preventScroll:true});
            undoTimer=setTimeout(clearUndoAction,30000);
        }
        const announce=value=>{if(message.textContent!==value)message.textContent=value;};
        function clearState(){clearUndoAction();shownAccount=null;confirmId=null;list.replaceChildren();form.hidden=true;input.value='';announce('');}
        function clear(){clearState();panel.open=false;}
        const button=(text,fn,cl='glass-btn map-view-action')=>{
            const owner=shownAccount,el=document.createElement('button');el.type='button';el.className=cl;el.textContent=text;
            el.addEventListener('click',()=>{
                if(!owner||!el.isConnected||!panel.open||shownAccount!==owner)return;
                const current=model.list();
                if(!current.ok||current.accountId!==owner)return;
                fn();
            });
            return el;
        };
        function refresh(){
            if(!panel.open)return;
            const result=model.list();
            if(!result.ok){clearState();announce(result.error);return;}
            if(shownAccount!==result.accountId){clearUndoAction();input.value='';confirmId=null;shownAccount=result.accountId;}
            form.hidden=false;list.replaceChildren();
            if(!result.value.length){const p=document.createElement('p');p.className='map-view-hint';p.textContent='No saved views yet.';list.append(p);}
            for(const view of result.value){
                const row=document.createElement('div');row.className='map-view-row';
                const open=button(view.name,()=>{
                    const latest=model.list();
                    const selected=latest.ok&&latest.accountId===shownAccount&&latest.value.find(v=>v.id===view.id);
                    if(!selected){refresh();announce('That view is no longer available.');return;}
                    const result=applyView(selected);
                    if(result?.ok===false)announce(result.error||'Could not open this view.');
                },'glass-btn map-view-open');
                const caption=document.createElement('small');caption.textContent=view.theme[0].toUpperCase()+view.theme.slice(1);
                open.append(caption);row.append(open);
                if(confirmId===view.id){
                    row.append(button('Cancel',()=>{confirmId=null;refresh();}),button('Remove',()=>{
                        const latest=model.list();if(!latest.ok||latest.accountId!==shownAccount){refresh();announce('Your account changed. Try again.');return;}
                        const result=model.remove(view.id);confirmId=null;refresh();announce(result.ok?'Saved view removed.':result.error);if(result.ok)showUndo(result);
                    }));
                }else{
                    const remove=button('',()=>{confirmId=view.id;refresh();list.querySelector('[data-confirm-row]')?.focus();});
                    const glyph=document.createElement('i');glyph.className='fa-solid fa-xmark';glyph.setAttribute('aria-hidden','true');remove.append(glyph);remove.setAttribute('aria-label','Remove saved view '+view.name);row.append(remove);
                }
                if(confirmId===view.id)row.lastElementChild.dataset.confirmRow='';
                list.append(row);
            }
        }
        panel.addEventListener('toggle',()=>{if(panel.open){announce('');refresh();}else{clearUndoAction();confirmId=null;announce('');}});
        form.addEventListener('submit',event=>{
            event.preventDefault();
            if(!shownAccount||model.list().accountId!==shownAccount){refresh();announce('Your account changed. Try again.');return;}
            const camera=getCamera();
            if(!camera){announce('Wait for the map to settle, then save this view.');return;}
            const result=model.save(input.value,camera);
            if(result.ok){clearUndoAction();input.value='';refresh();announce('Map view saved.');input.focus({preventScroll:true});}
            else announce(result.error);
        });
        return {refresh,clear};
    }
    return {SECTION,validView,capture,createModel,mount};
});
