// Aho–Corasick: build once per vault snapshot; scan each string once, independent of entry count.
// Only the longest match ending at each position is needed; merge overlaps before replacement.
export const credentialFormats = {
  github: /(?<![\w-])(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{70,120})(?![\w-])/g,
  openai: /(?<![\w-])sk-(?:proj-|svcacct-|ant-api\d\d-)?[A-Za-z0-9_-]{32,220}(?![\w-])/g,
  aws: /(?<![\w-])(?:AKIA|ASIA)[A-Z0-9]{16}(?![\w-])/g,
};

function variants(value) {
  const bytes = Buffer.from(value);
  const base64 = bytes.toString('base64');
  const url = encodeURIComponent(value);
  const full = [...bytes].map(byte => `%${byte.toString(16).padStart(2, '0').toUpperCase()}`).join('');
  const lower = text => text.replace(/%[0-9A-F]{2}/g, part => part.toLowerCase());
  const form = new URLSearchParams({ v: value }).toString().slice(2);
  return new Set([value, base64, base64.replace(/=+$/, ''), bytes.toString('base64url'),
    base64.replace(/\+/g, '-').replace(/\//g, '_'), url, lower(url), full, lower(full), form,
    lower(form), JSON.stringify(value).slice(1, -1)]);
}

export function compileCredentialRedactor(entries, formatNames = []) {
  const nodes = [{ next: new Map(), fail: 0 }];
  const add = () => nodes.push({ next: null, fail: 0 }) - 1;
  for (const { name, value } of entries) {
    for (const variant of variants(value)) {
      let id = 0;
      for (let i = 0; i < variant.length; i++) {
        const char = variant.charCodeAt(i);
        const edges = nodes[id].next ??= new Map();
        if (!edges.has(char)) edges.set(char, add());
        id = edges.get(char);
      }
      nodes[id].match ??= { size: variant.length, label: `[凭证:${name}]` };
    }
  }
  const queue = [...nodes[0].next.values()];
  for (let i = 0; i < queue.length; i++) {
    const node = nodes[queue[i]];
    for (const [char, id] of node.next ?? []) {
      let fail = node.fail;
      while (fail && !nodes[fail].next?.has(char)) fail = nodes[fail].fail;
      const next = nodes[id];
      next.fail = nodes[fail].next?.get(char) ?? 0;
      next.match ??= nodes[next.fail].match;
      queue.push(id);
    }
  }
  const patterns = [...new Set(formatNames)].filter(name => Object.hasOwn(credentialFormats, name));
  const redact = (text, { detect = false } = {}) => {
    if (typeof text !== 'string' || !text) return text;
    // Scan the original text for both layers: never rescan or damage replacement labels.
    const ranges = [];
    if (nodes.length > 1) {
      let id = 0;
      for (let i = 0; i < text.length; i++) {
        const char = text.charCodeAt(i);
        while (id && !nodes[id].next?.has(char)) id = nodes[id].fail;
        id = nodes[id].next?.get(char) ?? 0;
        const match = nodes[id].match;
        if (!match) continue;
        let start = i + 1 - match.size;
        let label = match.label;
        while (ranges.length && ranges.at(-1).end > start) {
          const previous = ranges.pop();
          if (previous.start <= start) { start = previous.start; label = previous.label; }
        }
        ranges.push({ start, end: i + 1, label, known: true });
      }
    }
    if (detect) {
      const heuristic = [];
      for (const name of patterns) {
        for (const match of text.matchAll(credentialFormats[name])) {
          heuristic.push({ start: match.index, end: match.index + match[0].length,
            label: `[疑似凭证:${name}；请用保险箱]` });
        }
      }
      if (heuristic.length) {
        ranges.push(...heuristic);
        ranges.sort((a, b) => a.start - b.start || b.end - a.end);
      }
    }
    if (!ranges.length) return text;
    const output = [];
    let offset = 0;
    for (let i = 0; i < ranges.length; i++) {
      let { start, end, label, known } = ranges[i];
      while (ranges[i + 1]?.start < end) {
        const next = ranges[++i];
        end = Math.max(end, next.end);
        if (!known && next.known) { label = next.label; known = true; }
      }
      output.push(text.slice(offset, start), label);
      offset = end;
    }
    return output.join('') + text.slice(offset);
  };
  redact.hasKnown = nodes.length > 1;
  return redact;
}

// JSON-like payloads (including tool output), not headers/authorization, typed bytes or classes.
export function redactFields(value, redact, options, seen = new WeakMap()) {
  if (typeof value === 'string') return redact(value, options);
  if ((!redact.hasKnown && !options?.detect) || !value || typeof value !== 'object') return value;
  const array = Array.isArray(value);
  if (!array && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return value;
  if (seen.has(value)) return seen.get(value);
  const copy = array ? [] : Object.create(Object.getPrototypeOf(value));
  seen.set(value, copy);
  for (const key of Object.keys(value)) {
    const cleaned = array ? key : redact(key, options);
    Object.defineProperty(copy, cleaned, { value: redactFields(value[key], redact, options, seen),
      enumerable: true, writable: true, configurable: true });
  }
  return copy;
}
