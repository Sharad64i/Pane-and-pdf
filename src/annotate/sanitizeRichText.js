import { plainTextToHtml } from './model';

const ALLOWED = new Set(['P','H1','H2','H3','H4','H5','H6','STRONG','B','EM','I','UL','OL','LI','BR','DIV']);
const BLOCK = new Set(['P','H1','H2','H3','H4','H5','H6','UL','OL','LI','DIV']);

function cleanNode(node, doc) {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.nodeValue || '');
  if (node.nodeType !== Node.ELEMENT_NODE) return doc.createDocumentFragment();
  const tag = node.tagName.toUpperCase();
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return doc.createDocumentFragment();

  // Map tags
  let outTag = tag;
  if (tag === 'B') outTag = 'STRONG';
  if (tag === 'I') outTag = 'EM';
  if (tag === 'DIV') outTag = 'P';
  if (['H4','H5','H6'].includes(tag)) outTag = 'H3';

  const children = [];
  node.childNodes.forEach((ch) => {
    const cleaned = cleanNode(ch, doc);
    if (cleaned) children.push(cleaned);
  });

  if (!ALLOWED.has(tag)) {
    // unwrap: return fragment with children
    const frag = doc.createDocumentFragment();
    children.forEach((c) => frag.appendChild(c));
    return frag;
  }

  if (outTag === 'BR') return doc.createElement('br');
  const el = doc.createElement(outTag.toLowerCase());
  children.forEach((c) => el.appendChild(c));

  // Avoid empty block except br
  if (BLOCK.has(outTag) && !el.textContent.trim() && !el.querySelector('br')) {
    el.appendChild(doc.createElement('br'));
  }
  // No attributes kept (sanitized)
  return el;
}

function hasBlockContent(doc) {
  return Array.from(doc.body.childNodes).some((n) => n.nodeType === Node.ELEMENT_NODE || (n.nodeType === Node.TEXT_NODE && n.nodeValue.trim()));
}

export function sanitizeRichHtml(html) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(html || ''), 'text/html');
    // remove dangerous stuff
    doc.querySelectorAll('script,style,noscript,meta,link,iframe,object').forEach((n) => n.remove());
    const out = doc.createElement('div');
    const bodyChildren = Array.from(doc.body.childNodes);
    bodyChildren.forEach((ch) => {
      const cleaned = cleanNode(ch, doc);
      if (cleaned) out.appendChild(cleaned);
    });

    // Ensure we have block structure
    // Wrap stray inline/text nodes into <p>
    const normalized = doc.createElement('div');
    let inlineBuf = [];
    const flushInline = () => {
      if (!inlineBuf.length) return;
      const p = doc.createElement('p');
      inlineBuf.forEach((n) => p.appendChild(n));
      if (p.textContent.trim() || p.querySelector('br')) normalized.appendChild(p);
      inlineBuf = [];
    };
    Array.from(out.childNodes).forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) {
        if (n.nodeValue.trim()) inlineBuf.push(n);
        return;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      const tag = n.tagName.toUpperCase();
      if (['UL','OL','P','H1','H2','H3'].includes(tag)) { flushInline(); normalized.appendChild(n); }
      else if (tag === 'LI') { flushInline(); const ul = doc.createElement('ul'); ul.appendChild(n); normalized.appendChild(ul); }
      else if (tag === 'BR') { inlineBuf.push(n); }
      else { // inline like strong/em or unknown block
        if (BLOCK.has(tag)) { flushInline(); normalized.appendChild(n); }
        else inlineBuf.push(n);
      }
    });
    flushInline();

    let result = normalized.innerHTML.trim();
    if (!result) return '';
    // collapse empty paragraphs
    result = result.replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '<p><br></p>');
    return result;
  } catch {
    return '';
  }
}

export function htmlFromClipboard(clipboardData) {
  const html = clipboardData?.getData?.('text/html');
  if (html) {
    const clean = sanitizeRichHtml(html);
    if (clean) return clean;
  }
  const plain = clipboardData?.getData?.('text/plain');
  if (plain) return plainTextToHtml(plain);
  return '';
}

export function htmlToPlainText(html) {
  try {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    return (doc.body.textContent || '').replace(/\u00a0/g, ' ').trim();
  } catch { return String(html || '').replace(/<[^>]+>/g, ' ').trim(); }
}
