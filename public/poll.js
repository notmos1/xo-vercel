// Gentle polling to protect the free database quota: slows down when nothing changes,
// pauses in hidden tabs, backs off on errors, and stops when the server says the limit is reached.
function startPolling(pollOnce, onStatus){
  let delay=1500,idleSince=Date.now(),errs=0,timer=null,stopped=false;
  const wait=()=>{const idle=Date.now()-idleSince;
    if(errs)return Math.min(30000,2000*Math.pow(2,errs-1));
    return idle>10*60e3?15000:idle>2*60e3?6000:idle>20e3?3000:1500};
  async function tick(){
    clearTimeout(timer);if(stopped)return;
    if(document.hidden){timer=setTimeout(tick,5000);return}
    try{const changed=await pollOnce();errs=0;onStatus&&onStatus('');if(changed)idleSince=Date.now()}
    catch(e){
      if(e&&e.limit){onStatus&&onStatus(e.message);stopped=true;return}
      errs++;onStatus&&onStatus('Connection lost. Reconnecting...')}
    timer=setTimeout(tick,wait());
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!stopped){idleSince=Date.now();tick()}});
  window.addEventListener('online',()=>{errs=0;tick()});
  timer=setTimeout(tick,delay);
  return {bump(){idleSince=Date.now()},stop(){stopped=true;clearTimeout(timer)}};
}
