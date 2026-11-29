// The built-in PDF fonts (WinAnsi) can draw Latin text and common punctuation only.
const SAFE = /^[\u0020-\u007E\u00A0-\u00FF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018\u2019\u201A\u201C\u201D\u201E\u2020\u2021\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]$/;
const SWAP = { '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2212': '-', '\u00AD': '', '\u200B': '', '\uFEFF': '', '\u2007': ' ', '\u202F': ' ', '\u2009': ' ', '\u2002': ' ', '\u2003': ' ', '\t': '    ' };

export function safeText(text) {
  let out = '', replaced = 0;
  for (const ch of Array.from(text)) {
    if (ch === '\n' || SAFE.test(ch)) out += ch;
    else if (ch in SWAP) out += SWAP[ch];
    else { out += '?'; replaced++; }
  }
  return { text: out, replaced };
}
/** Returns a copy of a Tiptap JSON document with every text node made drawable, plus how many characters were replaced. */
export function sanitizeDoc(json) {
  let replaced = 0;
  const walk = (n) => {
    if (n.type === 'text') { const r = safeText(n.text || ''); replaced += r.replaced; return { ...n, text: r.text }; }
    const out = { ...n };
    if (n.attrs?.caption) { const r = safeText(n.attrs.caption); replaced += r.replaced; out.attrs = { ...n.attrs, caption: r.text }; }
    if (n.content) out.content = n.content.map(walk).filter((c) => c.type !== 'text' || c.text);
    return out;
  };
  return { doc: walk(json), replaced };
}
