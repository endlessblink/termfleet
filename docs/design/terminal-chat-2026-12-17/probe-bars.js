// Lists everything on the page that can draw a thin bar: visible borders, scrollable overflow, thin boxes, and painted
// ::before/::after marks. Used to find the gray bars Noam saw on the phone (Q.51).
() => {
  const out = [];
  for (const el of document.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    const b = ['Left', 'Right', 'Top', 'Bottom'].filter((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none').map((s) => `${s}:${cs[`border${s}Width`]} ${cs[`border${s}Color`]}`);
    const sb = (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(cs.overflowY)) || (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(cs.overflowX));
    const thin = (r.width <= 8 && r.height > 30) || (r.height <= 8 && r.width > 30);
    if (b.length || sb || thin) out.push(`${el.tagName}.${String(el.className).slice(0, 50)}#${el.id} [${r.x | 0},${r.y | 0},${r.width | 0}x${r.height | 0}] ${b.join(' ')} ${sb ? 'SCROLL ' + cs.overflowX + '/' + cs.overflowY + ' sw=' + el.scrollWidth + ' cw=' + el.clientWidth : ''} ${thin ? 'THIN bg=' + cs.backgroundColor : ''}`);
    for (const p of ['::before', '::after']) {
      const ps = getComputedStyle(el, p);
      if (ps.content && ps.content !== 'none' && ps.content !== 'normal' && ps.display !== 'none') out.push(`  ${p} of ${el.tagName}.${String(el.className).slice(0, 40)} content=${ps.content.slice(0, 16)} ${ps.width}x${ps.height} bg=${ps.backgroundColor} pos=${ps.position} ${ps.left}/${ps.top}`);
    }
  }
  return out;
}
