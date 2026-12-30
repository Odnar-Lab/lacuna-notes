/* Markdown-Darstellung: marked + DOMPurify, plus Wiki-Links, Tags, Aufgaben, Bilder. */
window.NW = window.NW || {};
(function (NW) {
  const P = window.NWParse;
  const ctx = { pageId: '', resolver: null };

  const wikilink = {
    name: 'wikilink',
    level: 'inline',
    start: (src) => src.indexOf('[['),
    tokenizer(src) {
      const m = /^\[\[([^\[\]\n|]+?)(?:\|([^\[\]\n]*?))?\]\]/.exec(src);
      if (!m) return undefined;
      const target = m[1].trim();
      if (P.isExternal(target)) return undefined;
      return { type: 'wikilink', raw: m[0], target, alias: m[2] === undefined ? '' : m[2].trim() };
    },
    renderer(t) {
      const r = ctx.resolver ? ctx.resolver.resolve(t.target, ctx.pageId) : { id: null };
      const label = t.alias || t.target;
      const esc = NW.escapeHtml;
      return `<a href="#" class="wikilink${r.id ? '' : ' missing'}" data-target="${esc(t.target)}" title="${esc(r.id ? r.id.split(':').join(' › ') : 'Seite existiert noch nicht – Klick legt sie an')}">${esc(label)}</a>`;
    },
  };

  const marked = new window.marked.Marked({ gfm: true, breaks: false });
  marked.use({ extensions: [wikilink] });

  const slug = (s) =>
    P.fold(s)
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '');

  function decorateTags(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || p.closest('a, code, pre, script, style, .tag')) return NodeFilter.FILTER_REJECT;
        return /[#@]\p{L}/u.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const re = /(^|[^\p{L}\p{N}_#@/&\\.])([#@])(\p{L}[\p{L}\p{N}_/-]*)/gu;
    for (const n of nodes) {
      const text = n.nodeValue;
      let last = 0;
      let m;
      const frag = document.createDocumentFragment();
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        const tag = m[3].replace(/[-/]+$/, '');
        if (!tag) continue;
        const start = m.index + m[1].length;
        frag.append(text.slice(last, start));
        const span = document.createElement('span');
        span.className = 'tag';
        span.dataset.tag = tag;
        span.textContent = m[2] + tag;
        frag.append(span);
        last = start + 1 + tag.length;
        re.lastIndex = last;
      }
      if (last === 0) continue;
      frag.append(text.slice(last));
      n.replaceWith(frag);
    }
  }

  function assetUrl(pageId, src) {
    let decoded;
    try {
      decoded = decodeURI(src);
    } catch {
      decoded = src;
    }
    const dir = P.parentOf(pageId).split(':').filter(Boolean).join('/');
    const rel = (dir ? dir + '/' : '') + decoded.replace(/^\.\//, '');
    const norm = [];
    for (const seg of rel.split('/')) {
      if (seg === '..') {
        if (!norm.length) return null;
        norm.pop();
      } else if (seg && seg !== '.') norm.push(seg);
    }
    return { rel: norm.join('/'), url: '/asset/' + norm.map(encodeURIComponent).join('/') };
  }

  /**
   * Rendert Markdown in `container`.
   * opts: { pageId, resolver }  -> gibt { taskCount } zurück
   */
  function render(container, text, opts) {
    ctx.pageId = opts.pageId || '';
    ctx.resolver = opts.resolver || null;
    const raw = marked.parse(text || '');
    const clean = window.DOMPurify.sanitize(raw, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'link', 'meta', 'base', 'iframe', 'frame', 'object', 'embed'], FORBID_ATTR: ['style'] });
    container.innerHTML = clean;

    // Überschriften-Anker
    const used = new Set();
    for (const hd of container.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
      let id = slug(hd.textContent) || 'abschnitt';
      let n = 2;
      const base = id;
      while (used.has(id)) id = base + '-' + n++;
      used.add(id);
      hd.id = 'h-' + id;
    }

    // Bilder & Anhänge
    for (const img of container.querySelectorAll('img')) {
      const src = img.getAttribute('src') || '';
      if (!/^(https?:|data:|blob:)|^\/asset\//i.test(src)) {
        const a = assetUrl(ctx.pageId, src);
        if (a) {
          img.setAttribute('src', a.url);
          img.dataset.rel = a.rel;
        } else img.removeAttribute('src');
      }
      img.setAttribute('loading', 'lazy');
      img.setAttribute('draggable', 'false');
    }
    for (const a of container.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href');
      if (a.classList.contains('wikilink')) continue;
      if (/^https?:|^mailto:/i.test(href)) a.dataset.external = '1';
      else if (href.startsWith('#')) a.dataset.anchor = href.slice(1);
      else {
        const f = assetUrl(ctx.pageId, href);
        if (f) {
          a.dataset.file = f.rel;
          a.setAttribute('href', '#');
        }
      }
    }

    // Aufgaben-Kästchen klickbar machen (nur wenn die Zählung zum Quelltext passt)
    const boxes = [...container.querySelectorAll('input[type=checkbox]')];
    const tasks = P.parsePage(text || '').tasks;
    const taskCount = boxes.length === tasks.length ? tasks.length : 0;
    boxes.forEach((b, i) => {
      b.disabled = !taskCount;
      b.dataset.idx = String(i);
      const li = b.closest('li');
      if (li) li.classList.add('task');
      if (taskCount && li) li.classList.toggle('done', b.checked);
    });

    decorateTags(container);
    for (const t of container.querySelectorAll('table')) {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      t.replaceWith(wrap);
      wrap.append(t);
    }
    return { taskCount };
  }

  NW.md = { render, slug, assetUrl };
})(window.NW);
