// Keep failed plain messages within this tab and this bot. Never replay on load.
// One key per send avoids replacing newer drafts or concurrent pending messages.
export function pendingText(id, storage = () => sessionStorage) {
  const prefix = "tc-bot-pending:" + encodeURIComponent(id) + ":";
  const pending = [];
  try {
    const store = storage();
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (!key?.startsWith(prefix)) continue;
      const sendId = key.slice(prefix.length);
      const text = store.getItem(key);
      if (text && /^[a-zA-Z0-9-]{1,100}$/.test(sendId))
        pending.push({
          text,
          sendId,
          state: "failed",
          uncertain: true,
          images: [],
          files: [],
        });
    }
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
  function remember(entry) {
    if (
      !entry.sendId ||
      !entry.text ||
      entry.images?.length ||
      entry.files?.length ||
      entry.replyTo ||
      entry.answerTo ||
      entry.listTo ||
      entry.goAheadTo
    )
      return;
    try {
      storage().setItem(prefix + entry.sendId, entry.text);
    } catch {
      /* Keep the in-memory controls. */
    }
  }
  function remove(entry) {
    const i = pending.indexOf(entry);
    if (i < 0) return;
    pending.splice(i, 1);
    if (entry.sendId)
      try {
        storage().removeItem(prefix + entry.sendId);
      } catch {}
  }
  function reconcile(messages, forgetList) {
    const confirmed = new Set(
      messages.filter((m) => m.role === "operator").map((m) => m.sendId),
    );
    for (const entry of pending.slice()) {
      if (!entry.sendId || entry.delivering || !confirmed.has(entry.sendId))
        continue;
      remove(entry);
      if (entry.listTo) forgetList(entry.listTo);
    }
  }
  return { pending, remember, remove, reconcile };
}

export function stopAction({ id, bar, send, stopBtn, grow, ui, current }) {
  let inFlight = false,
    warning;
  return async function stop() {
    if (inFlight) return;
    inFlight = true;
    warning?.remove();
    if (stopBtn) stopBtn.disabled = true;
    if (bar.dataset.stopMode === "true") send.disabled = true;
    try {
      const response = await fetch("/api/bot/stop", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok || (await response.json())?.ok !== true)
        throw Error("Stop not confirmed");
    } catch {
      if (!current()) return;
      warning = document.createElement("div");
      warning.className = "sendstate err";
      warning.setAttribute("role", "alert");
      warning.textContent = ui(
        "Stop was not confirmed. Check the status and try again.",
        "לא ניתן לאשר שהעבודה נעצרה. בדקו את המצב ונסו שוב.",
      );
      bar.append(warning);
      const message = warning;
      setTimeout(() => message.remove(), 10000);
    } finally {
      inFlight = false;
      if (stopBtn) stopBtn.disabled = false;
      if (current()) grow();
    }
  };
}
