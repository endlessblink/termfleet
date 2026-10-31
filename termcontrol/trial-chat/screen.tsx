import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Draft, emptyDraft, loadDraft, saveDraft } from './drafts';
import { detailKinds, Entry, mergeEntries, readingKinds, receipt, View } from './model';
import { TrialControl } from './trial-switch';

const time = (value: string) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store',
    ...(body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
  if (!response.ok) throw Error(response.status === 401 ? 'Please sign in again. Your draft is kept.' : 'The connection is unavailable. Your draft is kept.');
  return response.json();
}
export function Creature() {
  return <svg className="creature" viewBox="0 0 48 48" aria-hidden="true"><path fill="#bd8b75" d="M10 10Q24 1 38 10L43 24 37 39Q24 47 11 38L5 24Z" /><path fill="#f2eee9" d="M16 19h4v5h-4zm12 0h4v5h-4z" /><path d="M18 30q6 5 12-1" fill="none" stroke="#f2eee9" strokeWidth="2" strokeLinecap="round" /></svg>;
}
function Icon({ name }: { name: 'stop' | 'back' | 'panel' | 'more' | 'plus' | 'send' | 'close' }) {
  const paths = { stop: <rect x="7" y="7" width="10" height="10" rx="1" />, back: <path d="m14 6-6 6 6 6" />,
    panel: <><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M15 4v16" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    plus: <path d="M12 5v14M5 12h14" />, send: <path d="M12 19V5m-6 6 6-6 6 6" />, close: <path d="m6 6 12 12M18 6 6 18" /> };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
export const Receipt = memo(function Receipt({ stage }: { stage: string }) {
  const label = stage === 'received' ? 'Sent · agent received' : stage === 'sent' ? 'Sent · agent receipt not known' : 'Delivery not known';
  return <span className="receipt ticks" tabIndex={0} aria-label={label} title={label}>
    {stage === 'unknown' ? '?' : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={stage === 'received' ? 'm2 12 4 4L16 6m-5 10L21 6' : 'm4 12 4 4L18 6'} /></svg>}
  </span>;
});
type MessageProps = { entry: Entry; attachments: Entry[]; stages: string[]; stage: string; endpoint: string; title: string; ownerSender: string; onPicture: (url: string) => void };
export const Message = memo(function Message({ entry, attachments, stages, stage, endpoint, title, ownerSender, onPicture }: MessageProps) {
  const owner = entry.kind === 'owner-message' || entry.sender === ownerSender;
  return <article className={`message ${owner ? 'owner' : 'bot'}`} data-entry={entry.id}>
    {!owner && <div className="sender"><Creature /><bdi>{entry.sender || title}</bdi></div>}
    <p dir="auto">{entry.payload.text}</p>
    {entry.payload.details && <details><summary>Details</summary><p dir="auto">{entry.payload.details}</p></details>}
    {attachments.map((attachment, index) => {
      const url = `${endpoint}/attachments/${attachment.id}`;
      return <React.Fragment key={attachment.id}>{attachment.payload.mime?.startsWith('image/') ? <>
        <button className="preview" aria-label={`Open ${attachment.payload.name || 'picture'}`} onClick={() => onPicture(url)}><img src={url} alt={attachment.payload.name || 'Attached picture'} onLoad={() => window.dispatchEvent(new Event('trial-picture-loaded'))} /></button>
        <div className="caption"><bdi>{attachment.payload.name || 'Picture'}</bdi><Receipt stage={stages[index]} /></div>
      </> : <div className="caption"><a className="file-chip" href={url} download>{attachment.payload.name || 'Attached file'}</a><Receipt stage={stages[index]} /></div>}</React.Fragment>;
    })}
    <div className="meta"><time dateTime={entry.created}>{time(entry.created)}</time>{owner && <Receipt stage={stage} />}</div>
  </article>;
}, (a, b) => a.entry === b.entry && a.stage === b.stage && a.endpoint === b.endpoint && a.title === b.title && a.ownerSender === b.ownerSender &&
  a.attachments.length === b.attachments.length && a.attachments.every((entry, index) => entry === b.attachments[index]) && a.stages.join() === b.stages.join());

export function WorkingRow({ view, entries, online, stopping, partial }: { view: View | null; entries: Entry[]; online: boolean; stopping: boolean; partial: boolean }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const active = view?.projection?.activity.active ?? entries.filter(e => ['owner-message', 'request', 'agent-hand-off'].includes(e.kind) && ['waiting', 'delivered', 'received', 'working'].includes(e.state));
  const activeIds = new Set(active.map(e => e.id));
  const last = view?.projection?.activity.latestReport ?? entries.filter(e => e.relates_to && activeIds.has(e.relates_to) && (e.kind === 'progress' || (e.kind === 'delivery-event' && e.payload.state === 'received'))).at(-1);
  const seen = last?.created || active.at(-1)?.created;
  const age = seen ? Math.max(0, Math.floor((now - Date.parse(seen)) / 1000)) : null;
  const fresh = online && !!active.length && age !== null && age < 30 && !!last && !view?.stopped && !stopping;
  const step = last?.payload.step && last.payload.total ? `Step ${last.payload.step} of ${last.payload.total} · ` : '';
  const label = stopping ? 'Stopping the turn and its helper…' : view?.stopped ? 'Stopped · Your conversation is saved' :
    !online || (active.length && !fresh) || (!active.length && partial) ? `Not sure${age !== null ? ` · last report ${age}s ago` : ' · waiting for a report'}` :
    active.length ? step + (last?.payload.text || 'Working…') : 'Your conversation is saved';
  const details = entries.filter(e => detailKinds.has(e.kind));
  return <details className="working"><summary><span className={`pulse${fresh ? '' : ' quiet'}`} data-running={fresh} /><span className="work-copy" dir="auto">{label}</span><span className="details-label">Details</span></summary>
    <div className="work-detail"><p>Record updated: {view ? time(view.asOf) : 'not yet known'}</p>
      {details.map(e => <p key={e.id} dir="auto">{e.kind === 'agent-hand-off' ? 'Handed to ' + (e.recipient || 'helper') : e.payload.text || e.reason}</p>)}
    </div></details>;
}

export function Composer({ conversation, disabled, onSend }: { conversation: string; disabled: boolean; onSend: (draft: Draft, id: string) => Promise<void> }) {
  const [draft, setDraft] = useState<Draft>(emptyDraft), [ready, setReady] = useState(false), [error, setError] = useState(''), [saving, setSaving] = useState(false), [sending, setSending] = useState(false);
  const current = useRef(draft), saved = useRef(Promise.resolve());
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { let alive = true; loadDraft(conversation).then(value => { if (alive) { current.current = value; setDraft(value); setReady(true); } }).catch(() => setError('Draft storage is unavailable. Please keep this page open.')); return () => { alive = false; }; }, [conversation]);
  function change(value: Draft) {
    current.current = value; setDraft(value); setSaving(true);
    saved.current = saved.current.catch(() => {}).then(() => saveDraft(conversation, value));
    saved.current.then(() => setSaving(false)).catch(() => { setSaving(false); setError('Could not save your draft. Please keep this page open.'); });
  }
  async function attach(files: FileList | null) {
    for (const file of Array.from(files || [])) {
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 8 * 1024 * 1024) { setError('Choose a PNG, JPEG, WebP or GIF up to 8 MB.'); continue; }
      const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file); });
      change({ ...current.current, pictures: [...current.current.pictures, { name: file.name, type: file.type, data }] });
    }
    if (input.current) input.current.value = '';
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (sending || !ready || draft.pending || (!draft.text.trim() && !draft.pictures.length)) return;
    setSending(true); setError(''); const id = crypto.randomUUID(); const original = current.current;
    try {
      await saved.current; change({ ...original, pending: id }); await saved.current;
      await onSend(original, id); change(emptyDraft()); await saved.current;
    } catch { setError('Delivery is not confirmed. Your draft is kept. Check the conversation before sending again.'); }
    finally { setSending(false); }
  }
  return <><form className="composer" onSubmit={submit}>
    <div className="draft-pictures">{draft.pictures.map((picture, index) => <div className="draft-picture" key={index}><img src={picture.data} alt={picture.name} /><button type="button" disabled={sending || !!draft.pending} onClick={() => change({ ...draft, pictures: draft.pictures.filter((_, i) => i !== index) })}>Remove <bdi>{picture.name}</bdi></button></div>)}</div>
    <textarea aria-label="Message" dir="auto" value={draft.text} placeholder="Message health-coach..." disabled={!ready || sending || !!draft.pending} onChange={e => change({ ...draft, text: e.target.value })} />
    <div className="composer-tools"><button className="icon attach" aria-label="Attach picture" type="button" disabled={!ready || sending || !!draft.pending} onClick={() => input.current?.click()}><Icon name="plus" /></button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={e => { void attach(e.target.files); }} />
      <span className="draft-note" role="status">{saving ? 'Saving draft…' : !ready ? 'Loading draft…' : draft.pending ? 'Delivery not confirmed · draft kept' : 'Draft saved on this device'}</span>
      <button className="icon mic" type="button" disabled aria-label="Voice is not available in this trial"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M6 10v2a6 6 0 0 0 12 0v-2M12 18v3m-3 0h6" /></svg></button>
      <button className="icon send" aria-label="Send message" disabled={disabled || !ready || sending || !!draft.pending || (!draft.text.trim() && !draft.pictures.length)}><Icon name="send" /></button></div>
    {draft.pending && !sending && <button type="button" onClick={() => { change({ ...draft, pending: undefined }); setError('Check the conversation before sending again.'); }}>Keep editing this draft</button>}
    {error && <p className="error-note" role="alert">{error}</p>}
  </form></>;
}

