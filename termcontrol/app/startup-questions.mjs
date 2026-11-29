/** Approved card A / setting B (29 Nov). Rendering has no authority to answer or save. */
function mount(container, className) {
  const document = container.ownerDocument;
  const root = document.createElement('section');
  root.className = `startup-ui ${className}`;
  root.lang = 'he'; root.dir = 'rtl';
  container.replaceChildren(root);
  let alive = true;
  const element = (tag, className, text, parent = root) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  };
  const button = (label, className, parent) => {
    const node = element('button', className, label, parent); node.type = 'button'; return node;
  };
  return { root, element, button, alive: () => alive, destroy() { alive = false; root.remove(); } };
}

function accepted(result) {
  if (result?.ok !== true || result.error) throw Error(result?.error || 'לא התקבל אישור. אפשר לנסות שוב.');
}

export function renderStartupQuestion(container, question, { onApprove, onDefer } = {}) {
  const view = mount(container, 'startup-ask');
  const { root, element, button } = view;
  root.setAttribute('role', 'group'); root.setAttribute('aria-label', 'שאלה מהסוכן');
  const provider = String(question.provider || 'הסוכן');
  const project = String(question.project || 'הפרויקט');
  const who = element('p', 'startup-who');
  element('span', 'startup-glyph', '◆', who).setAttribute('aria-hidden', 'true');
  element('bdi', '', `${provider} · ${project}`, who);
  element('p', 'startup-question', `${provider} מחכה לאישור שלך כדי להתחיל`);
  const hookCount = Number.isSafeInteger(question.hookCount) && question.hookCount > 0 ? question.hookCount : null;
  element('p', 'startup-description', question.kind === 'hooks-review'
    ? (hookCount === null ? 'יש כלים אוטומטיים חדשים או שהשתנו. הסוכן שואל אם מותר להפעיל אותם.'
      : `בפרויקט ${project} נוספו או השתנו ${hookCount} כלים אוטומטיים, והוא רוצה אישור להפעיל אותם.`)
    : `זו הפעם הראשונה שהוא עובד בתיקייה של ${project}, והוא שואל אם מותר.`);
  const options = element('div', 'startup-options');
  const approve = button('לאשר', '', options), defer = button('לא עכשיו', '', options);
  const status = element('p', 'startup-status'); status.setAttribute('role', 'status');
  const error = element('p', 'startup-error'); error.setAttribute('role', 'alert');
  let busy = false;
  const showState = state => {
    options.hidden = ['answered', 'closed', 'auto-answered'].includes(state);
    status.textContent = state === 'deferred' ? 'הסוכן ממשיך לחכות. השאלה נשארת ברשימה ״מחכה לך״.'
      : state === 'auto-answered' ? 'אושר אוטומטית לפי ההגדרה שלך.'
      : state === 'answered' ? 'האישור נשלח.' : state === 'closed' ? 'השאלה כבר אינה פתוחה.' : '';
  };
  showState(question.state);
  const act = async (handler, state) => {
    if (busy || !view.alive()) return;
    busy = true; approve.disabled = true; defer.disabled = true;
    root.setAttribute('aria-busy', 'true'); error.textContent = '';
    try {
      if (typeof handler !== 'function') throw Error('הפעולה אינה זמינה כרגע.');
      accepted(await handler(question));
      if (view.alive()) showState(state);
    } catch (failure) { if (view.alive()) error.textContent = failure.message || 'הפעולה לא הושלמה.'; }
    finally {
      busy = false;
      if (view.alive()) { approve.disabled = false; defer.disabled = false; root.removeAttribute('aria-busy'); }
    }
  };
  approve.addEventListener('click', () => act(onApprove, 'answered'));
  defer.addEventListener('click', () => act(onDefer, 'deferred'));
  return { destroy: view.destroy };
}

