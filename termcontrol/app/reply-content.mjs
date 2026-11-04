// One literal boundary shared by delivery controls and browser rendering.
// Keep original bytes, including unfinished fences, for copying and recovery.
export function replyParts(text) {
  const parts = [];
  let current = { text: '', code: false }, fence = null;
  for (const line of String(text || '').match(/[^\n]*\n|[^\n]+$/g) || []) {
    const mark = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)(?:\r?\n)?$/.exec(line);
    if (fence) {
      current.text += line;
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) {
        current.closed = true;
        parts.push(current);
        current = { text: '', code: false };
        fence = null;
      } else current.content += line;
    } else if (mark && !(mark[1][0] === '`' && mark[2].includes('`'))) {
      if (current.text) parts.push(current);
      fence = mark[1];
      current = { text: line, code: true, closed: false, content: '' };
    } else current.text += line;
  }
  if (current.text) parts.push(current);
  return parts;
}

export function replyProse(text) {
  return replyParts(text).map(part => part.code ? '\n' : part.text).join('');
}

export function mapReplyProse(text, transform) {
  const parts = replyParts(text);
  return parts.map((part, index) => {
    if (part.code) return part.text;
    const prose = transform(part.text);
    // A display rewrite must not join a fence opener onto the previous sentence.
    const boundary = /\r?\n$/.exec(part.text)?.[0];
    return parts[index + 1]?.code && prose && !prose.endsWith('\n') && boundary ? prose + boundary : prose;
  }).join('');
}

export function matchReplyProse(text, pattern) {
  let offset = 0;
  for (const part of replyParts(text)) {
    const match = part.code ? null : new RegExp(pattern.source, pattern.flags).exec(part.text);
    if (match) { match.index += offset; return match; }
    offset += part.text.length;
  }
  return null;
}