type Anchor = { bottom: boolean; id?: string; offset?: number; top: number; height: number };
export function ChatScreen({ endpoint }: { endpoint: string }) {
  const [trialEnabled, setTrialEnabled] = useState<boolean | null>(null);
  const [view, setView] = useState<View | null>(null), [entries, setEntries] = useState<Entry[]>([]), [online, setOnline] = useState(false), [error, setError] = useState('');
  const [title, setTitle] = useState('health-coach'), [menu, setMenu] = useState(false), [nav, setNav] = useState(false), [panel, setPanel] = useState(false), [picture, setPicture] = useState('');
  const [ownerSender, setOwnerSender] = useState('');
  const [stopping, setStopping] = useState(false), [older, setOlder] = useState<number | null>(null), [paging, setPaging] = useState(false), [newBelow, setNewBelow] = useState(false);
  const feed = useRef<HTMLElement>(null), anchor = useRef<Anchor | null>(null), loaded = useRef(false), pagingRef = useRef(false), bottom = useRef(true), currentEntries = useRef(entries);
  const dialog = useRef<HTMLDialogElement>(null);
  const capture = useCallback(() => {
    const node = feed.current; if (!node) return;
    const item = Array.from(node.querySelectorAll<HTMLElement>('[data-entry]')).find(e => e.getBoundingClientRect().bottom > node.getBoundingClientRect().top);
    anchor.current = { bottom: bottom.current, id: item?.dataset.entry, offset: item ? item.getBoundingClientRect().top - node.getBoundingClientRect().top : 0, top: node.scrollTop, height: node.scrollHeight };
  }, []);
  useLayoutEffect(() => {
    const node = feed.current, saved = anchor.current; if (!node || !saved) return;
    if (saved.bottom) node.scrollTop = node.scrollHeight;
    else {
      const item = saved.id ? node.querySelector<HTMLElement>(`[data-entry="${saved.id}"]`) : null;
      node.scrollTop = item ? node.scrollTop + item.getBoundingClientRect().top - node.getBoundingClientRect().top - (saved.offset || 0) : saved.top + node.scrollHeight - saved.height;
    }
    anchor.current = null;
  }, [entries]);
  useEffect(() => {
    let alive = true; let timer: ReturnType<typeof setTimeout>;
    setOnline(false);
    async function poll() {
      try {
        if (trialEnabled === false) { if (alive) { setOnline(false); setError(''); } return; }
        const data = await request<{ view: View; title: string; ownerSender: string }>(`${endpoint}/view?limit=60`);
        if (!alive) return;
        capture(); const previous = currentEntries.current;
        if (loaded.current && !bottom.current && data.view.entries.some(e => readingKinds.has(e.kind) && e.ordinal > (previous.at(-1)?.ordinal || 0))) setNewBelow(true);
        const merged = mergeEntries(previous, data.view.entries); currentEntries.current = merged; setEntries(merged); setView(data.view); setTitle(data.title); setOwnerSender(data.ownerSender); setOnline(true); setError('');
        if (!loaded.current) { loaded.current = true; setOlder(data.view.nextBefore); try { const saved = localStorage.getItem(`trial-panel:${data.view.conversation}`); setPanel(saved === null ? window.innerWidth > 1000 : saved === 'shown'); } catch {} }
      } catch { if (alive) { setOnline(false); setError('Connection not known. Your conversation and draft are kept.'); } }
      finally { if (alive) timer = setTimeout(poll, 1000); }
    }
    void poll(); return () => { alive = false; clearTimeout(timer); };
  }, [endpoint, capture, trialEnabled]);
  useEffect(() => { const onImage = () => { if (bottom.current && feed.current) feed.current.scrollTop = feed.current.scrollHeight; }; window.addEventListener('trial-picture-loaded', onImage); return () => window.removeEventListener('trial-picture-loaded', onImage); }, []);
  useEffect(() => { if (picture) dialog.current?.showModal(); }, [picture]);
  async function loadOlder() {
    if (!older || pagingRef.current) return; pagingRef.current = true; setPaging(true);
    try {
      const data = await request<{ view: View }>(`${endpoint}/view?limit=60&before=${older}`);
      capture(); const merged = mergeEntries(currentEntries.current, data.view.entries); currentEntries.current = merged; setEntries(merged); setOlder(data.view.entries.length ? data.view.nextBefore : null);
    } catch { setError('Older messages could not load. Try again.'); }
    finally { pagingRef.current = false; setPaging(false); }
  }
  function togglePanel() { const next = !panel; setPanel(next); setMenu(false); try { if (view) localStorage.setItem(`trial-panel:${view.conversation}`, next ? 'shown' : 'hidden'); } catch {} }
  const reading = useMemo(() => entries.filter(e => readingKinds.has(e.kind)), [entries]);
  const showPicture = useCallback((url: string) => setPicture(url), []);
  const items = (view?.projection?.openItems || view?.entries || []).filter(e => (e.kind === 'question' || (e.kind === 'request' && e.payload.ownerVisible === true)) && !['closed', 'dismissed', 'finished-proven'].includes(e.state));
  const imported = view?.projection?.imported;
  const oldItems = [...(imported?.openRequests || []), ...(imported?.questions || []), ...(imported?.terminalQuestions || [])];
  // Without a core-wide activity summary, a partial page must stay honestly unknown.
  const partialState = !view?.projection && !!view?.entries.length && (view.entries[0].ordinal > 1);
  const active = !online || !view || (!view.stopped && (partialState || (view.projection ? view.projection.counts.active > 0 : view.entries.some(e => ['owner-message', 'request', 'agent-hand-off'].includes(e.kind) && ['waiting', 'delivered', 'received', 'working'].includes(e.state)))));
  return <div className={`shell${nav ? ' nav-open' : ''}`} onKeyDown={e => { if (e.key === 'Escape') { setMenu(false); setNav(false); } }}>
    <nav className="sidebar" aria-label="Chats"><button className="nav-close icon" aria-label="Close chats" onClick={() => setNav(false)}><Icon name="close" /></button>
      <div className="brand"><span className="brand-mark">↗</span> TermFleet</div><div><div className="side-label">CHATS <span>1</span></div>
        <button className="chat-link current" aria-current="page" onClick={() => setNav(false)}><Creature /><span className="copy"><strong>{title}</strong><small dir="auto">{reading.filter(e => e.kind === 'bot-answer').at(-1)?.payload.text || 'Your private trial chat'}</small></span></button></div>
      <div className="side-foot"><span className="identity">N</span><span>Noam</span><small>Personal</small></div></nav>
    <section className="workspace"><header className="header"><button className="icon back" aria-label="Open chats" onClick={() => setNav(true)}><Icon name="back" /></button>
      <div className="title"><Creature /><h1>{title}</h1></div>
      {(trialEnabled !== false && (active || stopping)) && <button className="stop" disabled={stopping} onClick={async () => { setStopping(true); try { await request(`${endpoint}/stop`, {}); setView(previous => previous ? { ...previous, stopped: true } : previous); } catch { setError('Stop not confirmed. Keep Stop available and try again.'); } finally { setStopping(false); } }}><Icon name="stop" /><span>{stopping ? 'Stopping…' : 'Stop'}</span></button>}
      <button className="icon panel-button" aria-label="Toggle requests" aria-expanded={panel} onClick={togglePanel}><Icon name="panel" /></button><button className="icon more" aria-label="Chat menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more" /></button>
      {menu && <div className="menu"><button onClick={togglePanel}>Show / hide requests</button><p>One tick: sent<br />Two ticks: agent received<br /><small>Read is never guessed.</small></p><hr /><p>Provider: not known<br />Weekly usage: not known</p><p><small>Trial record: <bdi>{view?.conversation || 'not yet connected'}</bdi><br />{online ? 'Connected' : 'Connection not known'}</small></p></div>}</header>
      <TrialControl endpoint={endpoint} onEnabled={setTrialEnabled} />
      <div className="body"><section className="conversation" aria-label="Conversation">
        <main className="feed" ref={feed} tabIndex={0} aria-label="Messages" onScroll={() => { const node = feed.current!; bottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48; if (bottom.current) setNewBelow(false); if (node.scrollTop < 40 && loaded.current) void loadOlder(); }}>
          {older !== null && <button className="load-older" disabled={paging} onClick={() => { void loadOlder(); }}>{paging ? 'Loading earlier messages…' : 'Earlier messages'}</button>}
          {!reading.length && <p className="empty-feed">{trialEnabled === false ? 'Start the trial above when you are ready.' : view ? 'Your conversation starts here.' : 'Loading your conversation…'}</p>}
          {!!reading.length && <div className="date">{new Date(reading[0].created).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</div>}
          {reading.map(entry => { const attachments = entries.filter(e => e.kind === 'attachment' && e.relates_to === entry.id); return <Message key={entry.id} entry={entry} attachments={attachments} stages={attachments.map(e => receipt(e, entries))} stage={receipt(entry, entries)} endpoint={endpoint} title={title} ownerSender={ownerSender} onPicture={showPicture} />; })}
          {entries.filter(e => e.kind === 'agent-hand-off').map(entry => <details className="handoff" data-entry={entry.id} key={entry.id}><summary>Handed to <bdi>{String(entry.recipient || 'helper')}</bdi> · Details</summary><p dir="auto">{entry.payload.text}</p></details>)}
        </main>
        {newBelow && <button className="new-below" onClick={() => { bottom.current = true; feed.current!.scrollTop = feed.current!.scrollHeight; setNewBelow(false); }}>New below ↓</button>}
        {trialEnabled !== false && <WorkingRow view={view} entries={view?.entries || []} online={online} stopping={stopping} partial={partialState} />}
        {error && <p className="error-note" role="alert">{error}</p>}
        {view && <Composer key={view.conversation} conversation={view.conversation} disabled={trialEnabled !== true || !online || view.stopped} onSend={async (draft, id) => { await request(`${endpoint}/message`, { id, text: draft.text, pictures: draft.pictures }); }} />}
      </section><aside className="requests" hidden={!panel} aria-label="Requests"><div className="requests-heading"><h2>Requests <small>{items.length + oldItems.length}</small></h2><button className="icon" aria-label="Hide requests" onClick={togglePanel}><Icon name="close" /></button></div>
        {items.map(entry => <article className="request" key={entry.id}><small>{entry.state === 'held-after-stop' ? 'Held after Stop' : entry.state === 'working' ? 'In progress' : 'Waiting'}</small><p dir="auto">{entry.payload.text || entry.reason}</p>{typeof entry.payload.next === 'string' && <div className="next" dir="auto">{entry.payload.next}</div>}</article>)}
        {oldItems.map((entry, index) => <article className="request" key={`imported-${entry.id}-${index}`}><small>Imported · original status retained</small><p dir="auto">{entry.text || ('words' in entry ? entry.words : '') || 'Historical open item'}</p></article>)}
        {!items.length && !oldItems.length && <p className="request-empty">No open requests.</p>}</aside></div>
    </section><dialog className="picture" ref={dialog} onClose={() => setPicture('')}><div className="dialog-head"><span>Picture preview</span><button className="icon" aria-label="Close preview" onClick={() => dialog.current?.close()}><Icon name="close" /></button></div>{picture && <img src={picture} alt="Expanded attached picture" />}</dialog>
  </div>;
}
