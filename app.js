/* Aurelia Tower: the numbers that ride on the film (camera height, the sun),
   the pinned walk through the rooms, the floor picker and the viewing request.
   The film itself lives in film.js. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- chapter buttons travel through the film ---------- */
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (!go || !window.film) return;
    e.preventDefault();
    window.film.jump(go.dataset.go, 0.4);
  });

  /* ---------- numbers tied to the film ---------- */
  const altEl = $('#alt'), sunTime = $('#sunTime'), sunBar = $('#sunBar'), sunLabel = $('#sunLabel');
  // the drone comes down from 412 m to the 61st-floor terrace at 226 m
  const ALT = { arrive: [412, 268], terrace: [268, 226] };
  if (window.film) {
    window.film.on((pos, s, t) => {
      const a = ALT[s.id];
      if (a) altEl.textContent = `${Math.round(lerp(a[0], a[1], t))} m`;
      if (s.id === 'dusk') {
        const min = Math.round(lerp(18 * 60 + 4, 19 * 60 + 52, t)); // 18:04 to 19:52
        sunTime.textContent = `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
        sunBar.style.transform = `scaleX(${t})`;
        const deg = Math.round(lerp(4, -12, t));
        sunLabel.textContent = deg > 0 ? `Sun ${deg}° above the hills` : deg === 0 ? 'Sun on the hills' : `Sun ${-deg}° below, bridge lights on`;
      }
    });
  }

  /* ---------- rooms: vertical scroll drives a horizontal walk ---------- */
  const rooms = $('#rooms'), track = $('#roomsTrack'), roomNo = $('#roomNo'), roomsBar = $('#roomsBar');
  const pics = [...track.querySelectorAll('.room-pic img')];
  let roomGoal = 0, roomPos = 0;
  function roomTarget() {
    const r = rooms.getBoundingClientRect(), span = r.height - innerHeight;
    return span > 0 ? clamp(-r.top / span, 0, 1) : 0;
  }
  function paintRooms() {
    const max = Math.max(track.scrollWidth - track.clientWidth, 0);
    track.style.transform = `translate3d(${-roomPos * max}px, 0, 0)`;
    const n = pics.length, at = roomPos * (n - 1);
    roomNo.textContent = Math.min(n, Math.round(at) + 1);
    roomsBar.style.transform = `scaleX(${(at + 1) / n})`;
    // each picture settles from a slight zoom as it reaches the middle
    pics.forEach((img, i) => { const d = Math.min(Math.abs(at - i), 1); img.style.setProperty('--zoom', (1 + d * 0.14).toFixed(3)); });
  }
  function roomsTick() {
    roomGoal = roomTarget();
    const d = roomGoal - roomPos;
    if (Math.abs(d) > 0.0005) { roomPos += reduce.matches ? d : d * 0.14; paintRooms(); }
    requestAnimationFrame(roomsTick);
  }
  paintRooms(); requestAnimationFrame(roomsTick);

  /* ---------- floors ---------- */
  const rows = $('#floorRows'), plan = $('#plan');
  const NS = 'http://www.w3.org/2000/svg';
  const LOW = 40, HIGH = 68, TOP = 18, BOTTOM = 622;
  const SOLD = new Set([40, 41, 42, 44, 45, 47, 48, 50, 51, 52, 53, 55, 56, 58, 59, 62, 64, 66]);
  const unitOf = (f) => f >= 60
    ? { name: f === 68 ? 'Sky penthouse, the whole floor' : 'Penthouse, the corner', area: f === 68 ? 388 : 212, beds: f === 68 ? 4 : 3, kind: 'pent' }
    : { name: 'Bay residence, two a floor', area: 148 + Math.round((f - 40) * 1.5), beds: 2, kind: 'bay' };
  const heightOf = (f) => Math.round(f * 3.7);
  const priceOf = (f) => { const u = unitOf(f); return (u.area * (11800 + (f - 40) * 520)) / 1e6; };
  const money = (m) => `$${m.toFixed(1)}M`;

  function el(tag, attrs, parent) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.append(e); return e; }
  const step = (BOTTOM - TOP) / (HIGH - LOW + 1);
  for (let f = HIGH; f >= LOW; f--) {
    const y = TOP + (HIGH - f) * step, k = (y - 0) / 640, inset = lerp(82, 74, k), right = lerp(138, 146, k);
    const g = el('g', { class: `floor-row ${SOLD.has(f) ? 'sold' : 'open'}`, tabindex: SOLD.has(f) ? '-1' : '0', role: 'button', 'data-floor': f, 'aria-label': SOLD.has(f) ? `Floor ${f}, sold` : `Floor ${f}, ${unitOf(f).name}, ${money(priceOf(f))}` }, rows);
    if (SOLD.has(f)) g.setAttribute('aria-disabled', 'true');
    el('rect', { x: inset + 2, y: y + 1, width: right - inset - 4, height: step - 3, rx: 1 }, g);
    if (f % 4 === 0 || f === HIGH) { const t = el('text', { x: right + 5, y: y + step - 4 }, g); t.textContent = f; }
  }

  function drawPlan(u) {
    plan.replaceChildren();
    const rooms = u.kind === 'pent'
      ? [['Living', 12, 12, 150, 110, '62 m²'], ['Kitchen', 162, 12, 70, 70, '28 m²'], ['Main bedroom', 232, 12, 76, 110, '34 m²'], ['Bath', 162, 82, 70, 40, '16 m²'], ['Bedroom', 12, 122, 100, 86, '22 m²'], ['Bedroom', 112, 122, 90, 86, '20 m²'], ['Terrace', 202, 122, 106, 86, '30 m²']]
      : [['Living and kitchen', 12, 12, 180, 110, '58 m²'], ['Main bedroom', 192, 12, 116, 110, '30 m²'], ['Bedroom', 12, 122, 110, 86, '20 m²'], ['Bath', 122, 122, 70, 86, '12 m²'], ['Balcony', 192, 122, 116, 86, '14 m²']];
    rooms.forEach(([n, x, y, w, h, a]) => {
      el('rect', { class: 'room-fill', x, y, width: w, height: h }, plan);
      const t = el('text', { x: x + 8, y: y + 16 }, plan); t.textContent = n;
      const t2 = el('text', { class: 'area', x: x + 8, y: y + 28 }, plan); t2.textContent = a;
    });
    el('rect', { class: 'wall', x: 12, y: 12, width: 296, height: 196 }, plan);
    // the glass corner: two runs of window on the bay side
    el('path', { class: 'glass', d: u.kind === 'pent' ? 'M12 120 L12 12 L240 12' : 'M12 100 L12 12 L180 12' }, plan);
  }

  const ids = (k) => $(`#${k}`);
  let current = 61;
  function pick(f, focus) {
    if (SOLD.has(f)) return;
    current = f;
    const u = unitOf(f);
    rows.querySelectorAll('.floor-row').forEach((r) => r.classList.toggle('active', Number(r.dataset.floor) === f));
    ids('unitFloor').textContent = `Floor ${f}`;
    ids('unitName').textContent = u.name;
    ids('unitArea').textContent = `${u.area} m²`;
    ids('unitBeds').textContent = u.beds;
    ids('unitHeight').textContent = `${heightOf(f)} m`;
    ids('unitPrice').textContent = money(priceOf(f));
    ids('unitBook').textContent = `Book a viewing of floor ${f}`;
    ids('visitUnit').value = `Floor ${f}, ${u.kind === 'pent' ? 'penthouse' : 'bay residence'}`;
    drawPlan(u);
    if (focus) rows.querySelector(`[data-floor="${f}"]`)?.focus();
  }
  rows.addEventListener('click', (e) => { const g = e.target.closest('.floor-row'); if (g) pick(Number(g.dataset.floor)); });
  rows.addEventListener('keydown', (e) => {
    const g = e.target.closest('.floor-row'); if (!g) return;
    const f = Number(g.dataset.floor);
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(f); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const dir = e.key === 'ArrowUp' ? 1 : -1;
      for (let n = f + dir; n >= LOW && n <= HIGH; n += dir) if (!SOLD.has(n)) { pick(n, true); break; }
    }
  });
  pick(current);

  /* ---------- viewing request (a demo: nothing is sent) ---------- */
  const form = $('#visitForm'), err = $('#formError'), toast = $('#toast');
  let toastTimer;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const bad = [...form.querySelectorAll('input[required]')].filter((i) => !i.checkValidity());
    form.querySelectorAll('input').forEach((i) => i.removeAttribute('aria-invalid'));
    if (bad.length) {
      bad.forEach((i) => i.setAttribute('aria-invalid', 'true'));
      err.textContent = bad[0].type === 'email' && bad[0].value ? 'That email address looks incomplete.' : `Please add your ${bad[0].name}.`;
      bad[0].focus();
      return;
    }
    err.textContent = '';
    toast.textContent = `Request noted for ${ids('visitUnit').value}. This is a demo, nothing was sent.`;
    toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
    form.reset(); pick(current);
  });
})();
