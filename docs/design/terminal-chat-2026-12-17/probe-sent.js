// Every element whose own text is a send receipt, with its place in the page (Q.51: "sent" said twice).
() => [...document.querySelectorAll('body *')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && /נשלח|Sent|Delivered|שולח/.test(n.textContent))).map((el) => {
  const path = []; for (let e = el; e && e !== document.body; e = e.parentElement) path.unshift(`${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.className ? '.' + String(e.className).trim().replace(/\s+/g, '.') : ''}`);
  const r = el.getBoundingClientRect(); return `${path.join(' > ')} [${r.x | 0},${r.y | 0}] "${el.textContent.trim().slice(0, 30)}" display=${getComputedStyle(el).display}`;
})