export function renderStartupSetting(container, policy, { project = null, onChange } = {}) {
  const view = mount(container, 'startup-setting');
  const { root, element, button } = view;
  let current = policy && (policy.scope === 'all' || (policy.scope === 'project' && typeof policy.project === 'string' && policy.project.startsWith('/')))
    ? { enabled: policy.enabled === true, scope: policy.scope, project: policy.scope === 'all' ? null : policy.project }
    : { enabled: false, scope: 'all', project: null };
  let busy = false;
  const row = element('div', 'startup-setting-row'), text = element('div', 'startup-setting-text', undefined, row);
  const label = 'לאשר שאלות התחלה אוטומטית';
  element('p', 'startup-setting-title', label, text);
  const covers = element('ul', 'startup-covers', undefined, text);
  for (const [content, path] of [
    ['אישור לעבוד בתיקייה', '<path d="M3 7h7l2 2h9v10H3z"/>'],
    ['אישור לכלים אוטומטיים חדשים', '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/><path d="M11 7.5h4.5V13"/>'],
  ]) {
    const item = element('li', '', undefined, covers);
    const icon = element('span', 'startup-icon', undefined, item);
    icon.setAttribute('aria-hidden', 'true');
    // Fixed approved artwork only; external values are always textContent.
    icon.innerHTML = `<svg viewBox="0 0 24 24">${path}</svg>`;
    element('span', '', content, item);
  }
  element('p', 'startup-setting-detail', 'רק לסוכנים ש־TermFleet הפעיל. כל שאר השאלות ממשיכות לשאול אותך.', text);
  const scopes = element('div', 'startup-scope', undefined, text);
  scopes.setAttribute('role', 'group'); scopes.setAttribute('aria-label', 'איפה לאשר אוטומטית');
  const all = button('בכל הפרויקטים', '', scopes), only = button('רק בפרויקט הזה', '', scopes);
  const toggle = button('', 'startup-switch', row);
  toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-label', label);
  const error = element('p', 'startup-error'); error.setAttribute('role', 'alert');
  const scopeNotice = element('p', 'startup-scope-notice'); scopeNotice.setAttribute('role', 'status');
  const count = Number.isSafeInteger(policy?.autoApprovedToday) && policy.autoApprovedToday >= 0 ? policy.autoApprovedToday : null;
  const log = element('p', 'startup-auto-log', undefined, text);
  const check = element('span', 'startup-icon', undefined, log);
  check.setAttribute('aria-hidden', 'true');
  check.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>';
  element('span', '', count === null ? '' : `אושרו לבד היום: ${count}. כל אחד מהם רשום ברשימה "מה קרה".`, log);
  const draw = () => {
    const mismatch = current.scope === 'project' && current.project !== project;
    toggle.setAttribute('aria-checked', String(current.enabled)); toggle.disabled = busy || mismatch;
    scopes.hidden = !current.enabled && !mismatch;
    all.setAttribute('aria-pressed', String(current.scope === 'all'));
    only.setAttribute('aria-pressed', String(current.scope === 'project' && !mismatch));
    scopeNotice.textContent = mismatch ? `ההגדרה שמורה לפרויקט ${current.project}. בחר במפורש היכן להפעיל אותה.` : '';
    all.disabled = busy;
    only.disabled = busy || typeof project !== 'string' || !project.startsWith('/');
    log.hidden = !current.enabled || count === null;
  };
  const save = async next => {
    if (busy || !view.alive()) return;
    busy = true; error.textContent = ''; root.setAttribute('aria-busy', 'true'); draw();
    try {
      if (typeof onChange !== 'function') throw Error('שמירת ההגדרה אינה זמינה כרגע.');
      accepted(await onChange(next));
      if (view.alive()) current = next;
    } catch (failure) { if (view.alive()) error.textContent = failure.message || 'ההגדרה לא נשמרה.'; }
    finally { busy = false; if (view.alive()) { root.removeAttribute('aria-busy'); draw(); } }
  };
  toggle.addEventListener('click', () => save({ ...current, enabled: !current.enabled }));
  all.addEventListener('click', () => save({ enabled: true, scope: 'all', project: null }));
  only.addEventListener('click', () => save({ enabled: true, scope: 'project', project }));
  draw();
  return { destroy: view.destroy };
}
