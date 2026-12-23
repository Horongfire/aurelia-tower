/* Walk the residence: one 360° photograph per spot, drawn on a WebGL canvas,
   and a filmed walk from doorway to doorway in between, played by the scroll.
   The whole section is one line: look around the terrace, walk in, look around
   the living room, walk on, and so to the bath. Where you are on that line
   depends on the scroll position and nothing else, so it never plays on its
   own, never skips, and runs backwards when you scroll back.
   In a room the camera turns from the way you came in, past the best view, to
   the next doorway; the walk begins on exactly that view and ends on exactly
   the view the next room begins with. Drag to look around; a doorway, a room
   below or a dot on the plan scrolls you there. */
(() => {
  const walk = document.querySelector('.walk');
  if (!walk) return;
  const data = JSON.parse(document.getElementById('walkPlan').textContent);
  const spots = data.spots;
  const byId = Object.fromEntries(spots.map((s, i) => [s.id, Object.assign(s, { i })]));
  const $ = (s) => walk.querySelector(s);
  const stage = $('.walk-stage'), cv = $('.walk-canvas'), fallback = $('.walk-fallback');
  const layer = $('#walkSpots'), map = $('#walkMap'), steps = $('#walkSteps');
  const nameEl = $('#walkName'), areaEl = $('#walkArea'), lineEl = $('#walkLine'), countEl = $('#walkNo'), hint = $('.walk-hint');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const RAD = Math.PI / 180;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const sine = (t) => 0.5 - Math.cos(clamp(t, 0, 1) * Math.PI) / 2;
  const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180; // to -180..180

  /* ---------- the route: rooms and walks laid end to end, in screen heights of scrolling ---------- */
  const WALK = 1.35;
  const line = [];
  spots.forEach((s, i) => {
    const inn = i ? spots[i - 1].links.find((l) => l.to === s.id && l.walk) : null;
    const out = spots[i + 1] ? s.links.find((l) => l.to === spots[i + 1].id && l.walk) : null;
    s.y0 = inn ? inn.walk.face : s.start - 14; s.p0 = inn ? inn.walk.pitch : 0; s.h0 = inn ? inn.walk.hfov : 0;
    s.ym = s.y0 + wrap(s.start - s.y0);
    s.y1 = out ? s.ym + wrap(out.yaw - s.ym) : s.ym + 14; s.h1 = out ? 90 : 0;
    const a = Math.abs(s.ym - s.y0), b = Math.abs(s.y1 - s.ym);
    s.mid = 0.12 + 0.76 * a / (a + b || 1); // the best view, reached in step with the turning
    line.push({ kind: 'room', s, len: 0.4 + (a + b) / 210 });
    if (out) line.push({ kind: 'walk', from: s, to: spots[i + 1], w: out.walk, len: WALK });
  });
  let total = 0;
  line.forEach((g, i) => { g.i = i; g.start = total; total += g.len; g.end = total; if (g.s) g.s.g = g; });
  const at = (p) => line.find((g) => p < g.end) || line[line.length - 1];

  /* ---------- view state ---------- */
  let pos = 0, cur = spots[0], yaw = cur.start, pitch = 0, vfov = 65, fov = 65, aspect = 1;
  let offY = 0, offP = 0; // where the visitor has dragged the view, on top of the route
  let W = 1, H = 1, unit = 1, dirty = true, vel = 0, inWalk = false;

  /* ---------- WebGL: a full-screen triangle that looks up the panorama per pixel ---------- */
  const gl = cv.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false });
  let prog, U = {};
  const tex = {}, loading = {};
  if (gl) {
    const vs = 'attribute vec2 p; varying vec2 vp; void main(){ vp = p; gl_Position = vec4(p, 0.0, 1.0); }';
    const fs = `precision highp float;
      uniform sampler2D tex; uniform float yaw, pitch, tanv, aspect, alpha; varying vec2 vp;
      void main(){
        vec3 d = normalize(vec3(vp.x * aspect * tanv, vp.y * tanv, 1.0));
        float cp = cos(pitch), sp = sin(pitch);
        d = vec3(d.x, d.y * cp + d.z * sp, -d.y * sp + d.z * cp);
        float cy = cos(yaw), sy = sin(yaw);
        d = vec3(d.x * cy + d.z * sy, d.y, -d.x * sy + d.z * cy);
        float u = 0.5 + atan(d.x, d.z) / 6.2831853;
        float v = 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.1415927;
        gl_FragColor = vec4(texture2D(tex, vec2(u, v)).rgb, alpha);
      }`;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    ['tex', 'yaw', 'pitch', 'tanv', 'aspect', 'alpha'].forEach((k) => { U[k] = gl.getUniformLocation(prog, k); });
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  } else {
    walk.classList.add('flat');
  }
  // phones get the 2560-wide panoramas, everything else the large ones
  const big = () => gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 8192 && Math.min(innerWidth, innerHeight) >= 600;
  const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

  // decoded off the main thread and handed to the card in strips, one a frame,
  // so a room arriving never holds up the scroll
  async function upload(s) {
    const res = await fetch(`assets/pano/${s.id}${big() ? '' : '-m'}.webp`);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob()), w = bmp.width, h = bmp.height, n = 8, step = Math.ceil(h / n);
    const t = gl.createTexture();
    const bind = () => gl.bindTexture(gl.TEXTURE_2D, t);
    bind();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, w, h, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    for (let y = 0; y < h; y += step) {
      const part = await createImageBitmap(bmp, 0, y, w, Math.min(step, h - y));
      await nextFrame();
      bind(); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, gl.RGB, gl.UNSIGNED_BYTE, part); part.close();
    }
    bmp.close(); tex[s.id] = t; dirty = true;
    return t;
  }
  function load(s) {
    if (!gl || !s) return Promise.resolve();
    // a page opened from disk cannot hand its own pictures to WebGL: show the stills instead
    return (loading[s.id] ||= upload(s).catch(() => { if (location.protocol === 'file:') walk.classList.add('flat'); else delete loading[s.id]; return null; }));
  }

  /* ---------- the filmed walks: frames, like the film at the top ---------- */
  const clipCv = document.createElement('canvas');
  clipCv.className = 'walk-clip'; clipCv.setAttribute('aria-hidden', 'true'); cv.after(clipCv);
  const cx = clipCv.getContext('2d');
  const N = data.frames, tier = () => ({ blobs: [], bmps: [], asked: new Set(), busy: new Set() });
  line.forEach((g) => { if (g.kind === 'walk') { g.full = tier(); g.lo = tier(); } });
  const walks = line.filter((g) => g.kind === 'walk');
  let fetching = 0, decodingNow = 0, dir = 1;
  const small = Math.min(innerWidth, innerHeight) < 600;
  // how far a walk is from where you are, along the line
  const away = (g) => (pos < g.start ? g.start - pos : pos > g.end ? pos - g.end : 0);
  const headOf = (g) => Math.round(clamp((pos - g.start) / g.len, 0, 1) * (N - 1));
  function pump() {
    if (!gl || reduce.matches || walk.classList.contains('flat')) return;
    while (fetching < 6) {
      // the nearest walk first: its small previews, every 4th frame, then the rest
      const near = [...walks].sort((a, b) => away(a) - away(b)).slice(0, 2);
      let job = null;
      for (const pass of [0, 1, 2]) {
        for (const g of near) {
          const box = pass ? g.full : g.lo, h = headOf(g); let k = -1, d = 1e9;
          for (let i = 0; i < N; i++) if (!box.asked.has(i) && (pass !== 1 || i % 4 === 0 || i === N - 1) && Math.abs(i - h) < d) { d = Math.abs(i - h); k = i; }
          if (k >= 0) { job = [g, box, k, pass ? (small ? 'm' : 'full') : 'lo']; break; }
        }
        if (job) break;
      }
      if (!job) return;
      const [g, box, k, size] = job;
      box.asked.add(k); fetching++;
      fetch(`assets/walk/${g.w.src}/${size}/${String(k + 1).padStart(3, '0')}.webp`)
        .then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b) box.blobs[k] = b; })
        .catch(() => { setTimeout(() => box.asked.delete(k), 3000); })
        .finally(() => { fetching--; pump(); });
    }
  }
  function decode() {
    const list = [];
    for (const g of walks) {
      if (away(g) > 1.2) { [g.full, g.lo].forEach((b) => { b.bmps.forEach((m) => m && m.close()); b.bmps = []; }); continue; }
      const h = headOf(g), ahead = dir > 0 ? 18 : 8, behind = dir > 0 ? 8 : 18;
      for (let k = 0; k < N; k++) {
        const d = k - h, inn = d <= ahead && d >= -behind;
        if (inn) list.push([g, k, Math.abs(d) + away(g) * 40]);
        else [g.full, g.lo].forEach((b) => { if (b.bmps[k] && Math.abs(d) > 30) { b.bmps[k].close(); delete b.bmps[k]; } });
      }
    }
    list.sort((a, b) => a[2] - b[2]);
    for (const [g, k] of list) {
      if (decodingNow >= 3) return;
      if (g.full.bmps[k]) continue;
      const b = g.full.blobs[k] ? g.full : !g.lo.bmps[k] && g.lo.blobs[k] ? g.lo : null;
      if (!b || b.busy.has(k)) continue;
      b.busy.add(k); decodingNow++;
      createImageBitmap(b.blobs[k]).then((m) => { b.bmps[k] = m; if (b === g.full && g.lo.bmps[k]) { g.lo.bmps[k].close(); delete g.lo.bmps[k]; } dirty = true; }, () => {})
        .finally(() => { b.busy.delete(k); decodingNow--; });
    }
  }
  const got = (g, k) => g.full.bmps[k] || g.lo.bmps[k];
  function clipFrame(g, t, alpha) {
    const f = t * (N - 1), i = Math.floor(f), a = f - i;
    let m = got(g, i), exact = !!m;
    for (let d = 1; !m && d < N; d++) m = got(g, i - d) || got(g, i + d);
    cx.globalAlpha = 1; cx.clearRect(0, 0, clipCv.width, clipCv.height);
    if (!m) return false;
    const w = clipCv.width, h = clipCv.height, k = Math.max(w / 16, h / 9), dw = 16 * k, dh = 9 * k, x = (w - dw) / 2, y = (h - dh) / 2;
    cx.drawImage(m, x, y, dw, dh);
    const nxt = exact && a > 0.04 ? got(g, i + 1) : null;
    if (nxt) { cx.globalAlpha = a; cx.drawImage(nxt, x, y, dw, dh); }
    clipCv.style.opacity = alpha;
    return true;
  }
  // a clip is 16:9 and hfov degrees across, laid cover-fit over the stage;
  // the 360 view lines up with it at this vertical field of view
  const clipFov = (hfov) => {
    const t = Math.tan(hfov * RAD / 2);
    return 2 * Math.atan(aspect >= 16 / 9 ? t / aspect : t * 9 / 16) / RAD;
  };

  /* ---------- layout ---------- */
  function layout() {
    const r = cv.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    W = r.width || 1; H = r.height || 1; aspect = W / H;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    // the frames are 1920 wide: more canvas than that shows nothing more
    const q = Math.min(dpr, Math.max(1920, W) / W); clipCv.width = Math.round(W * q); clipCv.height = Math.round(H * q);
    unit = H; walk.style.height = `${Math.round(total * unit + H)}px`;
    if (gl) gl.viewport(0, 0, cv.width, cv.height);
    // about 108° across on a wide screen, never more than 88° tall on a phone
    vfov = clamp(2 * Math.atan(Math.tan(54 * RAD) / aspect) / RAD, 55, 88);
    dirty = true;
  }
  const pitchRange = () => [-82 + vfov / 2, 72 - vfov / 2];
  const lookable = () => !inWalk;

  function draw(s, y, p, fov, alpha) {
    const t = tex[s.id]; if (!t) return;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(U.tex, 0);
    gl.uniform1f(U.yaw, y * RAD); gl.uniform1f(U.pitch, p * RAD);
    gl.uniform1f(U.tanv, Math.tan(fov * RAD / 2)); gl.uniform1f(U.aspect, aspect); gl.uniform1f(U.alpha, alpha);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* where a direction in the room lands on screen (null when behind you) */
  function project(y, p, vy, vp, fov) {
    const x0 = Math.sin(y * RAD) * Math.cos(p * RAD), y0 = Math.sin(p * RAD), z0 = Math.cos(y * RAD) * Math.cos(p * RAD);
    const cy = Math.cos(vy * RAD), sy = Math.sin(vy * RAD);
    const x1 = x0 * cy - z0 * sy, z1 = x0 * sy + z0 * cy;
    const cp = Math.cos(vp * RAD), sp = Math.sin(vp * RAD);
    const y2 = y0 * cp - z1 * sp, z2 = y0 * sp + z1 * cp;
    if (z2 < 0.2) return null;
    const t = Math.tan(fov * RAD / 2);
    return { x: (x1 / (z2 * t * aspect) + 1) / 2 * W, y: (1 - y2 / (z2 * t)) / 2 * H };
  }

  /* ---------- doorways you can walk through ---------- */
  function buildSpots() {
    layer.replaceChildren();
    cur.links.forEach((l) => {
      const to = byId[l.to];
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'door'; b.dataset.to = l.to;
      b.innerHTML = `<span class="door-ring" aria-hidden="true"></span><span class="door-name">${to.name}</span>`;
      b.setAttribute('aria-label', `Walk to the ${to.name.toLowerCase()}`);
      b.addEventListener('click', () => go(to));
      layer.append(b);
    });
  }
  function placeSpots() {
    const vy = yaw;
    [...layer.children].forEach((b, i) => {
      const l = cur.links[i], q = project(l.yaw, l.pitch, vy, pitch, fov);
      const show = q && !inWalk && q.x > -40 && q.x < W + 40;
      b.classList.toggle('off', !show);
      b.tabIndex = show ? 0 : -1;
      if (q) b.style.transform = `translate3d(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px, 0)`;
    });
  }

  /* ---------- the plan in the corner ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.append(e); return e; };
  let cone, walker, dots = {};
  function buildMap() {
    data.rooms.forEach(([n, x, y, w, h]) => {
      el('rect', { class: 'map-room', x, y, width: w, height: h }, map);
      const t = el('text', { x: x + 6, y: y + 13 }, map); t.textContent = n;
    });
    el('path', { class: 'map-glass', d: data.glass }, map);
    el('path', { class: 'map-rail', d: data.rail }, map);
    cone = el('path', { class: 'map-cone' }, map);
    spots.forEach((s) => {
      const g = el('g', { class: 'map-dot', role: 'button', tabindex: '0', 'aria-label': `Walk to the ${s.name.toLowerCase()}` }, map);
      el('circle', { cx: s.x, cy: s.y, r: 12, class: 'map-hit' }, g);
      el('circle', { cx: s.x, cy: s.y, r: 4.5 }, g);
      g.addEventListener('click', () => go(s));
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(s); } });
      dots[s.id] = g;
    });
    // where you are: sits on the room's dot, travels between dots during a walk
    walker = el('circle', { class: 'map-walker', r: 4.5 }, map);
  }
  function placeCone(g, t) {
    let x = cur.x, y = cur.y, bearing = cur.north + yaw;
    if (g.kind === 'walk') {
      const a = g.from, b = g.to, b0 = a.north + a.y1, b1 = b.north + b.y0;
      x = lerp(a.x, b.x, t); y = lerp(a.y, b.y, t); bearing = b0 + wrap(b1 - b0) * t;
    }
    const b = bearing * RAD, half = Math.atan(Math.tan(fov * RAD / 2) * aspect), r = 34;
    const p = (a) => `${(x + Math.sin(a) * r).toFixed(1)} ${(y - Math.cos(a) * r).toFixed(1)}`;
    cone.setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)} L${p(b - half)} A${r} ${r} 0 0 1 ${p(b + half)} Z`);
    walker.setAttribute('cx', x.toFixed(1)); walker.setAttribute('cy', y.toFixed(1));
  }

  /* ---------- room steps ---------- */
  spots.forEach((s) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'step'; b.textContent = s.short;
    b.addEventListener('click', () => go(s));
    steps.append(b);
  });

  function label(s) {
    nameEl.textContent = s.name; areaEl.textContent = s.area; lineEl.textContent = s.line;
    countEl.textContent = s.i + 1;
    [...steps.children].forEach((b, i) => { if (i === s.i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
    Object.entries(dots).forEach(([id, g]) => g.classList.toggle('here', id === s.id));
    fallback.src = s.still; fallback.alt = s.alt;
  }

  /* ---------- drawing the line ---------- */
  function enter(s) {
    if (cur === s) return;
    cur = s; offY = offP = vel = 0;
    label(s); buildSpots();
    load(s); load(spots[s.i + 1]); load(spots[s.i - 1]);
  }
  // the route's own view of a room at t: in from the doorway, past the best view, on to the next one
  function route(s, t) {
    const y = t < s.mid ? lerp(s.y0, s.ym, sine(t / s.mid)) : lerp(s.ym, s.y1, sine((t - s.mid) / (1 - s.mid)));
    const a = 1 - smooth(0, 0.3, t), b = smooth(0.7, 1, t);
    const f = lerp(lerp(vfov, s.h0 ? clipFov(s.h0) : vfov, a), s.h1 ? clipFov(s.h1) : vfov, b);
    return { y, p: s.p0 * a, f };
  }
  function render() {
    const g = at(pos), t = clamp((pos - g.start) / g.len, 0, 1);
    inWalk = g.kind === 'walk';
    walk.classList.toggle('walking', inWalk);
    if (!inWalk) {
      enter(g.s);
      const r = reduce.matches ? { y: g.s.ym, p: 0, f: vfov } : route(g.s, t);
      // a dragged view joins the route again before the doorway, so the walk starts in line
      const edge = reduce.matches ? 1 : smooth(0, 0.05, t) * (1 - smooth(0.95, 1, t));
      yaw = r.y + offY * (g.s.i === 0 && t < 0.5 ? 1 : edge); pitch = r.p + offP * edge; fov = r.f;
      clipCv.style.opacity = 0;
      if (gl) draw(cur, yaw, pitch, fov, 1);
    } else {
      const late = t > 0.5, s = late ? g.to : g.from;
      enter(s);
      yaw = late ? s.y0 : s.y1; pitch = late ? s.p0 : 0; fov = clipFov(late ? s.h0 : s.h1);
      if (gl) draw(s, yaw, pitch, fov, 1);
      // over the first and last steps the film is laid over the room it starts or ends in
      if (!clipFrame(g, t, Math.min(1, t / 0.05, (1 - t) / 0.05))) clipCv.style.opacity = 0;
    }
    placeSpots(); placeCone(g, t);
  }

  /* ---------- going somewhere: the page scrolls there, through every room on the way ---------- */
  const span = () => walk.offsetHeight - stage.offsetHeight;
  const pinTop = () => parseFloat(getComputedStyle(stage).top) || 0; // the stage pins just under the bar
  const goal = () => clamp((pinTop() - walk.getBoundingClientRect().top) / unit, 0, total - 0.0001);
  function go(to) {
    const p = to.g.start + to.g.len * to.mid, y = scrollY + walk.getBoundingClientRect().top - pinTop() + p * unit;
    offY = offP = vel = 0;
    if (reduce.matches) { scrollTo(0, y); return; }
    const duration = clamp(1.4 + Math.abs(p - pos) * 0.55, 1.6, 5);
    if (window.lenis) window.lenis.scrollTo(y, { duration, easing: sine }); else scrollTo({ top: y, behavior: 'smooth' });
  }

  /* ---------- drag to look ---------- */
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !lookable()) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, t: performance.now(), touch: e.pointerType !== 'mouse' };
    vel = 0; cv.setPointerCapture(e.pointerId); walk.classList.add('dragging', 'looked');
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const k = fov / H, now = performance.now(), dx = e.clientX - drag.x;
    offY -= dx * k;
    if (!drag.touch) offP = clamp(offP + (e.clientY - drag.y) * k, ...pitchRange());
    vel = -dx * k / Math.max(now - drag.t, 1) * 16;
    drag.x = e.clientX; drag.y = e.clientY; drag.t = now; dirty = true;
  });
  const up = () => { drag = null; walk.classList.remove('dragging'); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', () => { vel = 0; up(); });
  cv.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
    if (!k || !lookable()) return;
    e.preventDefault(); walk.classList.add('looked');
    offY += k[0]; offP = clamp(offP + k[1], ...pitchRange()); dirty = true;
  });

  /* ---------- the loop ---------- */
  let running = false;
  function tick() {
    if (!running) return;
    const d = goal() - pos;
    if (Math.abs(d) > 0.0004) {
      dir = Math.sign(d);
      const step = reduce.matches || Math.abs(d) > 6 ? d : d * 0.14;
      pos += step; dirty = true;
      if (!drag) { const k = Math.exp(-Math.abs(step) * 5); offY *= k; offP *= k; } // walking on, the view comes back to the route
    }
    if (!drag && Math.abs(vel) > 0.01) { offY += vel; vel *= 0.92; dirty = true; }
    decode();
    if (dirty) { dirty = false; render(); }
    requestAnimationFrame(tick);
  }
  const io = new IntersectionObserver((es) => {
    const on = es[0].isIntersecting;
    if (on && !running) { running = true; dirty = true; load(cur).then(() => { load(spots[cur.i + 1]); load(spots[cur.i - 1]); }); pump(); requestAnimationFrame(tick); }
    if (!on) running = false;
  }, { rootMargin: '100% 0px' });

  addEventListener('resize', layout);
  setInterval(() => { if (running) pump(); }, 500); // a walk came nearer: fetch it next
  buildMap(); label(cur); buildSpots(); layout();
  io.observe(walk);
})();
