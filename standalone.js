// The parts only the installed app needs: opening with no signal, updates, dictation, printing.
{
App.standalone = true;

if ('serviceWorker' in navigator) addEventListener('load', async () => {
  try {
    const had = !!navigator.serviceWorker.controller, reg = await navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'});
    const offer = w => { if (w && had) App.offerUpdate?.(() => { let once = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (!once) { once = true; location.reload(); } }); w.postMessage('go'); }); };
    if (reg.waiting) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(reg.waiting); }); });
    setInterval(() => navigator.onLine && reg.update().catch(() => {}), 3.6e6);
    await navigator.serviceWorker.ready; App.offlineReady = true;
  } catch (e) { console.warn('offline', e); }
});

// Ask the browser not to clear this app's storage when the device runs short of space.
App.keepSafe = () => navigator.storage?.persist?.().catch(() => false);

let installer = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; });
App.canInstall = () => !!installer;
App.install = async () => { await installer?.prompt(); installer = null; };

// Dictation through the browser. In Chrome the sound goes to Google to be turned into text.
App.browserDictation = () => {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R) return null;
  let rec = null, onF = () => {}, onS = () => {};
  const set = r => { rec = r; onS({state: r ? 'listening' : 'idle'}); };
  return {
    active: () => !!rec, onFinal: f => { onF = f; }, onState: f => { onS = f; },
    stop() { const r = rec; set(null); r?.stop(); },
    start: () => new Promise((ok, no) => {
      const r = new R(); r.lang = 'en-GB'; r.continuous = true; r.interimResults = false;
      r.onstart = () => { set(r); ok(); };
      r.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onF({text: e.results[i][0].transcript}); };
      r.onerror = e => { if (['no-speech', 'aborted'].includes(e.error)) return; if (rec === r) set(null); no(Object.assign(new Error(e.error), {code: e.error === 'not-allowed' ? 'not_granted' : 'unavailable'})); };
      r.onend = () => { if (rec === r) try { r.start(); } catch { set(null); } };      // Chrome stops after a pause; carry on until told otherwise
      r.start();
    })
  };
};

App.printDoc = (html, title) => {
  const f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  f.onload = () => { const w = f.contentWindow, was = document.title; document.title = title; w.addEventListener('afterprint', () => { document.title = was; setTimeout(() => f.remove(), 500); }); w.focus(); w.print(); };
  f.srcdoc = html; document.body.append(f);
};
}
