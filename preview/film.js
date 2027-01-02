// Plays each object's frames by scroll position, then hands over to the project's real screen.
(() => {
  const root = document.documentElement;
  // Where the last frame meets the app picture: [x, y in the picture], [x, y in the frame], picture width / frame width.
  const meet = {
    cam: [[481.25, 436.2], [.5, .5], 2.788],
    balls: [[654, 743], [.5, .787], 1.3],
    film: [[640, 400], [.5, .5], 1.16],
  };
  // On a phone the picture closes in on its telling part: x, y, width, height in the picture.
  const part = { cam: [231, 197, 500, 445], balls: [143, 90, 1000, 690], film: [0, 250, 760, 550] };
  // An object whose frames are not ready yet: one still, and the point the view moves in on.
  const focus = { cam: [.37, .42], balls: [.5, .62], film: [.67, .45] };
  const PLAY = .74, SWAP = .80, LAND = .90;
  const narrow = matchMedia('(max-width: 860px)'), small = narrow.matches;
  const dir = small ? 's' : 'l';
  const clamp = x => Math.min(1, Math.max(0, x));
  const ease = x => x * x * x * (x * (6 * x - 15) + 10);

  const acts = [...document.querySelectorAll('.act')].map(el => {
    const n = +el.dataset.n, canvas = el.querySelector('canvas');
    return { el, n, key: el.dataset.seq, still: 'still' in el.dataset, view: el.querySelector('.view'), canvas, ctx: canvas.getContext('2d', { alpha: false }),
      app: el.querySelector('.app'), say: el.querySelector('.say'), frames: new Array(n), ready: new Uint8Array(n), pos: -1, drawn: '', started: false };
  });

  const load = (a, i) => new Promise(done => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => im.decode().catch(() => {}).then(() => { a.ready[i] = 1; a.drawn = ''; wake(); done(); });
    im.onerror = done;
    im.src = `seq/${a.key}/${dir}/${String(i).padStart(3, '0')}.webp`;
    a.frames[i] = im;
  });
  // First a coarse set, so that there is something to show at any point, then the frames between.
  const start = async a => {
    if (a.started) return;
    a.started = true;
    if (a.still) {
      const im = new Image();
      im.onload = () => { a.photo = im; a.drawn = ''; wake(); };
      im.src = `img/${a.key}${small ? '-s' : ''}.webp`;
      return;
    }
    const order = [0, a.n - 1], seen = new Set(order);
    for (const step of [8, 4, 2, 1]) for (let i = 0; i < a.n; i += step) if (!seen.has(i)) { seen.add(i); order.push(i); }
    let k = 0;
    await Promise.all(Array.from({ length: 6 }, async () => { while (k < order.length) await load(a, order[k++]); }));
  };

  const nearest = (a, i) => {
    for (let d = 0; d < a.n; d++) {
      if (a.ready[i - d]) return i - d;
      if (a.ready[i + d]) return i + d;
    }
    return -1;
  };
  const moveIn = a => {
    const u = ease(clamp(a.pos / .9)), id = u.toFixed(4), im = a.photo;
    if (!im || id === a.drawn) return;
    const z = 1 + .5 * u, at = f => Math.min(1 - .5 / z, Math.max(.5 / z, .5 + (f - .5) * u)) - .5 / z;
    a.ctx.drawImage(im, at(focus[a.key][0]) * im.naturalWidth, at(focus[a.key][1]) * im.naturalHeight, im.naturalWidth / z, im.naturalHeight / z, 0, 0, a.canvas.width, a.canvas.height);
    a.drawn = id;
  };
  const paint = a => {
    if (a.still) moveIn(a); else play(a);
    settle(a);
  };
  const play = a => {
    const f = clamp(a.pos / PLAY) * (a.n - 1), i = Math.floor(f), b = f - i;
    const lo = nearest(a, i);
    if (lo >= 0) {
      const mix = lo === i && b > .04 && a.ready[i + 1];
      const id = lo + (mix ? '+' + b.toFixed(2) : '');
      if (id !== a.drawn) {
        const { ctx, canvas: c } = a;
        ctx.globalAlpha = 1;
        ctx.drawImage(a.frames[lo], 0, 0, c.width, c.height);
        if (mix) { ctx.globalAlpha = b; ctx.drawImage(a.frames[i + 1], 0, 0, c.width, c.height); }
        a.drawn = id;
      }
    }
  };
  const settle = a => {
    // The app picture starts exactly over the last frame, then settles to its full size.
    const w = a.view.clientWidth, h = a.view.clientHeight, fw = Math.max(w, h * 4 / 3), fh = fw * 3 / 4;
    const [[px, py], [qx, qy], k] = meet[a.key];
    const t = ease(clamp((a.pos - SWAP + .02) / (LAND - SWAP)));
    // beside the text on wide screens, above it on small ones
    const thin = narrow.matches, pad = thin ? w * .03 : 32;
    const left = thin ? pad : a.say.getBoundingClientRect().right - a.view.getBoundingClientRect().left + 48, room = w - left - pad;
    const [cx, cy, cw, ch] = thin ? part[a.key] : [0, 0, 1280, 800];
    const s1 = Math.min(room / cw, h * (thin ? .96 : .8) / ch), s0 = a.still ? s1 * .94 : k * fw / 1280, s = s0 * Math.pow(s1 / s0, t);
    const x1 = left + (room - cw * s) / 2 - cx * s, y1 = (h - ch * s) / 2 - cy * s + (thin ? 0 : 28);
    const x0 = a.still ? x1 : (w - fw) / 2 + qx * fw - px * s, y0 = a.still ? y1 : (h - fh) / 2 + qy * fh - py * s;
    const c = a.still ? 1 : t, zoom = 1280 * s / w, cut = (v, of) => `${(c * v / of * 100).toFixed(2)}%`;
    a.app.style.transform = `translate(${(x0 + (x1 - x0) * t).toFixed(1)}px,${(y0 + (y1 - y0) * t).toFixed(1)}px) scale(${zoom.toFixed(4)})`;
    a.app.style.clipPath = `inset(${cut(cy, 800)} ${cut(1280 - cx - cw, 1280)} ${cut(800 - cy - ch, 800)} ${cut(cx, 1280)} round ${(10 * t / zoom).toFixed(1)}px)`;
    const o = clamp((a.pos - PLAY) / (SWAP - PLAY));
    a.app.style.opacity = o;
    a.canvas.style.opacity = a.pos > SWAP ? 1 - t : 1;
  };

  let on = false, last = 0;
  const wake = () => { if (!on && root.classList.contains('cine')) { on = true; last = performance.now(); requestAnimationFrame(tick); } };
  const tick = now => {
    const dt = Math.min(50, now - last); last = now;
    let moving = false;
    for (const a of acts) {
      const r = a.el.getBoundingClientRect(), H = innerHeight;
      if (r.top < H * 2.5 && r.bottom > -H) start(a);
      if (r.top > H || r.bottom < 0) { a.pos = r.top > 0 ? 0 : 1; continue; }
      const goal = clamp(-r.top / (r.height - H));
      const d = goal - a.pos;
      a.pos = a.pos < 0 || Math.abs(d) < .0004 ? goal : a.pos + d * (1 - Math.exp(-dt / 90));
      if (a.pos !== goal) moving = true;
      paint(a);
    }
    if (moving) requestAnimationFrame(tick); else on = false;
  };
  for (const a of acts) { a.canvas.width = a.still ? (small ? 1080 : 1600) : small ? 800 : 1200; a.canvas.height = a.canvas.width * .75; }
  addEventListener('scroll', wake, { passive: true });
  addEventListener('resize', () => { for (const a of acts) a.drawn = ''; wake(); });
  addEventListener('hashchange', wake);
  new MutationObserver(wake).observe(root, { attributes: true, attributeFilter: ['class'] });
  wake();
})();
