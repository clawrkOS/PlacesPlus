/* Optional public reconnect screen. Failure never delays or changes normal startup. */
(() => {
  'use strict';
  if(!window.isSecureContext||!('serviceWorker' in navigator))return;
  const install=()=>navigator.serviceWorker.register('./offline-worker.js',{scope:'./',updateViaCache:'none'}).catch(()=>{});
  if(document.readyState==='complete')install();
  else window.addEventListener('load',install,{once:true});
})();
