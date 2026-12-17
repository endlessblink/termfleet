// E screenshots: type one message into the open terminal chat and press send (FAKE_SEND keeps it in this browser).
// SKIP_MS moves this page's clock forward afterwards, to picture the "not read after ~30 s" line without waiting.
(() => {
  const box = document.querySelector('.composer textarea');
  box.value = 'תריץ את הבדיקות שוב';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('.composer .send').click();
  const skip = Number(window.__SKIP_MS || 0);
  if (skip) setTimeout(() => { const real = Date.now; Date.now = () => real() + skip; }, 1500);
})();
