/* Decorative only; no coordinates, map state, or account information. */
(() => {
  const overlay=document.getElementById('snowfallOverlay'),toggle=document.getElementById('snowfallToggleBtn');
  if(!overlay||!toggle)return;
  const key='placesplus_snowfall_v1';
  let enabled=true;
  try { enabled=localStorage.getItem(key)!=='off'; } catch {}
  function render(){
    overlay.hidden=!enabled;
    toggle.classList.toggle('active',enabled);
    toggle.setAttribute('aria-checked',String(enabled));
    if(enabled&&!overlay.childElementCount){
      const fragment=document.createDocumentFragment(),count=26;
      for(let i=0;i<count;i++){
        const flake=document.createElement('span');flake.className='seasonal-flake';
        // Evenly dispersed starts with varied speeds, sizes, drift and phase.
        const n=(i*17)%count,seconds=17+(i*7%13),size=2+(i*3%5)*.62;
        flake.style.setProperty('--flake-x',((n+.35)/count*100)+'%');
        flake.style.setProperty('--flake-size',size+'px');
        flake.style.setProperty('--flake-duration',seconds+'s');
        flake.style.setProperty('--flake-delay',(-seconds*((i*11%29)/29))+'s');
        flake.style.setProperty('--flake-drift',((i*19%55)-27)+'px');
        flake.style.setProperty('--flake-opacity',(.43+(i*7%6)*.065).toFixed(2));
        fragment.append(flake);
      }
      overlay.append(fragment);
    }
  }
  toggle.addEventListener('click',()=>{enabled=!enabled;try{localStorage.setItem(key,enabled?'on':'off')}catch{}render()});
  const syncVisibility=()=>overlay.classList.toggle('snowfall-paused',document.hidden);
  document.addEventListener('visibilitychange',syncVisibility);syncVisibility();
  render();
})();
