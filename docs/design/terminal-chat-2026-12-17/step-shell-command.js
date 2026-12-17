// Live check: type a harmless command into a plain terminal's "$" line and send it for real.
(() => {
  const box = document.querySelector('.composer textarea');
  box.value = 'echo termfleet-phone-check';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('.composer .send').click();
})();
