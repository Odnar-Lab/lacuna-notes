/* Board: Karten, Verbindungen und Spalten. Gespeichert unter Boards/<Name>.board.json im Notizbuch. */
window.NW = window.NW || {};
(function (NW) {
  'use strict';
  const { h, toast } = NW;
  const invoke = (c, p) => window.electron.invoke(c, p);
  const SVG = 'http://www.w3.org/2000/svg';
  const COLORS = ['', 'green', 'yellow', 'blue', 'red'];

  NW.board = async function board() {
    if (document.querySelector('.board')) return;
    let name = null;
    let data = { cards: [], links: [], hash: null };
    let selected = null; // { card } oder { link }
    let pan = { x: 0, y: 0 };
    let timer = null;
    let chain = Promise.resolve();

    const select = h('select', { class: 'field board-select', onchange: (e) => open(e.target.value) });
    const world = h('div', { class: 'board-world' });
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'board-lines');
    const surface = h('div', { class: 'board-surface' }, world);
    const hint = h('div', { class: 'board-hint' }, 'Doppelklick: neue Karte · Punkt ziehen: verbinden · Entf: löschen');
    const bar = h(
      'div',
      { class: 'board-bar' },
      h('strong', null, 'Board'),
      select,
      h('button', { class: 'btn small', onclick: () => create() }, 'Neues Board'),
      h('button', { class: 'btn small', onclick: () => add({ text: '' }) }, 'Karte'),
      h('button', { class: 'btn small', onclick: () => columns() }, 'Scrum-Spalten'),
      h('button', { class: 'btn small', onclick: () => colour() }, 'Farbe'),
      h('button', { class: 'btn small', onclick: () => remove() }, 'Löschen'),
      hint,
      h('button', { class: 'btn small primary', onclick: () => close() }, 'Schließen')
    );
    const root = h('div', { class: 'board', tabindex: '-1' }, bar, surface);
    document.body.append(root);
    root.focus();

    const uid = () => Math.random().toString(36).slice(2, 10);

    function save(delay = 500) {
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
    }
    function flush() {
      clearTimeout(timer);
      if (!name || !timer) return chain;
      timer = null;
      const target = name;
      const snapshot = data;
      chain = chain.then(async () => {
        try {
          const r = await invoke('board:write', { name: target, cards: snapshot.cards, links: snapshot.links, baseHash: snapshot.hash });
          snapshot.hash = r.hash;
        } catch (e) {
          toast(e.message, { kind: 'error' });
        }
      });
      return chain;
    }

    async function refreshList() {
      const names = await invoke('board:list');
      if (name && !names.includes(name)) names.push(name);
      select.replaceChildren(...names.map((n) => h('option', { value: n }, n)));
      if (name) select.value = name;
      return names;
    }
    async function open(n) {
      await flush();
      name = n;
      data = await invoke('board:read', n);
      selected = null;
      pan = { x: 0, y: 0 };
      await refreshList();
      draw();
    }
    async function create() {
      const n = await NW.prompt({ title: 'Neues Board', label: 'Name', value: 'Projekt' });
      if (!n) return;
      await open(n.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Board');
      save(0);
      await flush();
      await refreshList();
    }
    async function close() {
      await flush();
      root.remove();
    }

    const free = () => {
      const n = data.cards.length;
      return { x: 40 - pan.x + (n % 5) * 30, y: 40 - pan.y + (n % 8) * 30 };
    };
    function add(card, at) {
      if (!name) return create();
      const c = { id: uid(), w: 180, color: '', ...(at || free()), ...card };
      data.cards.push(c);
      selected = { card: c.id };
      draw();
      save();
      if (c.text === '') edit(c.id);
    }
    function columns() {
      if (!name) return create();
      ['Offen', 'In Arbeit', 'Fertig'].forEach((title, i) => data.cards.push({ id: uid(), kind: 'column', text: title, x: 20 - pan.x + i * 260, y: 20 - pan.y, w: 240, color: '' }));
      draw();
      save();
    }
    function colour() {
      const c = selected && data.cards.find((x) => x.id === selected.card);
      if (!c) return toast('Erst eine Karte anklicken.');
      c.color = COLORS[(COLORS.indexOf(c.color) + 1) % COLORS.length];
      draw();
      save();
    }
    function remove() {
      if (!selected) return;
      if (selected.card) {
        data.cards = data.cards.filter((c) => c.id !== selected.card);
        data.links = data.links.filter((l) => l.from !== selected.card && l.to !== selected.card);
      } else data.links.splice(selected.link, 1);
      selected = null;
      draw();
      save();
    }

    function edit(id) {
      const c = data.cards.find((x) => x.id === id);
      const el = world.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (!c || !el) return;
      const area = h('textarea', { class: 'board-edit' });
      area.value = c.text;
      el.querySelector('.board-text').replaceWith(area);
      area.focus();
      area.addEventListener('pointerdown', (e) => e.stopPropagation());
      area.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
          e.preventDefault();
          area.blur();
        }
      });
      area.addEventListener('blur', () => {
        c.text = area.value;
        draw();
        save();
        root.focus();
      });
    }

    async function follow(target) {
      await close();
      NW.app.followLink(target);
    }

    function cardEl(c) {
      const link = /\[\[([^\[\]|]+)/.exec(c.text || '');
      const el = h(
        'div',
        { class: 'board-card' + (c.kind === 'column' ? ' column' : '') + (c.color ? ' ' + c.color : '') + (selected && selected.card === c.id ? ' sel' : ''), dataset: { id: c.id } },
        h('div', { class: 'board-text' }, c.text),
        link ? h('button', { class: 'board-open', title: 'Seite öffnen', onpointerdown: (e) => e.stopPropagation(), onclick: () => follow(link[1]) }, '↗') : null,
        c.kind === 'column' ? null : h('span', { class: 'board-dot', title: 'Zum Verbinden ziehen' })
      );
      el.style.left = c.x + 'px';
      el.style.top = c.y + 'px';
      el.style.width = c.w + 'px';
      return el;
    }

    function lines() {
      svg.replaceChildren();
      const defs = document.createElementNS(SVG, 'defs');
      defs.innerHTML = '<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z"/></marker>';
      svg.append(defs);
      data.links.forEach((l, i) => {
        const a = world.querySelector(`[data-id="${CSS.escape(l.from)}"]`);
        const b = world.querySelector(`[data-id="${CSS.escape(l.to)}"]`);
        if (!a || !b) return;
        const mid = (el) => [el.offsetLeft + el.offsetWidth / 2, el.offsetTop + el.offsetHeight / 2];
        const [ax, ay] = mid(a);
        const [bx, by] = mid(b);
        // Pfeil endet am Rand der Zielkarte
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.min(1, Math.min(b.offsetWidth / 2 / Math.abs(dx || 1e-6), b.offsetHeight / 2 / Math.abs(dy || 1e-6)));
        const line = document.createElementNS(SVG, 'line');
        line.setAttribute('x1', ax);
        line.setAttribute('y1', ay);
        line.setAttribute('x2', bx - dx * t);
        line.setAttribute('y2', by - dy * t);
        line.setAttribute('marker-end', 'url(#arrow)');
        if (selected && selected.link === i) line.setAttribute('class', 'sel');
        line.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          selected = { link: i };
          draw();
          root.focus();
        });
        svg.append(line);
      });
    }

    function draw() {
      // Spalten liegen unter den Karten
      const ordered = [...data.cards].sort((a, b) => (a.kind === 'column' ? 0 : 1) - (b.kind === 'column' ? 0 : 1));
      world.replaceChildren(svg, ...ordered.map(cardEl));
      world.style.transform = `translate(${pan.x}px, ${pan.y}px)`;
      lines();
    }

    surface.addEventListener('dblclick', (e) => {
      const el = e.target.closest('.board-card');
      if (el && !el.classList.contains('column')) return edit(el.dataset.id);
      if (el && e.target.closest('.board-text')) return edit(el.dataset.id);
      const r = surface.getBoundingClientRect();
      add({ text: '' }, { x: e.clientX - r.left - pan.x - 90, y: e.clientY - r.top - pan.y - 20 });
    });

    surface.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('textarea, button')) return;
      const el = e.target.closest('.board-card');
      const card = el && data.cards.find((c) => c.id === el.dataset.id);
      const connect = card && e.target.classList.contains('board-dot');
      const start = { x: e.clientX, y: e.clientY, cx: card ? card.x : pan.x, cy: card ? card.y : pan.y };
      let moved = false;
      if (card) {
        selected = { card: card.id };
        world.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
        el.classList.add('sel');
      } else selected = null;
      root.focus();
      const rubber = document.createElementNS(SVG, 'line');
      const move = (ev) => {
        const dx = ev.clientX - start.x;
        const dy = ev.clientY - start.y;
        moved = moved || Math.abs(dx) + Math.abs(dy) > 3;
        if (!moved) return;
        if (connect) {
          const r = world.getBoundingClientRect();
          rubber.setAttribute('x1', card.x + el.offsetWidth / 2);
          rubber.setAttribute('y1', card.y + el.offsetHeight / 2);
          rubber.setAttribute('x2', ev.clientX - r.left);
          rubber.setAttribute('y2', ev.clientY - r.top);
          svg.append(rubber);
        } else if (card) {
          card.x = start.cx + dx;
          card.y = start.cy + dy;
          el.style.left = card.x + 'px';
          el.style.top = card.y + 'px';
          lines();
        } else {
          pan = { x: start.cx + dx, y: start.cy + dy };
          world.style.transform = `translate(${pan.x}px, ${pan.y}px)`;
        }
      };
      const up = (ev) => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        if (connect && moved) {
          const hit = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains('board-card') && !x.classList.contains('column') && x.dataset.id !== card.id);
          if (hit && !data.links.some((l) => l.from === card.id && l.to === hit.dataset.id)) {
            data.links.push({ from: card.id, to: hit.dataset.id });
            save();
          }
          draw();
        } else if (card && moved) save();
        else if (!card) draw();
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.target !== root) return;
      if (e.key === 'Delete' || e.key === 'Backspace') remove();
      else if (e.key === 'Escape') close();
      else if (e.key === 'Enter' && selected && selected.card) {
        e.preventDefault();
        edit(selected.card);
      }
    });

    const names = await refreshList();
    if (names.length) await open(names[0]);
    else await create();
  };
})(window.NW);
