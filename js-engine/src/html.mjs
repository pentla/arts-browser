import { Document } from './dom.mjs';

const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
export function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, entity) => {
    if (entity[0] !== '#') return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' })[entity.toLowerCase()];
    const hex = entity[1].toLowerCase() === 'x';
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
  });
}

// Deliberately limited tree builder: explicit nesting, void tags, comments and raw text.
// HTML5 error recovery (tables, implicit paragraphs, etc.) is a future milestone.
export function parseHTML(source) {
  const document = new Document();
  const stack = [document];
  let position = 0;
  const appendText = text => { if (text) stack.at(-1).appendChild(document.createTextNode(decodeEntities(text))); };
  while (position < source.length) {
    const rest = source.slice(position);
    if (rest.startsWith('<!--')) {
      const end = source.indexOf('-->', position + 4);
      stack.at(-1).appendChild(document.createComment(source.slice(position + 4, end < 0 ? source.length : end)));
      position = end < 0 ? source.length : end + 3;
      continue;
    }
    const declaration = /^<!doctype\b[^>]*>/i.exec(rest);
    if (declaration) { position += declaration[0].length; continue; }
    const close = /^<\/([a-z][\w:-]*)\s*>/i.exec(rest);
    if (close) {
      const index = stack.findLastIndex(node => node.localName === close[1].toLowerCase());
      if (index > 0) stack.length = index;
      position += close[0].length;
      continue;
    }
    const open = /^<([a-z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/i.exec(rest);
    if (open) {
      const tag = open[1].toLowerCase();
      const element = document.createElement(tag);
      const attrs = open[2].replace(/\/\s*$/, '');
      const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      for (const match of attrs.matchAll(pattern)) {
        if (!element.hasAttribute(match[1])) element.setAttribute(match[1], decodeEntities(match[2] ?? match[3] ?? match[4] ?? ''));
      }
      stack.at(-1).appendChild(element);
      position += open[0].length;
      if (tag === 'script' || tag === 'style') {
        const end = new RegExp(`</${tag}\\s*>`, 'ig');
        end.lastIndex = position;
        const match = end.exec(source);
        element.appendChild(document.createTextNode(source.slice(position, match ? match.index : source.length)));
        position = match ? end.lastIndex : source.length;
      } else if (!VOID.has(tag)) stack.push(element);
      continue;
    }
    const next = source.indexOf('<', position + 1);
    const end = next < 0 ? source.length : next;
    appendText(source.slice(position, end));
    position = end;
  }
  return document;
}
