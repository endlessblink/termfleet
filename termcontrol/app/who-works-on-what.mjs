// S2.132 — Approved "Who works on what" screen (variant B: docs/design/parallel-agents-2026-11-29/list-b.html)
// Renders board overview lines into 3 plain groups:
//   1. Needs decision (צריך החלטה)
//   2. Still in the agent's folder (עדיין בתיקייה של הסוכן)
//   3. Inside the project (בתוך הפרויקט)
// Plus the quiet finished-folders footer count.

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

export function agentInitial(owner) {
  const s = String(owner || '').trim();
  if (/codex/i.test(s)) return 'X';
  if (/claude|opus|sonnet/i.test(s)) return 'C';
  if (/antigravity|gemini/i.test(s)) return 'A';
  return (Array.from(s)[0] || '?').toUpperCase();
}

export function parseWorkOverview(lines = [], folderLines = []) {
  const needsDecision = [];
  const inFolder = [];
  const inProject = [];

  for (const raw of Array.isArray(lines) ? lines : []) {
    const line = String(raw || '').trim();
    if (!line || /no work is recorded on the board yet/i.test(line)) continue;
    const sep = line.indexOf(': ');
    const dash = line.lastIndexOf(' — ');
    if (sep <= 0 || dash <= sep) continue;
    const owner = line.slice(0, sep).trim();
    const title = line.slice(sep + 2, dash).trim();
    const stateText = line.slice(dash + 3).trim();
    const item = { owner, initial: agentInitial(owner), title, stateText };
    if (/cannot be joined|needs a decision/i.test(stateText)) {
      needsDecision.push(item);
    } else if (/inside the project/i.test(stateText)) {
      inProject.push(item);
    } else {
      inFolder.push(item);
    }
  }

  let finishedFolders = 0;
  for (const raw of Array.isArray(folderLines) ? folderLines : []) {
    if (String(raw || '').startsWith('finished\t')) finishedFolders += 1;
  }

  return { needsDecision, inFolder, inProject, finishedFolders };
}

export function renderWhoWorksOnWhatHtml({ project = 'termfleet', lines = [], folderLines = [] } = {}, ui = (en) => en) {
  const { needsDecision, inFolder, inProject, finishedFolders } = parseWorkOverview(lines, folderLines);

  const decisionSection = needsDecision.length
    ? `<section class="ww-grp">
        <div class="ww-gh need"><span class="ww-g">◆</span>${esc(ui('Needs a decision', 'צריך החלטה'))}<span class="ww-n">${needsDecision.length}</span></div>
        ${needsDecision.map((item) => `<div class="ww-card need">
          <div class="ww-top2"><span class="ww-av">${esc(item.initial)}</span><span class="ww-nm" dir="auto">${esc(item.title)}</span><span class="ww-who">${esc(item.owner)}</span></div>
          <p>${esc(ui('Two agents changed the same area. Choose which change stays.', 'שני סוכנים שינו את אותו חלק. צריך לבחור איזה שינוי נשאר.'))}</p>
        </div>`).join('')}
      </section>`
    : '';

  const folderSection = inFolder.length
    ? `<section class="ww-grp">
        <div class="ww-gh">${esc(ui("Still in the agent's folder", 'עדיין בתיקייה של הסוכן'))}<span class="ww-n">${inFolder.length}</span></div>
        <div class="ww-card">${inFolder.map((item) => `<div class="ww-it"><span class="ww-av">${esc(item.initial)}</span><span class="ww-nm" dir="auto">${esc(item.title)}</span><span class="ww-who">${esc(item.owner)}</span></div>`).join('')}</div>
      </section>`
    : '';

  const projectSection = inProject.length
    ? `<section class="ww-grp">
        <div class="ww-gh">${esc(ui('Inside the project', 'בתוך הפרויקט'))}<span class="ww-n">${inProject.length}</span></div>
        <div class="ww-card">${inProject.map((item) => `<div class="ww-it"><span class="ww-av">${esc(item.initial)}</span><span class="ww-nm" dir="auto">${esc(item.title)}</span><span class="ww-who">${esc(item.owner)}</span></div>`).join('')}</div>
      </section>`
    : '';

  const empty = !needsDecision.length && !inFolder.length && !inProject.length
    ? `<p class="ww-quiet">${esc(ui('No active agent work is recorded on this project board yet.', 'עדיין אין עבודה פעילה של סוכנים בלוח הפרויקט הזה.'))}</p>`
    : '';

  const footer = finishedFolders > 0
    ? `<p class="ww-quiet">${esc(ui(`${finishedFolders} finished work folders can be cleaned up`, `${finishedFolders} תיקיות עבודה גמורות אפשר לנקות`))}</p>`
    : '';

  return `<div class="ww-screen">
    <div class="ww-top"><div><h2>${esc(ui('Who works on what', 'מי עובד על מה'))}</h2><div class="ww-sub">${esc(project)}</div></div></div>
    ${decisionSection}${folderSection}${projectSection}${empty}${footer}
  </div>`;
}

export const whoWorksOnWhatCss = `
.ww-screen{max-width:760px;margin:0 auto;padding:14px 16px 32px}
.ww-top{display:flex;align-items:center;gap:10px;padding:4px 2px 12px;border-bottom:1px solid var(--line);margin:0 0 16px}
.ww-top h2{font-size:17px;font-weight:500;margin:0}
.ww-top .ww-sub{font-size:13px;color:var(--muted)}
.ww-grp{margin:0 0 20px}
.ww-gh{display:flex;align-items:baseline;gap:8px;font-size:13.5px;font-weight:500;color:var(--muted);margin:0 2px 8px}
.ww-gh.need{color:#dcb875}
.ww-g{color:#dcb875;font-size:11px}
.ww-gh .ww-n{font-weight:400;margin-inline-start:4px}
.ww-card{border:1px solid var(--line);border-radius:12px;background:var(--surface)}
.ww-card.need{border-color:var(--line-strong,var(--line));padding:14px}
.ww-it{display:flex;align-items:center;gap:12px;padding:11px 14px;border-top:1px solid var(--line)}
.ww-it:first-child{border-top:0}
.ww-av{width:28px;height:28px;border-radius:8px;background:var(--surface-2);border:1px solid var(--line);display:grid;place-items:center;font-size:12.5px;font-weight:500;flex:none}
.ww-nm{font-size:15px;line-height:1.4;flex:1;min-width:0}
.ww-who{font-size:12.5px;color:var(--muted);white-space:nowrap}
.ww-top2{display:flex;align-items:center;gap:12px}
.ww-card.need p{margin:8px 0 0;font-size:14px;color:var(--muted)}
.ww-quiet{font-size:13.5px;color:var(--muted);margin:16px 2px 0}
`;
