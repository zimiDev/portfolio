// Scenes of rendered frames played by scroll position, both ways. Each ends on the project's real screen.
(() => {
  const root = document.documentElement, scenes = [];
  const PLAY = .78, SWAP = .815, LAND = .94;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = x => x * x * (3 - 2 * x);
  const numbers = t => t.split(',').map(Number);
  let on = false, last = 0, moved = 0;
  const wake = () => { if (!on && root.classList.contains('cine')) { on = true; last = 0; requestAnimationFrame(tick); } };

  class Scene {
    constructor(act) {
      const $ = s => act.querySelector(s);
      this.act = act; this.n = +act.dataset.n; this.dir = act.dataset.dir;
      // Where the last frame and the app's picture show the same thing: centre x, centre y, width, as fractions.
      this.inFrame = numbers(act.dataset.frame); this.inApp = numbers(act.dataset.app);
      this.cover = !('thin' in act.dataset);   // the picture hides the whole frame when it arrives
      this.stage = $('.stage'); this.canvas = $('canvas'); this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.app = $('.app'); this.intro = $('.intro'); this.say = $('.say'); this.still = $('.still');
      // Files are kept as they came; only the frames near the current one are held decoded.
      this.files = new Array(this.n); this.shots = new Map(); this.busy = new Set();
      this.at = 0; this.way = 1; this.pos = -1; this.drawn = '';
      this.top = +act.dataset.top || 1;        // where the object begins in the first frame, from the top
    }
    coarse(i) { return i % 12 === 0 || i === this.n - 1; }
    async load() {
      if (this.started) return;
      this.started = true;
      const { n } = this, order = [0];
      for (const step of [12, 6, 3, 1]) for (let i = 0; i < n; i += step) if (!order.includes(i)) order.push(i);
      let k = 0;
      const next = async () => {
        while (k < order.length) {
          const i = order[k++];
          try { const r = await fetch(`${this.dir}${String(i).padStart(3, '0')}.webp`); if (r.ok) { this.files[i] = await r.blob(); this.decode(); } } catch {}
        }
      };
      await Promise.all(Array.from({ length: 6 }, next));
    }
    decode() {
      if (!this.near) return;
      const { at, way, n } = this, c = Math.round(at), list = [c];
      for (let d = 1; d <= 12; d++) { list.push(c + d * way); if (d < 7) list.push(c - d * way); }
      for (let i = 0; i < n; i++) if (this.coarse(i)) list.push(i);
      for (const i of list) {
        if (this.busy.size >= 3) return;
        if (!(i >= 0 && i < n) || !this.files[i] || this.shots.has(i) || this.busy.has(i)) continue;
        this.busy.add(i);
        createImageBitmap(this.files[i]).then(b => { if (this.near) { this.shots.set(i, b); this.tidy(); wake(); } else b.close(); }, () => { this.files[i] = null; })
          .finally(() => { this.busy.delete(i); this.decode(); });
      }
    }
    tidy() {
      const far = [...this.shots.keys()].filter(i => !this.coarse(i)).sort((a, b) => Math.abs(b - this.at) - Math.abs(a - this.at));
      while (far.length > 20) { const i = far.shift(); this.shots.get(i).close(); this.shots.delete(i); }
    }
    leave() { this.near = false; for (const b of this.shots.values()) b.close(); this.shots.clear(); }
    draw(f) {
      const { shots, ctx, n } = this, i = Math.min(n - 1, Math.floor(f)), b = f - i;
      let lo = -1;
      for (let d = 0; d < n && lo < 0; d++) lo = shots.has(i - d) ? i - d : shots.has(i + d) ? i + d : -1;
      if (lo < 0) return;
      // Mostly whole frames, with a short blend between two of them.
      const mix = lo === i && shots.has(i + 1) ? ease(clamp((b - .2) / .6)) : 0, id = lo + ':' + mix.toFixed(2);
      if (id === this.drawn) return;
      this.drawn = id;
      ctx.globalAlpha = 1;
      ctx.drawImage(shots.get(mix === 1 ? i + 1 : lo), 0, 0);
      if (mix > 0 && mix < 1) { ctx.globalAlpha = mix; ctx.drawImage(shots.get(i + 1), 0, 0); }
    }
    paint(p) {
      const { canvas, stage, app, intro, say } = this, over = p >= SWAP;
      this.at = clamp(p / PLAY) * (this.n - 1);
      if (!over) this.draw(this.at);
      canvas.style.visibility = over || !this.drawn ? 'hidden' : 'visible';
      this.still.style.visibility = over || this.drawn ? 'hidden' : 'visible';
      fade(intro, 1 - clamp((p - .015) / .075), -p * 420);
      // On a short screen the object starts lower, clear of the text, and rises to its place as the text leaves.
      let down = 0;
      if (p < .2) {
        const h = canvas.offsetHeight, fh = Math.max(h, canvas.offsetWidth * 16 / 9), one = canvas.offsetWidth === stage.offsetWidth;
        down = one ? Math.max(0, intro.offsetHeight + 12 - (h - fh) / 2 - this.top * fh) * (1 - ease(p / .2)) : 0;
      }
      canvas.style.transform = this.still.style.transform = down ? `translateY(${down.toFixed(1)}px)` : '';
      const s = ease(clamp((p - .885) / .085));
      fade(say, s, (1 - s) * 26);
      // The app's picture starts exactly over the last frame and settles at its own place.
      const o = clamp((p - PLAY) / (SWAP - PLAY));
      app.style.opacity = o;
      if (!this.cover) canvas.style.opacity = 1 - o;
      if (!o) return;
      const c = canvas.getBoundingClientRect(), g = stage.getBoundingClientRect(), [fx, fy, fk] = this.inFrame, [ax, ay, ak] = this.inApp;
      const fw = Math.max(c.width, c.height * 9 / 16), fh = fw * 16 / 9, w = app.offsetWidth, h = app.offsetHeight, k = fk * fw / (ak * w);
      const x = c.left - g.left + (c.width - fw) / 2 + fx * fw - ax * w * k, y = c.top - g.top + (c.height - fh) / 2 + fy * fh - ay * h * k;
      const t = ease(clamp((p - SWAP) / (LAND - SWAP))), z = Math.pow(k, 1 - t), m = Math.abs(k - 1) < .01 ? t : (k - z) / (k - 1);
      app.style.transform = `translate(${((x - app.offsetLeft) * (1 - m)).toFixed(2)}px,${((y - app.offsetTop) * (1 - m)).toFixed(2)}px) scale(${z.toFixed(4)})`;
      app.style.borderRadius = `${(26 * m).toFixed(1)}px`;
    }
    tick(dt, rest) {
      const r = this.act.getBoundingClientRect(), H = this.stage.offsetHeight;
      if (!H) return false;
      const near = r.top < H * 1.5 && r.bottom > -H * .5;
      if (r.top < H * 2.5 && r.bottom > -H) this.load();
      if (near !== !!this.near) { if (near) this.near = true; else this.leave(); }
      let goal = clamp(-r.top / (r.height - H));
      if (r.top > H || r.bottom < 0) { this.pos = goal; this.drawn &&= ' '; if (near) { this.at = clamp(goal / PLAY) * (this.n - 1); this.decode(); this.paint(goal); } return false; }
      // At rest a scene stands on a whole frame, so that it is sharp.
      if (rest && goal < PLAY) goal = Math.round(goal / PLAY * (this.n - 1)) / (this.n - 1) * PLAY;
      const d = goal - this.pos;
      if (this.pos < 0 || Math.abs(d) < .0002) this.pos = goal;
      else { this.way = d > 0 ? 1 : -1; this.pos += clamp(d * (1 - Math.exp(-dt / 110)), -dt / 1100, dt / 1100); }
      this.paint(this.pos); this.decode();
      return this.pos !== goal;
    }
  }
  const fade = (el, o, y) => { el.style.opacity = o.toFixed(3); el.style.transform = `translateY(${y.toFixed(1)}px)`; el.style.pointerEvents = o > .5 ? 'auto' : 'none'; };

  const tick = now => {
    const dt = last ? clamp(now - last, 0, 50) : 16, rest = now - moved > 140; last = now;
    let more = !rest;
    for (const s of scenes) more = s.tick(dt, rest) || more;
    if (more) requestAnimationFrame(tick); else on = false;
  };
  for (const act of document.querySelectorAll('.act')) {
    const s = new Scene(act);
    scenes.push(s);
    // Keyboard: a link brings its part of the scene into view.
    s.say.addEventListener('focusin', () => { if (root.classList.contains('cine') && s.pos < .9) act.querySelector('.land').scrollIntoView(); });
    s.intro.addEventListener('focusin', () => { if (root.classList.contains('cine') && s.pos > .03) act.scrollIntoView(); });
  }
  addEventListener('scroll', () => { moved = performance.now(); wake(); }, { passive: true });
  addEventListener('resize', () => { for (const s of scenes) s.drawn &&= ' '; wake(); });
  addEventListener('hashchange', wake);
  new MutationObserver(wake).observe(root, { attributes: true, attributeFilter: ['class'] });
  wake();
})();
