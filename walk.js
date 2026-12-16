/* Walk the residence: one 360° photograph per spot, drawn on a WebGL canvas.
   Drag to look around; tap a doorway (or a room below, or a dot on the plan)
   to walk there: the camera turns to the doorway, pushes in, and the next room
   fades up around you. Scrolling through the pinned section walks the same
   route in order. The plan in the corner shows where you stand and which way
   you face. */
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
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const wrap = (d) => ((d + 540) % 360) - 180; // to -180..180

  /* ---------- view state ---------- */
  let cur = spots[0], yaw = cur.start, pitch = 0, drift = 0, vfov = 65, aspect = 1;
  let W = 1, H = 1, dirty = true, anim = null, vel = 0;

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
  // phones get the 2560-wide panoramas, everything else the 3840 ones
  const big = () => gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 4096 && Math.min(innerWidth, innerHeight) >= 600;

  function load(s) {
    if (!gl) return Promise.resolve();
    if (tex[s.id]) return Promise.resolve(tex[s.id]);
    if (loading[s.id]) return loading[s.id];
    loading[s.id] = new Promise((res) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        // a page opened from disk cannot hand its own pictures to WebGL: show the stills instead
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); } catch { walk.classList.add('flat'); res(null); return; }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        tex[s.id] = t; dirty = true; res(t);
      };
      img.onerror = () => res(null);
      img.src = `assets/pano/${s.id}${big() ? '' : '-m'}.webp`;
    });
    return loading[s.id];
  }
  // the rooms next door load while you look around this one
  const preloadNear = (s) => s.links.forEach((l) => load(byId[l.to]));

  /* ---------- layout ---------- */
  function layout() {
    const r = cv.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    W = r.width || 1; H = r.height || 1; aspect = W / H;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    if (gl) gl.viewport(0, 0, cv.width, cv.height);
    // about 108° across on a wide screen, never more than 88° tall on a phone
    vfov = clamp(2 * Math.atan(Math.tan(54 * RAD) / aspect) / RAD, 55, 88);
    dirty = true;
  }
  const pitchRange = () => [-82 + vfov / 2, 72 - vfov / 2];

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
      b.addEventListener('click', () => go(to, l.yaw));
      layer.append(b);
    });
  }
  function placeSpots() {
    const vy = yaw + drift;
    [...layer.children].forEach((b, i) => {
      const l = cur.links[i], q = project(l.yaw, l.pitch, vy, pitch, vfov);
      const show = q && !anim && q.x > -40 && q.x < W + 40;
      b.classList.toggle('off', !show);
      b.tabIndex = show ? 0 : -1;
      if (q) b.style.transform = `translate3d(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px, 0)`;
    });
  }

  /* ---------- the plan in the corner ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.append(e); return e; };
  let cone, dots = {};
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
  }
  function placeCone() {
    const s = anim ? anim.to : cur;
    const b = (s.north + yaw + drift) * RAD, half = Math.atan(Math.tan(vfov * RAD / 2) * aspect), r = 34;
    const p = (a) => `${(s.x + Math.sin(a) * r).toFixed(1)} ${(s.y - Math.cos(a) * r).toFixed(1)}`;
    cone.setAttribute('d', `M${s.x} ${s.y} L${p(b - half)} A${r} ${r} 0 0 1 ${p(b + half)} Z`);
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

  /* ---------- walking ---------- */
  async function go(to, doorYaw, fromScroll) {
    if (to === cur && !anim) return;
    if (anim) finish();
    if (!fromScroll) syncScroll(to);
    const from = cur, vy = yaw + drift;
    walk.classList.add('busy');
    await load(to);
    walk.classList.remove('busy');
    const toward = doorYaw != null ? doorYaw : vy;
    anim = { from, to, t0: performance.now(), dur: reduce.matches ? 320 : 1250, y0: vy, y1: vy + wrap(toward - vy), p0: pitch };
    cur = to; yaw = to.start - drift; pitch = 0; vel = 0;
    label(to); buildSpots(); dirty = true;
    preloadNear(to);
  }
  function finish() { anim = null; dirty = true; }

  function render(now) {
    if (anim) {
      const k = clamp((now - anim.t0) / anim.dur, 0, 1), still = reduce.matches;
      const turn = ease(clamp(k * 1.5, 0, 1));
      const fade = smooth(0.32, 0.9, k);
      gl && gl.clear(gl.COLOR_BUFFER_BIT);
      if (gl) {
        draw(anim.from, still ? anim.y0 : lerp(anim.y0, anim.y1, turn), still ? anim.p0 : lerp(anim.p0, 0, turn), still ? vfov : vfov * (1 - 0.32 * ease(k)), 1);
        draw(anim.to, yaw + drift, pitch, still ? vfov : vfov * (1 + 0.22 * (1 - ease(k))), fade);
      }
      if (k >= 1) finish();
    } else if (gl) {
      draw(cur, yaw + drift, pitch, vfov, 1);
    }
    placeSpots(); placeCone();
  }

  /* ---------- drag to look ---------- */
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, t: performance.now(), touch: e.pointerType !== 'mouse' };
    vel = 0; cv.setPointerCapture(e.pointerId); walk.classList.add('dragging', 'looked');
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const k = vfov / H, now = performance.now(), dx = e.clientX - drag.x;
    yaw -= dx * k;
    if (!drag.touch) pitch = clamp(pitch + (e.clientY - drag.y) * k, ...pitchRange());
    vel = -dx * k / Math.max(now - drag.t, 1) * 16;
    drag.x = e.clientX; drag.y = e.clientY; drag.t = now; dirty = true;
  });
  const up = () => { drag = null; walk.classList.remove('dragging'); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', () => { vel = 0; up(); });
  cv.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
    if (!k) return;
    e.preventDefault(); walk.classList.add('looked');
    yaw += k[0]; pitch = clamp(pitch + k[1], ...pitchRange()); dirty = true;
  });

  /* ---------- scrolling walks the route ---------- */
  let lastIdx = 0;
  const span = () => walk.offsetHeight - stage.offsetHeight;
  const pinTop = () => parseFloat(getComputedStyle(stage).top) || 0; // the stage pins just under the bar
  function scrollState() {
    const r = walk.getBoundingClientRect(), s = span();
    const p = s > 0 ? clamp((pinTop() - r.top) / s, 0, 0.9999) : 0, n = spots.length;
    return { idx: Math.floor(p * n), t: p * n - Math.floor(p * n) };
  }
  function syncScroll(to) {
    // the stage is pinned, so moving the page to this room's stretch changes nothing on screen
    const r = walk.getBoundingClientRect(), s = span(), top = r.top - pinTop();
    if (top > 0 || -top > s) return; // only while pinned
    lastIdx = to.i;
    const y = scrollY + top + ((to.i + 0.5) / spots.length) * s;
    if (window.lenis) window.lenis.scrollTo(y, { immediate: true, force: true }); else scrollTo(0, y);
  }

  /* ---------- the loop ---------- */
  let running = false;
  function tick(now) {
    if (!running) return;
    const st = scrollState();
    if (st.idx !== lastIdx) { lastIdx = st.idx; go(spots[st.idx], undefined, true); }
    const d = reduce.matches ? 0 : (st.t - 0.5) * 22;
    if (Math.abs(d - drift) > 0.01) { drift += (d - drift) * 0.12; dirty = true; }
    if (!drag && Math.abs(vel) > 0.01) { yaw += vel; vel *= 0.92; dirty = true; }
    if (dirty || anim) { dirty = false; render(now); }
    requestAnimationFrame(tick);
  }
  const io = new IntersectionObserver((es) => {
    const on = es[0].isIntersecting;
    if (on && !running) { running = true; load(cur).then(() => preloadNear(cur)); requestAnimationFrame(tick); }
    if (!on) running = false;
  }, { rootMargin: '50% 0px' });

  addEventListener('resize', layout);
  buildMap(); label(cur); buildSpots(); layout();
  io.observe(walk);
})();
