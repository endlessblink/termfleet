// H screenshots: open the "Open new" sheet from the terminals list; KIND=chat also taps the chat row.
(() => {
  const plus = document.querySelector('.addagent.mobile-create') || document.querySelector('.addagent');
  plus?.click();
  if (window.__KIND) setTimeout(() => document.querySelector(`.open-kind[data-kind="${window.__KIND}"]`)?.click(), 1500);
})();
