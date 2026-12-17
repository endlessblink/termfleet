// H screenshots: the "Open new" sheet after tapping the chat row (Claude or Codex and the first message appear).
window.__KIND = 'chat';
(() => {
  const plus = document.querySelector('.addagent.mobile-create') || document.querySelector('.addagent');
  plus?.click();
  setTimeout(() => {
    const picker = document.querySelector('.newagent select');
    const first = [...(picker?.options || [])].find((o) => o.value);
    if (first) { picker.value = first.value; picker.dispatchEvent(new Event('change')); }
    document.querySelector('.open-kind[data-kind="chat"]')?.click();
  }, 1500);
})();
