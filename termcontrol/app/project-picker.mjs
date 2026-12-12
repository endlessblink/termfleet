/**
 * The project list of the "new agent" sheet (Noam, 11 Dec 2026: "תפריט בחירת הפרוחקטים גרוע"): search, the projects he
 * used last, then all of them. It stands in front of the form's own <select>, which stays the one place that holds the choice.
 */
const KEY = 'termcontrol-recent-projects';
const chevron = '<svg viewBox="0 0 12 12" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4l4 4 4-4"/></svg>';
const back = '<svg viewBox="0 0 10 18" width="10" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 2l6 7-6 7"/></svg>';
export function recentProjects(store = localStorage) { try { const ids = JSON.parse(store.getItem(KEY)); return Array.isArray(ids) ? ids : []; } catch { return []; } }
export function rememberProject(id, store = localStorage) { try { store.setItem(KEY, JSON.stringify([id, ...recentProjects(store).filter((x) => x !== id)].slice(0, 3))); } catch { /* private window */ } }

/** select: the form's picker. Returns paint(), called whenever the projects or the choice change. */
export function mountProjectPicker(select, { ui }) {
  const button = document.createElement('button'); button.type = 'button'; button.className = 'project-open'; button.setAttribute('aria-haspopup', 'dialog');
  select.classList.add('project-native'); select.tabIndex = -1; select.setAttribute('aria-hidden', 'true'); select.after(button);
  const options = () => [...select.options].filter((o) => o.value);
  const paint = () => {
    const chosen = select.selectedOptions[0], name = document.createElement('bdi');
    name.textContent = chosen?.textContent || ''; name.className = chosen?.value ? '' : 'empty-choice';
    button.replaceChildren(name); button.insertAdjacentHTML('beforeend', chevron); button.disabled = select.disabled || !options().length;
    button.setAttribute('aria-label', `${ui('Project', 'פרויקט')}: ${name.textContent}`);
  };
  const open = () => {
    const sheet = document.createElement('dialog'); sheet.className = 'project-sheet'; sheet.setAttribute('aria-label', ui('Choose a project', 'בחירת פרויקט'));
    sheet.innerHTML = `<header><button type="button" class="project-back" aria-label="${ui('Back', 'חזרה')}">${back}</button><h3>${ui('Choose a project', 'בחירת פרויקט')}</h3></header><input type="search" dir="auto" enterkeyhint="search" placeholder="${ui('Search', 'חיפוש')}" aria-label="${ui('Search projects', 'חיפוש פרויקט')}"><div class="project-list"></div>`;
    const list = sheet.querySelector('.project-list'), search = sheet.querySelector('input');
    const section = (label, items) => {
      if (!items.length) return;
      const h = document.createElement('h4'); h.textContent = label; list.append(h);
      for (const o of items) {
        const b = document.createElement('button'), n = document.createElement('bdi'); b.type = 'button'; n.textContent = o.textContent; b.append(n);
        if (o.value === select.value) b.setAttribute('aria-current', 'true');
        b.onclick = () => { select.value = o.value; rememberProject(o.value); select.dispatchEvent(new Event('change')); paint(); sheet.close(); };
        list.append(b);
      }
    };
    const draw = () => {
      const q = search.value.trim().toLowerCase(), all = options().filter((o) => o.textContent.toLowerCase().includes(q)).sort((a, b) => a.textContent.localeCompare(b.textContent));
      list.replaceChildren();
      if (!q) section(ui('Recent', 'אחרונים'), recentProjects().map((id) => all.find((o) => o.value === id)).filter(Boolean));
      section(q ? ui('Found', 'נמצאו') : ui('All projects', 'כל הפרויקטים'), all);
      if (!all.length) { const p = document.createElement('p'); p.textContent = ui('No project by that name', 'אין פרויקט בשם הזה'); list.append(p); }
      list.scrollTop = 0;
    };
    search.oninput = draw; sheet.querySelector('.project-back').onclick = () => sheet.close();
    // The sheet's own keys stay in it: Escape here goes back to the form and does not close the form.
    sheet.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && e.target === search) { e.preventDefault(); list.querySelector('button')?.click(); } });
    sheet.addEventListener('close', () => { sheet.remove(); button.focus(); });
    document.body.append(sheet); draw(); sheet.showModal(); sheet.querySelector('.project-back').focus();
  };
  button.onclick = open; select.focus = () => button.focus(); paint();
  return paint;
}
