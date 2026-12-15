export const pushSupported=()=>'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// Phone notifications (TF-096 part 7). Each step reports a failure to the bridge so a
// sign-up that silently fails can be explained; a phone that already allowed
// notifications signs itself up when the app opens.

export function reportPush(step,error){try{fetch('/api/push/report',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({step,error:String(error?.message || error || ''),standalone:matchMedia('(display-mode: standalone)').matches,ua:navigator.userAgent.slice(0,160)})});}catch{}}

async function activeNotificationWorker(registration) {
  const worker = registration.installing || registration.waiting || registration.active;
  if (!worker) throw Error('The notification worker is unavailable.');
  if (worker.state === 'activated') return worker;
  await new Promise((resolve, reject) => {
    const finish = error => { clearTimeout(timer); worker.removeEventListener('statechange', changed); error ? reject(error) : resolve(); };
    const changed = () => { if (worker.state === 'activated') finish(); else if (worker.state === 'redundant') finish(Error('The notification worker changed.')); };
    const timer = setTimeout(() => finish(Error('The notification worker is still updating.')), 8000);
    worker.addEventListener('statechange', changed); changed();
  });
  return worker;
}
export function notificationPickupVersion(worker) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const finish = (error, version) => { clearTimeout(timer); channel.port1.close(); channel.port2.close(); error ? reject(error) : resolve(version); };
    const timer = setTimeout(() => finish(Error('The notification worker does not support pickup yet.')), 5000);
    channel.port1.onmessage = event => event.data?.version === 1 ? finish(null, 1) : finish(Error('Unsupported notification pickup version.'));
    try { worker.postMessage({ type: 'push-pickup-version' }, [channel.port2]); } catch (error) { finish(error); }
  });
}

export function createNotificationRegistration({ui,onSignedUp}) {
return async function enableNotifications({quiet=false}={}){
  let step='support';
  try{
    if(!pushSupported())throw new Error(ui('This browser cannot show notifications. On iPhone, add TermControl to the home screen (Share, then Add to Home Screen), open it from there, and tap this again.','הדפדפן הזה לא יכול להציג התראות. באייפון, הוסיפו את TermControl למסך הבית (שיתוף ← הוספה למסך הבית), פתחו משם והקישו שוב.'));
    step='permission';
    const permission=quiet?Notification.permission:await Notification.requestPermission();
    // Chrome on Android can hide the question without asking (it stays "default"):
    // then say where to switch it on, instead of claiming it was blocked.
    const where=matchMedia('(display-mode: standalone)').matches
      ?ui('Long-press the TermControl icon on your home screen, open App info, then Notifications, and switch them on.','לחצו לחיצה ארוכה על סמל TermControl במסך הבית, פתחו "פרטי האפליקציה", ואז "התראות", והפעילו.')
      :ui('In Chrome open Settings, Site settings, Notifications, and allow this site.','בכרום פתחו הגדרות, הגדרות אתר, התראות, ואפשרו את האתר הזה.');
    if(permission==='default')throw new Error(ui('Your phone hid the allow question. ','הטלפון הסתיר את שאלת האישור. ')+where);
    if(permission!=='granted')throw new Error(ui('Notifications are turned off for this app. ','ההתראות כבויות לאפליקציה הזו. ')+where);
    step='worker';
    const reg=await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const worker=await activeNotificationWorker(reg);
    const pickupVersion=await notificationPickupVersion(worker);
    step='key';
    const {publicKey}=await (await fetch('/api/push/key')).json();
    const key=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-publicKey.length%4)%4)),c=>c.charCodeAt(0));
    step='subscribe';
    const subscription=(await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    step='save';
    const r=await fetch('/api/push/subscribe',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({subscription,pickupVersion})});
    const saved=await r.json();
    if(!r.ok)throw new Error(saved.error);
    if(saved.pickup?.version!==pickupVersion || !saved.pickup?.epoch)throw new Error(ui('Notification pickup is not available on this server yet.','איסוף ההתראות עדיין לא זמין בשרת הזה.'));
    onSignedUp();
    worker.postMessage({type:'push-pickup-reconcile'});
  }catch(e){if(!quiet || step!=='support')reportPush(step,e);throw e;}
}
}

export function installNotificationRegistration({enableNotifications,onEnabled}) {
// Not asked yet on this phone: ask on the first tap anywhere (browsers show the
// allow prompt only after a tap), so notifications do not depend on finding a link.
if(pushSupported() && Notification.permission==='default'){
  const askOnce=()=>{document.removeEventListener('pointerup',askOnce,true);reportPush('first-tap','');enableNotifications().then(()=>{reportPush('on','');onEnabled();}).catch(()=>{});};
  document.addEventListener('pointerup',askOnce,true);
}
// Already allowed on this phone: sign up again quietly (a sign-up can be dropped).
if(pushSupported() && Notification.permission==='granted')setTimeout(()=>enableNotifications({quiet:true}).catch(()=>{}),3000);
// Design ג: what Noam looks at leaves the phone's summary notification (the chat he opened, or the
// finished lines when he is on the app's home).
if(pushSupported()){
  const seen=()=>{if(document.visibilityState==='visible')navigator.serviceWorker?.controller?.postMessage({type:'summary-seen',url:location.hash?`/${location.hash}`:'/'});};
  document.addEventListener('visibilitychange',seen);addEventListener('hashchange',seen);setTimeout(seen,1500);
}

}
