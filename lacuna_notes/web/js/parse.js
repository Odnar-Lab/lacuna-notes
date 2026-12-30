/*
 * Gemeinsamer Parser (läuft im Hauptprozess UND im Renderer).
 * Enthält: Namensregeln, Text-Normalisierung für die Suche, Extraktion von
 * Links/Tags/Aufgaben/Überschriften und die Auflösung von [[Wiki-Links]].
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NWParse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------------------------------------------------------- Namen */

  const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

  // Seitenname (ein Segment) dateisystemtauglich machen (Windows + Linux).
  function sanitizeName(name) {
    let n = String(name == null ? '' : name)
      .normalize('NFC')
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '')
      .replace(/[. ]+$/, '');
    if (n.length > 120) n = n.slice(0, 120).trim();
    if (!n) n = 'Unbenannt';
    if (RESERVED.test(n)) n += '_';
    return n;
  }

  // "A:B:C" -> bereinigte Segmente; leere Segmente fallen weg.
  function sanitizeId(id) {
    return String(id == null ? '' : id)
      .split(':')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .map(sanitizeName)
      .join(':');
  }

  function isValidId(id) {
    if (typeof id !== 'string' || !id) return false;
    return id.split(':').every((s) => s && s === sanitizeName(s) && s !== '.' && s !== '..');
  }

  const leafOf = (id) => id.slice(id.lastIndexOf(':') + 1);
  const parentOf = (id) => (id.includes(':') ? id.slice(0, id.lastIndexOf(':')) : '');
  const idToRel = (id) => id.split(':').join('/') + '.md';
  const idToDir = (id) => id.split(':').join('/');
  const relToId = (rel) => rel.replace(/\.md$/i, '').split('/').join(':');
  const key = (id) => String(id).normalize('NFC').toLowerCase();

  /* ------------------------------------------------- Suche: Normalisierung */

  const COMBINING = /[\u0300-\u036f]/g;
  const ASCII_ONLY = /^[\x00-\x7f]*$/;

  // Kleinschreibung + Akzente entfernen, Länge bleibt Zeichen für Zeichen erhalten
  // (damit Trefferpositionen im Originaltext stimmen).
  function fold(str) {
    if (ASCII_ONLY.test(str)) return str.toLowerCase();
    let out = '';
    for (const ch of str) {
      const f = ch.normalize('NFD').replace(COMBINING, '').toLowerCase();
      out += f.length === ch.length ? f : ch;
    }
    return out;
  }

  function findRanges(text, terms) {
    const f = fold(text);
    const ranges = [];
    for (const t of terms) {
      if (!t) continue;
      let i = 0;
      while ((i = f.indexOf(t, i)) !== -1) {
        ranges.push([i, i + t.length]);
        i += t.length;
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push(r.slice());
    }
    return merged;
  }

  /* --------------------------------------------------------- Markdown-Scan */

  // Ersetzt Code (Blöcke + Inline) durch Leerzeichen – Länge bleibt gleich.
  function maskCode(text) {
    const lines = text.split('\n');
    let fence = null;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const m = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
      if (fence) {
        if (m && m[1][0] === fence[0] && m[1].length >= fence.length && /^\s{0,3}[`~]+\s*$/.test(l)) fence = null;
        lines[i] = ' '.repeat(l.length);
        continue;
      }
      if (m) {
        fence = m[1];
        lines[i] = ' '.repeat(l.length);
        continue;
      }
      lines[i] = l.replace(/(`+)[^`\n]*?\1/g, (s) => ' '.repeat(s.length));
    }
    return lines.join('\n');
  }

  const WIKI_SRC = '\\[\\[([^\\[\\]\\n|]+?)(?:\\|([^\\[\\]\\n]*?))?\\]\\]';
  const TASK_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+\[( |x|X)\]\s+(.*)$/;
  const HEAD_RE = /^(#{1,6})\s/;
  const TAG_RE_SRC = '(?<![\\p{L}\\p{N}_#@/&\\\\.])[#@]([\\p{L}][\\p{L}\\p{N}_/-]*)';
  // Wiederholung: [r: täglich | werktäglich | wöchentlich | monatlich | jährlich | 2w | 3d | 1m | 1y]
  const RECUR_RE = /\[(?:r|wiederholt):([^\]]{1,40})\]/i;
  function parseRecur(src) {
    const t = String(src || '').trim().toLowerCase();
    const named = { täglich: [1, 'd'], taeglich: [1, 'd'], werktäglich: [1, 'wd'], werktaeglich: [1, 'wd'], wöchentlich: [1, 'w'], woechentlich: [1, 'w'], monatlich: [1, 'm'], jährlich: [1, 'y'], jaehrlich: [1, 'y'] };
    if (named[t]) return { n: named[t][0], unit: named[t][1] };
    const m = /^(\d{1,3})\s*([dwmy])$/.exec(t);
    return m && Number(m[1]) > 0 ? { n: Number(m[1]), unit: m[2] } : null;
  }
  // Nächstes Datum (ISO) ab `iso` nach Regel `rule`; bei Monaten/Jahren bleibt der Tag erhalten, soweit möglich
  function nextDue(iso, rule) {
    const [y, mo, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (rule.unit === 'd') dt.setUTCDate(dt.getUTCDate() + rule.n);
    else if (rule.unit === 'w') dt.setUTCDate(dt.getUTCDate() + 7 * rule.n);
    else if (rule.unit === 'wd') {
      dt.setUTCDate(dt.getUTCDate() + 1);
      while ([0, 6].includes(dt.getUTCDay())) dt.setUTCDate(dt.getUTCDate() + 1);
    } else {
      const months = rule.unit === 'm' ? rule.n : 12 * rule.n;
      const target = (mo - 1 + months) % 12;
      const ty = y + Math.floor((mo - 1 + months) / 12);
      const last = new Date(Date.UTC(ty, target + 1, 0)).getUTCDate();
      return `${ty}-${String(target + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
    }
    return dt.toISOString().slice(0, 10);
  }
  // Abhaken einer wiederkehrenden Aufgabe: neue Zeile mit verschobenem Datum (Aufgabe bleibt offen) oder null
  function recurAdvance(line, todayIso) {
    const m = TASK_RE.exec(line);
    if (!m || m[2] !== ' ') return null;
    const rm = RECUR_RE.exec(m[3]);
    const rule = rm && parseRecur(rm[1]);
    const dm = rule && /(\[d:\s*|📅\s*)(\d{4}-\d{2}-\d{2})(\]?)/.exec(line);
    if (!dm) return null;
    let next = nextDue(dm[2], rule);
    for (let i = 0; i < 5000 && next <= todayIso; i++) next = nextDue(next, rule); // nächster Termin in der Zukunft
    return { line: line.replace(dm[0], dm[1] + next + dm[3]), due: next };
  }
  const DUE_RE = /(?:\[d:\s*|📅\s*)(\d{4}-\d{2}-\d{2})\]?/;

  // Datum im Text: [t: 2026-10-26] oder [t: 26.10.2026]
  const TDATE_SRC = '\\[t:\\s*(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\.\\d{1,2}\\.\\d{4})\\]';
  function toIso(s) {
    let y, m, d;
    let r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (r) [, y, m, d] = r;
    else if ((r = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s))) [, d, m, y] = r;
    else return null;
    y = +y; m = +m; d = +d;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  const isExternal = (t) => /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^mailto:/i.test(t);

  function splitAnchor(target) {
    const i = target.indexOf('#');
    if (i === -1) return { path: target.trim(), anchor: '' };
    return { path: target.slice(0, i).trim(), anchor: target.slice(i + 1).trim() };
  }

  function parsePage(content) {
    const masked = maskCode(content);
    const mLines = masked.split('\n');
    const oLines = content.split('\n');
    const links = [];
    const tags = [];
    const tasks = [];
    const headings = [];
    const dates = [];
    const dateRe = new RegExp(TDATE_SRC, 'g');
    const seenTags = new Set();
    const wikiRe = new RegExp(WIKI_SRC, 'g');
    const tagRe = new RegExp(TAG_RE_SRC, 'gu');

    for (let i = 0; i < mLines.length; i++) {
      const ml = mLines[i];
      if (!ml.trim()) continue;

      wikiRe.lastIndex = 0;
      let m;
      while ((m = wikiRe.exec(ml))) {
        const target = m[1].trim();
        if (!target || isExternal(target)) continue;
        links.push({ target, alias: m[2] === undefined ? null : m[2].trim(), line: i });
      }

      dateRe.lastIndex = 0;
      while ((m = dateRe.exec(ml))) {
        const iso = toIso(m[1]);
        if (iso && !dates.some((x) => x.line === i && x.iso === iso)) dates.push({ iso, line: i, text: oLines[i].replace(new RegExp(TDATE_SRC, 'g'), '').replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '').replace(/^#{1,6}\s+/, '').replace(/\s{2,}/g, ' ').trim() });
      }

      const hm = HEAD_RE.exec(ml);
      if (hm) headings.push({ level: hm[1].length, text: oLines[i].replace(/^#{1,6}\s+/, '').trimEnd().replace(/(?<!#)#+$/, '').trimEnd(), line: i });

      const tm = TASK_RE.exec(ml);
      if (tm) {
        const text = TASK_RE.exec(oLines[i])[3];
        const dm = DUE_RE.exec(text);
        const rm = RECUR_RE.exec(text);
        tasks.push({ line: i, done: tm[2] !== ' ', text, due: (dm && dm[1]) || toIso((new RegExp(TDATE_SRC).exec(text) || [])[1] || '') || null, recur: rm && parseRecur(rm[1]) ? rm[1].trim() : null });
      }

      const forTags = ml
        .replace(new RegExp(WIKI_SRC, 'g'), (s) => ' '.repeat(s.length))
        .replace(/\]\([^)]*\)/g, (s) => ' '.repeat(s.length))
        .replace(/https?:\/\/\S+/g, (s) => ' '.repeat(s.length));
      tagRe.lastIndex = 0;
      while ((m = tagRe.exec(forTags))) {
        const tag = m[1].replace(/[-/]+$/, '');
        if (!tag) continue;
        const k = fold(tag);
        if (!seenTags.has(k)) {
          seenTags.add(k);
          tags.push(tag);
        }
      }
    }
    return { links, tags, tasks, headings, dates };
  }

  // Schreibt Wiki-Links um. fn({target, alias, raw}) -> neuer Inhalt zwischen [[ ]] oder null.
  function rewriteLinks(content, fn) {
    const masked = maskCode(content);
    const re = new RegExp(WIKI_SRC, 'g');
    let out = '';
    let last = 0;
    let changed = false;
    let m;
    while ((m = re.exec(masked))) {
      const res = fn({ target: m[1].trim(), alias: m[2] === undefined ? null : m[2], raw: m[0] });
      if (res == null) continue;
      out += content.slice(last, m.index) + '[[' + res + ']]';
      last = m.index + m[0].length;
      changed = true;
    }
    return changed ? out + content.slice(last) : content;
  }

  /* ------------------------------------------------------- Link-Auflösung */

  class Resolver {
    constructor(ids) {
      this.byKey = new Map();
      this.leaves = new Map();
      for (const id of ids) {
        const k = key(id);
        if (!this.byKey.has(k)) this.byKey.set(k, id);
        const lk = key(leafOf(id));
        if (!this.leaves.has(lk)) this.leaves.set(lk, []);
        this.leaves.get(lk).push(id);
      }
    }

    find(id) {
      return this.byKey.get(key(id)) || null;
    }

    // -> { id: bestehende Seite | null, suggested: Zielname zum Anlegen, anchor }
    resolve(rawTarget, fromId) {
      const { path: t0, anchor } = splitAnchor(String(rawTarget));
      const from = fromId || '';
      if (!t0) return { id: from ? this.find(from) || from : null, suggested: from, anchor };

      if (t0[0] === ':') {
        const sug = sanitizeId(t0.slice(1));
        return { id: this.find(sug), suggested: sug, anchor };
      }
      if (t0[0] === '+') {
        const sug = sanitizeId((from ? from + ':' : '') + t0.slice(1));
        return { id: this.find(sug), suggested: sug, anchor };
      }

      const t = sanitizeId(t0);
      const parts = from ? from.split(':') : [];
      // 1. Geschwister der aktuellen Seite, dann die der Vorfahren
      for (let n = parts.length - 1; n >= 0; n--) {
        const base = parts.slice(0, n).join(':');
        const hit = this.find(base ? base + ':' + t : t);
        if (hit) return { id: hit, suggested: hit, anchor };
      }
      // 2. Unterseite der aktuellen Seite
      if (from) {
        const hit = this.find(from + ':' + t);
        if (hit) return { id: hit, suggested: hit, anchor };
      }
      // 3. Eindeutiger Treffer irgendwo im Notizbuch (nur Seitenname bzw. Namensende)
      let cands;
      if (!t.includes(':')) cands = this.leaves.get(key(t)) || [];
      else {
        const suffix = ':' + key(t);
        cands = [];
        for (const [k, id] of this.byKey) if (k.endsWith(suffix)) cands.push(id);
      }
      if (cands.length) {
        let best = cands[0];
        let bestScore = -1;
        for (const c of cands) {
          const cp = c.split(':');
          let s = 0;
          while (s < cp.length && s < parts.length && key(cp[s]) === key(parts[s])) s++;
          if (s > bestScore || (s === bestScore && c < best)) {
            best = c;
            bestScore = s;
          }
        }
        return { id: best, suggested: best, anchor };
      }
      const parent = parentOf(from);
      return { id: null, suggested: parent ? parent + ':' + t : t, anchor };
    }
  }

  /* --------------------------------------------------------------- Datum */

  const pad = (n) => String(n).padStart(2, '0');
  const journalId = (y, m, d) => `Journal:${y}:${pad(m)}:${pad(d)}`;

  return {
    sanitizeName,
    sanitizeId,
    isValidId,
    leafOf,
    parentOf,
    idToRel,
    idToDir,
    relToId,
    key,
    fold,
    findRanges,
    maskCode,
    parsePage,
    rewriteLinks,
    splitAnchor,
    isExternal,
    Resolver,
    journalId,
    toIso,
    TASK_RE,
    RECUR_RE,
    parseRecur,
    nextDue,
    recurAdvance,
    WIKI_SRC,
    TAG_RE_SRC,
  };
});
