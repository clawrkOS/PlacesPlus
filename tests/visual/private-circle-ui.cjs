const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),{chromium}=require('playwright');
(async()=>{
 const serverless=(await import(require('url').pathToFileURL(require.resolve('@sparticuz/chromium')).href)).default;
 const browser=await chromium.launch({executablePath:await serverless.executablePath(),args:serverless.args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('http://circle.test/',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('http://circle.test/');
  await page.setContent('<span id="dockAvatarInitials"></span><button id="profileAvatarButton"><span id="profileAvatar"></span></button><section id="profileAvatarEditor" hidden><span id="profileAvatarPreview"></span><input id="profileAvatarFile" type="file"><p id="profileAvatarStatus"></p><div class="profile-avatar-editor-actions"><button id="profileAvatarRemove">Remove</button><button id="profileAvatarCancel">Cancel</button><button id="profileAvatarSave">Save</button></div></section><div id="profileCircleMount"></div>');
  await page.addScriptTag({path:path.resolve(__dirname,'../../profile-avatar.js')});await page.addScriptTag({path:path.resolve(__dirname,'../../private-circle.js')});
  await page.evaluate(()=>{
   const jpeg=(color)=>{const c=document.createElement('canvas');c.width=c.height=192;const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,192,192);return c.toDataURL('image/jpeg')};
   window.A=jpeg('red');window.B=jpeg('blue');window.X=jpeg('gray');
   window.owner='A';window.enabled=true;window.remote={B:{revision:1,jpeg_data_url:B}};window.calls=[];window.people=[{relation_id:'r1',user_id:null,username:'friend',display_name:null,state:'pending',direction:'incoming'}];
   localStorage.setItem('placesplus.profile-avatar.v1.A',A);
   window.rpc=async(name,args)=>{
    calls.push({owner,name,args});if(window.missing)throw Error('RPC missing');
    if(name==='circle_read_avatar')return remote[args.p_owner]?[remote[args.p_owner]]:[];
    if(name==='circle_save_avatar'){const state=remote[owner];if((state?.revision||0)!==args.p_expected_revision)throw Error('AVATAR_CONFLICT');remote[owner]={revision:(state?.revision||0)+1,jpeg_data_url:args.p_jpeg};return remote[owner].revision}
    if(name==='circle_people')return people.map(x=>({...x}));
    if(name==='circle_request'){people.push({relation_id:'r2',user_id:null,username:args.p_username,display_name:null,state:'pending',direction:'outgoing'});return 'Request processed'}
    if(name==='circle_respond'){if(args.p_action==='accept')people=[{relation_id:'r1',user_id:'B',username:'friend',display_name:'Friend',state:'accepted',direction:'incoming'},...people.filter(x=>x.relation_id!=='r1')];else people=people.filter(x=>x.relation_id!==args.p_relation);return true}
   };
   window.avatar=PlacesProfileAvatar.create({getOwner:()=>owner,getInitials:()=>owner,syncEnabled:()=>enabled,rpc});
   window.circle=PlacesPrivateCircle.create({mount:document.querySelector('#profileCircleMount'),getOwner:()=>owner,enabled:()=>enabled,rpc});
   avatar.refresh();circle.open();
  });
  const click=s=>page.locator(s).click();const wait=fn=>page.waitForFunction(fn);
  await wait(()=>document.querySelector('#profileAvatar img')?.src===A);
  assert.equal(await page.evaluate(()=>calls.filter(c=>c.name==='circle_save_avatar').length),0,'local photo not automatically uploaded');
  await click('#profileAvatarButton');await wait(()=>!document.getElementById('profileAvatarSave').disabled);
  await click('#profileAvatarSave');await wait(()=>remote.A?.jpeg_data_url===A);
  await click('.circle-header');await page.locator('.circle-person').filter({hasText:'friend'}).getByRole('button',{name:'Accept'}).click();
  await wait(()=>document.querySelector('.circle-person img')?.src===B);
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes('B')).length),0,'friend photo not cached');
  await page.locator('.circle-invite input').fill('@other');await click('.circle-invite button');await page.getByText('other',{exact:true}).waitFor();
  await page.locator('.circle-person').filter({hasText:'other'}).getByRole('button',{name:'Cancel'}).click();await wait(()=>!document.querySelector('.circle-person')?.textContent.includes('other'));
  await page.locator('.circle-person').filter({hasText:'Friend'}).getByRole('button',{name:'Remove'}).click();await page.locator('.circle-person').filter({hasText:'Friend'}).getByRole('button',{name:'Confirm'}).click();await wait(()=>document.querySelectorAll('.circle-person').length===0);
  await click('#profileAvatarButton');await wait(()=>!document.getElementById('profileAvatarRemove').disabled);
  await click('#profileAvatarRemove');
  await page.evaluate(()=>remote.A={revision:2,jpeg_data_url:X});
  await click('#profileAvatarSave');await wait(()=>document.getElementById('profileAvatarStatus').textContent.includes('Changed on another device'));
  assert.equal(await page.evaluate(()=>document.querySelector('#profileAvatar img').src),await page.evaluate(()=>X));
  assert.equal(await page.evaluate(()=>remote.A.revision),2);
  await click('#profileAvatarSave');await wait(()=>remote.A.revision===3&&remote.A.jpeg_data_url===null);
  await page.evaluate(()=>{owner='B';avatar.refresh();circle.refresh();circle.open()});
  await wait(()=>document.querySelector('#profileAvatar img')?.src===B);
  await page.evaluate(()=>{owner='A';localStorage.setItem('placesplus.profile-avatar.v1.A',A);avatar.refresh();circle.refresh()});
  await wait(()=>!document.querySelector('#profileAvatar img'));
  await click('#profileAvatarButton');await wait(()=>document.getElementById('profileAvatarStatus').textContent.includes('Saved to your account'));
  assert.equal(await page.locator('#profileAvatarSave').isDisabled(),true,'tombstone does not resurrect old device photo');
  await click('#profileAvatarCancel');
  await page.evaluate(()=>{missing=true;owner='C';avatar.refresh();circle.refresh();circle.open()});
  await click('#profileAvatarButton');await wait(()=>document.getElementById('profileAvatarStatus').textContent.includes('unavailable'));
  assert.equal(await page.locator('#profileAvatarSave').isDisabled(),true);
  await click('#profileAvatarCancel');await page.evaluate(()=>{owner=null;avatar.refresh();circle.refresh()});
  assert.equal(await page.locator('#profileCircleMount').isHidden(),true);assert.equal(await page.locator('#dockAvatarInitials img').count(),0);
  console.log('Private circle + avatar mock QA PASS: explicit migration, accept/invite/cancel/remove, friend cache isolation, CAS conflict/tombstone, account switch, missing RPC.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
