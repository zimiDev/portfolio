// The opening scene: rendered frames played by scroll position, both ways, then the project's real screen.
(() => {
  const root = document.documentElement, act = document.querySelector('.act');
  const N = +act.dataset.n, DIR = act.dataset.dir;
  // Where the photo sits: in the last frame, and in the app's picture (fractions of width and height).
  const FRAME = { x: .5, y: .5, w: .9865 }, APP = { x: 575.5 / 1151, y: 1090.5 / 2026, w: 1013 / 1151 };
  const PLAY = .78, SWAP = .815, LAND = .94;
  const $ = s => act.querySelector(s);
  const stage = $('.stage'), canvas = $('canvas'), ctx = canvas.getContext('2d', { alpha: false });
  const app = $('.app'), intro = $('.intro'), say = $('.say'), still = $('.still');
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = x => x * x * (3 - 2 * x);

  // Files are kept as they came; only the frames near the current one are held decoded.
  const files = new Array(N), shots = new Map(), busy = new Set(), KEEP = 26;
  let started = false, at = 0, way = 1;
  const wanted = () => {
    const c = Math.round(at), list = [];
    for (let d = 0; d <= 12; d++) { list.push(c + d * way); if (d && d < 7) list.push(c - d * way); }
    return list.filter(i => i >= 0 && i < N && files[i]);
  };
  const decode = () => {
    for (const i of wanted()) {
      if (busy.size >= 3) return;
      if (shots.has(i) || busy.has(i)) continue;
      busy.add(i);
      createImageBitmap(files[i]).then(b => { shots.set(i, b); tidy(); wake(); }, () => { files[i] = null; }).finally(() => { busy.delete(i); decode(); });
    }
  };
  const tidy = () => {
    if (shots.size <= KEEP) return;
    const far = [...shots.keys()].filter(i => i % 12 && i !== N - 1).sort((a, b) => Math.abs(b - at) - Math.abs(a - at));
    while (shots.size > KEEP && far.length) { const i = far.shift(); shots.get(i).close(); shots.delete(i); }
  };
  const load = async () => {
    if (started) return;
    started = true;
    const order = [0];
    for (const step of [12, 6, 3, 1]) for (let i = 0; i < N; i += step) if (!order.includes(i)) order.push(i);
    let k = 0;
    const next = async () => {
      while (k < order.length) {
        const i = order[k++];
        try {
          const r = await fetch(`${DIR}${String(i).padStart(3, '0')}.webp`);
          if (r.ok) { files[i] = await r.blob(); if (i % 12 === 0) createImageBitmap(files[i]).then(b => { if (shots.has(i)) b.close(); else shots.set(i, b); wake(); }); decode(); }
        } catch {}
      }
    };
    await Promise.all(Array.from({ length: 6 }, next));
  };

  let drawn = '';
  const draw = f => {
    const i = Math.min(N - 1, Math.floor(f)), b = f - i;
    let lo = -1;
    for (let d = 0; d < N && lo < 0; d++) lo = shots.has(i - d) ? i - d : shots.has(i + d) ? i + d : -1;
    if (lo < 0) return;
    // Mostly whole frames, with a short blend between two of them.
    const mix = lo === i && shots.has(i + 1) ? ease(clamp((b - .2) / .6)) : 0;
    const id = lo + ':' + mix.toFixed(2);
    if (id === drawn) return;
    drawn = id;
    ctx.globalAlpha = 1;
    ctx.drawImage(shots.get(mix === 1 ? i + 1 : lo), 0, 0);
    if (mix > 0 && mix < 1) { ctx.globalAlpha = mix; ctx.drawImage(shots.get(i + 1), 0, 0); }
  };

  const fade = (el, o, y) => { el.style.opacity = o.toFixed(3); el.style.transform = `translateY(${y.toFixed(1)}px)`; el.style.pointerEvents = o > .5 ? 'auto' : 'none'; };
  const paint = p => {
    const over = p >= SWAP;
    at = clamp(p / PLAY) * (N - 1);
    if (!over) draw(at);
    canvas.style.visibility = over ? 'hidden' : 'visible';
    fade(intro, 1 - clamp((p - .015) / .075), -p * 420);
    const s = ease(clamp((p - .885) / .085));
    fade(say, s, (1 - s) * 26);
    // The app's picture starts with its photo exactly over the last frame and settles at its own place.
    const o = clamp((p - PLAY) / (SWAP - PLAY));
    app.style.opacity = o;
    if (o) {
      const c = canvas.getBoundingClientRect(), g = stage.getBoundingClientRect();
      const fw = Math.max(c.width, c.height * 9 / 16), fh = fw * 16 / 9;
      const w = app.offsetWidth, h = app.offsetHeight, k = FRAME.w * fw / (APP.w * w);
      const x = c.left - g.left + (c.width - fw) / 2 + FRAME.x * fw - APP.x * w * k, y = c.top - g.top + (c.height - fh) / 2 + FRAME.y * fh - APP.y * h * k;
      const t = ease(clamp((p - SWAP) / (LAND - SWAP))), z = Math.pow(k, 1 - t), m = k === 1 ? t : (k - z) / (k - 1);
      app.style.transform = `translate(${((x - app.offsetLeft) * (1 - m)).toFixed(2)}px,${((y - app.offsetTop) * (1 - m)).toFixed(2)}px) scale(${z.toFixed(4)})`;
      app.style.borderRadius = `${(26 * m).toFixed(1)}px`;
    }
  };

  let pos = -1, on = false, last = 0, moved = 0;
  const wake = () => { if (!on && root.classList.contains('cine')) { on = true; last = performance.now(); requestAnimationFrame(tick); } };
  const tick = now => {
    const dt = Math.min(50, now - last); last = now;
    const r = act.getBoundingClientRect(), H = stage.offsetHeight;
    if (!H) { on = false; return; }
    if (r.top < H * 2 && r.bottom > -H) load();
    let goal = clamp(-r.top / (r.height - H));
    // At rest the scene stands on a whole frame, so that it is sharp.
    const rest = now - moved > 140;
    if (rest && goal < PLAY) goal = Math.round(goal / PLAY * (N - 1)) / (N - 1) * PLAY;
    const d = goal - pos;
    if (pos < 0 || Math.abs(d) < .0002) pos = goal;
    else { way = d > 0 ? 1 : -1; pos += clamp(d * (1 - Math.exp(-dt / 110)), -dt / 1100, dt / 1100); }
    paint(pos); decode();
    if (pos !== goal || !rest) requestAnimationFrame(tick); else on = false;
  };
  addEventListener('scroll', () => { moved = performance.now(); wake(); }, { passive: true });
  addEventListener('resize', () => { drawn = ''; wake(); });
  addEventListener('hashchange', wake);
  new MutationObserver(wake).observe(root, { attributes: true, attributeFilter: ['class'] });
  // Keyboard: a link of the project brings its part of the scene into view.
  say.addEventListener('focusin', () => { if (root.classList.contains('cine') && pos < .9) document.getElementById('work').scrollIntoView(); });
  intro.addEventListener('focusin', () => { if (root.classList.contains('cine') && pos > .03) scrollTo(0, 0); });
  app.decode?.().catch(() => {});
  wake();
})();
