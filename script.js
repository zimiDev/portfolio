'use strict';

document.documentElement.classList.add('js-ready');

const nav = document.querySelector('.site-nav');
const menu = document.querySelector('.menu-toggle');
function setMenu(open) {
  nav.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
}
menu.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
nav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => setMenu(false)));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    setMenu(false);
    menu.focus();
  }
});
document.addEventListener('click', event => {
  if (!nav.contains(event.target) && !menu.contains(event.target) && nav.classList.contains('open')) setMenu(false);
});
matchMedia('(max-width: 920px)').addEventListener('change', event => { if (!event.matches) setMenu(false); });

const filters = [...document.querySelectorAll('.filter')];
const projects = [...document.querySelectorAll('.project')];
filters.forEach(button => button.addEventListener('click', () => {
  filters.forEach(other => other.setAttribute('aria-pressed', String(button === other)));
  projects.forEach(project => {
    project.hidden = button.dataset.filter !== 'all' && !project.dataset.category.split(/\s+/).includes(button.dataset.filter);
  });
  const count = projects.filter(project => !project.hidden).length;
  document.getElementById('project-filter-status').textContent = count + (count === 1 ? ' project' : ' projects');
}));

const navLinks = [...nav.querySelectorAll('a')];
const navSections = navLinks.map(link => document.querySelector(link.hash));
function syncNavigation() {
  const header = document.querySelector('.site-header');
  if (header) header.classList.toggle('is-sticky', scrollY > 80);
  let current = null;
  for (const section of [...navSections].sort((a,b) => a.offsetTop - b.offsetTop)) {
    if (section.getBoundingClientRect().top <= Math.min(200, innerHeight * .35)) current = section.id;
  }
  if (scrollY > 80 && scrollY + innerHeight >= document.documentElement.scrollHeight - 4) current = navSections[navSections.length - 1].id;
  navLinks.forEach(link => {
    if (link.hash === '#' + current) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}
let frame = 0;
addEventListener('scroll', () => {
  if (!frame) frame = requestAnimationFrame(() => { syncNavigation(); frame = 0; });
}, { passive: true });
addEventListener('resize', syncNavigation, { passive: true });
syncNavigation();

(() => {
  const el = id => document.getElementById(id);
  const numeric = n => Number.isSafeInteger(n) && n >= 0;
  const format = n => n.toLocaleString('en-US');
  const put = (id, n) => { el(id).textContent = format(n); };
  const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent' });
  const saved = Object.fromEntries(['gh', 'lc'].map(key => [key, el(key + '-time').textContent.replace(/^Checked /, '')]));
  const refresh = el('stats-refresh');
  let busy = false, lastAttempt = 0;
  const state = (key, status, tag) => {
    el(key + '-state').dataset.state = status;
    el(key + '-state').textContent = tag;
    el(key + '-time').textContent = 'Checked ' + saved[key];
  };
  async function json(url, timeout = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: 'omit', cache: 'no-store' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }
  async function github() {
    const base = 'https://api.github.com/users/zimiDev';
    const user = await json(base);
    if (!numeric(user.public_repos) || !numeric(user.followers)) throw new Error('Invalid GitHub response');
    const repos = [];
    for (let page = 1; page <= Math.max(1, Math.ceil(user.public_repos / 100)); page++) {
      const batch = await json(base + '/repos?per_page=100&type=owner&page=' + page);
      if (!Array.isArray(batch) || batch.some(repo => !numeric(repo.stargazers_count) || !numeric(repo.forks_count))) throw new Error('Invalid repo data');
      repos.push(...batch);
      if (batch.length < 100) break;
    }
    put('gh-repos', user.public_repos);
    put('gh-followers', user.followers);
    put('gh-stars', repos.reduce((sum, repo) => sum + repo.stargazers_count, 0));
    put('gh-forks', repos.reduce((sum, repo) => sum + repo.forks_count, 0));
  }
  function normalizeLeet(data) {
    const total = data.totalSolved ?? data.solvedProblem;
    const nums = [total, data.easySolved, data.mediumSolved, data.hardSolved];
    if (nums.some(n => !numeric(n)) || total !== nums[1] + nums[2] + nums[3]) throw new Error('Invalid LeetCode data');
    const totals = [data.totalQuestions, data.totalEasy, data.totalMedium, data.totalHard];
    const complete = totals.every(numeric) && totals[0] === totals[1] + totals[2] + totals[3] && totals.every((n, i) => n >= nums[i]);
    return { nums, totals: complete ? totals : null, ranking: numeric(data.ranking) ? data.ranking : null };
  }
  async function leetcode() {
    // Same-origin validated data: do not call third-party APIs from visitors' browsers.
    const data = await json(new URL('data/leetcode.json', document.baseURI).href);
    if (typeof data.checkedAt !== 'string' || Number.isNaN(Date.parse(data.checkedAt))) {
      throw new Error('Invalid snapshot time');
    }
    const result = normalizeLeet(data);
    const checked = data.checkedAt;
    const source = 'Repository snapshot';
    const [total, easy, medium, hard] = result.nums;
    const pct = n => total ? 100 * n / total : 0;
    put('lc-total', total);
    el('lc-denominator').textContent = result.totals ? format(result.totals[0]) + ' available' : '';
    el('lc-ranking').textContent = result.ranking ? 'Global rank #' + format(result.ranking) : 'Solved by difficulty';
    for (const [i, id, n] of [[1, 'easy', easy], [2, 'medium', medium], [3, 'hard', hard]]) {
      el('lc-' + id).textContent = format(n) + (result.totals ? ' / ' + format(result.totals[i]) : '');
      el('lc-' + id + '-bar').style.width = (result.totals && result.totals[i] ? 100 * n / result.totals[i] : pct(n)) + '%';
    }
    el('lc-ring').style.background = total ? '' : '#e7ece7';
    el('lc-ring').style.setProperty('--easy', pct(easy) + '%');
    el('lc-ring').style.setProperty('--medium', pct(easy + medium) + '%');
    el('lc-source').textContent = source;
    return checked;
  }
  async function update(key, fn) {
    state(key, 'loading', 'Updating…');
    try {
      const checked = await fn();
      saved[key] = dateFormat.format(checked ? new Date(checked) : new Date()) + ' UZT';
      state(key, checked ? 'saved' : 'live', checked ? 'Synced snapshot' : 'Live fetched');
    } catch {
      state(key, 'error', key === 'lc' ? 'Saved · snapshot unavailable' : 'Saved · API unavailable');
    }
  }
  async function load() {
    if (busy || Date.now() - lastAttempt < 10000) return;
    busy = true;
    lastAttempt = Date.now();
    refresh.disabled = true;
    try {
      await Promise.all([update('gh', github), update('lc', leetcode)]);
    } finally {
      busy = false;
      setTimeout(() => { refresh.disabled = false; }, Math.max(0, 10000 - (Date.now() - lastAttempt)));
    }
  }
  refresh.addEventListener('click', load);
  setInterval(() => { if (!document.hidden) load(); }, 300000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastAttempt >= 300000) load();
  });
  load();
})();

// One point field that rearranges itself into a diagram of the project on screen.
// Purely decorative: skipped for reduced motion or when WebGL is missing.
(() => {
  const canvas = document.getElementById('scene-canvas');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  if (!canvas || reduced.matches || !('IntersectionObserver' in window)) return;
  const gl = canvas.getContext('webgl', { antialias: false, alpha: true, powerPreference: 'low-power' });
  if (!gl) return;
  const small = matchMedia('(max-width: 920px)');
  const N = small.matches ? 1800 : 4200;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const jit = a => (rnd() - .5) * a;
  const line = (a, b, t, j = .012) => [a[0] + (b[0] - a[0]) * t + jit(j), a[1] + (b[1] - a[1]) * t + jit(j), a[2] + (b[2] - a[2]) * t + jit(j)];
  const box = (x, y, w, h, z) => {
    const p = rnd() * 2 * (w + h);
    if (p < w) return [x + p, y, z];
    if (p < w + h) return [x + w, y + p - w, z];
    if (p < 2 * w + h) return [x + p - w - h, y + h, z];
    return [x, y + p - 2 * w - h, z];
  };
  const ball = (c, r) => {
    const a = rnd() * 6.283, u = rnd() * 2 - 1, k = Math.sqrt(1 - u * u) * r;
    return [c[0] + k * Math.cos(a), c[1] + u * r, c[2] + k * Math.sin(a)];
  };
  // Each shape returns [x, y, z, highlight].
  const shapes = {
    detect() {
      const boxes = [[-.85, -.6, .6, 1.25, .15], [-.05, -.35, .95, .7, -.1], [.3, .45, .45, .35, .25]];
      const r = rnd();
      if (r < .2) return [jit(2), jit(1.8), -.45, 0];
      const b = boxes[r < .55 ? 0 : r < .85 ? 1 : 2];
      return [...box(...b), 1];
    },
    agents() {
      const hubs = [[-.6, .45, 0], [.55, .55, -.2], [.05, 0, .25], [-.5, -.55, -.15], [.6, -.45, .1]];
      const i = Math.floor(rnd() * 5);
      if (rnd() < .2) return [...line(hubs[i], hubs[(i + 1 + Math.floor(rnd() * 3)) % 5], rnd()), 0];
      return [...ball(hubs[i], .1 + rnd() * .14), i === 2 ? 1 : 0];
    },
    table() {
      const col = Math.floor(rnd() * 5), row = Math.floor(rnd() * 9);
      return [-.9 + col * .37 + rnd() * .28, .76 - row * .19 + jit(.05), jit(.04), row === 0 || row === 4 ? 1 : 0];
    },
    queue() {
      const r = rnd(), lane = Math.floor(rnd() * 5) - 2;
      if (r < .4) { const t = rnd(); return [-.95 + t * .75, lane * .3 * (1 - t * t * .8) + jit(.03), jit(.3), 0]; }
      if (r < .75) return [-.2 + Math.floor(rnd() * 6) * .1 + jit(.055), jit(.16), jit(.16), 1];
      return [...ball([.7, 0, 0], .25), 0];
    },
    timeline() {
      if (rnd() < .1) return [.18 + jit(.012), jit(1.7), .12, 1];
      const track = Math.floor(rnd() * 4), clips = [[-.95, .7], [-.15, .45], [.42, .5]];
      const [x, w] = clips[Math.floor(rnd() * 3)];
      return [...box(x + (track % 2) * .08, .48 - track * .34, w - .05, .2, 0), track === 1 ? 1 : 0];
    },
    graph() {
      const depth = Math.floor(rnd() * 4), i = Math.floor(rnd() * 2 ** depth);
      const at = (d, n) => [-.95 + 1.9 * (n + .5) / 2 ** d, .7 - d * .46, ((n % 2) - .5) * .3];
      if (depth && rnd() < .4) return [...line(at(depth, i), at(depth - 1, i >> 1), rnd()), 0];
      return [...ball(at(depth, i), .075), i === 0 ? 1 : 0];
    },
    snap() {
      const r = rnd();
      if (r < .58) {
        const [x, y, z] = box(-.85, -.58, 1.05, 1.16, 0);
        return [x + jit(.025), y + jit(.025), z + jit(.035), 0];
      }
      const t = rnd();
      return [.15 + t * .95 + jit(.08), jit(.3 + t * 1.15), jit(.15 + t * .5), 1];
    },
    classify() {
      const r = rnd();
      if (r < .14) { const t = rnd() * 1.7 - .85; return [t * .45 + jit(.012), t, jit(.5), 0]; }
      const left = r < .57;
      return [...ball(left ? [-.55, .22, 0] : [.55, -.22, 0], .12 + .3 * Math.sqrt(rnd())), left ? 1 : 0];
    }
  };
  const cache = {};
  const points = name => cache[name] || (cache[name] = (() => {
    seed = 7 + name.length * 131;
    const data = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) data.set(shapes[name](), i * 4);
    return data;
  })());

  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `
    attribute vec4 a, b; attribute float s;
    uniform float t, time, size; uniform vec2 scale;
    varying float hot; varying float depth;
    void main() {
      float k = clamp(t * 1.5 - s * .5, 0., 1.);
      k = k * k * (3. - 2. * k);
      vec3 p = mix(a.xyz, b.xyz, k);
      p.z += sin(k * 3.1416) * (s - .5) * 1.2;
      p.y += sin(time * .9 + s * 40.) * .008;
      float r = sin(time * .35) * .38, c = cos(r), n = sin(r);
      p = vec3(p.x * c + p.z * n, p.y, p.z * c - p.x * n);
      float persp = 3. / (3. - p.z);
      gl_Position = vec4(p.xy * scale * persp, 0., 1.);
      gl_PointSize = size * persp * (.6 + s * .8);
      hot = mix(a.w, b.w, k); depth = persp;
    }`));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `
    precision mediump float; varying float hot; varying float depth;
    void main() {
      float d = length(gl_PointCoord - .5);
      if (d > .5) discard;
      vec3 color = mix(vec3(.62, .52, .51), vec3(1., .27, .29), hot);
      gl_FragColor = vec4(color, (1. - smoothstep(.3, .5, d)) * clamp(depth - .15, .3, 1.));
    }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  const attribute = (name, size, data) => {
    const buffer = gl.createBuffer(), location = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    return value => { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, value); };
  };
  const seeds = Float32Array.from({ length: N }, rnd);
  let from = points('detect'), to = from, current = 'detect', start = 0;
  const setFrom = attribute('a', 4, from), setTo = attribute('b', 4, to);
  attribute('s', 1, seeds);
  const uniform = name => gl.getUniformLocation(program, name);
  const uT = uniform('t'), uTime = uniform('time'), uSize = uniform('size'), uScale = uniform('scale');
  document.documentElement.classList.add('has-gl');

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 1.75);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const fit = Math.min(w, h * 1.1) * .55;
    gl.uniform2f(uScale, 2 * fit / (w || 1), 2 * fit / (h || 1));
    gl.uniform1f(uSize, dpr * (small.matches ? 2.4 : 3.4));
  }
  new ResizeObserver(resize).observe(canvas);

  const progress = now => Math.min(1, (now - start) / 1100);
  function show(name) {
    if (name === current) return;
    // Freeze the in-between pose so a fast scroll never jumps.
    const k = progress(performance.now()), mixed = new Float32Array(N * 4);
    for (let i = 0; i < N * 4; i++) {
      let e = Math.max(0, Math.min(1, k * 1.5 - seeds[i >> 2] * .5));
      e = e * e * (3 - 2 * e);
      mixed[i] = from[i] + (to[i] - from[i]) * e;
    }
    from = mixed; to = points(name); current = name; start = performance.now();
    setFrom(from); setTo(to);
  }
  let observer;
  function observe() {
    observer?.disconnect();
    observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) show(entry.target.dataset.shape);
    }), { rootMargin: '-50% 0px -49% 0px' });
    projects.forEach(project => observer.observe(project));
  }
  observe();

  let visible = false, raf = 0;
  function draw(now) {
    gl.uniform1f(uT, progress(now));
    gl.uniform1f(uTime, now / 1000);
    gl.drawArrays(gl.POINTS, 0, N);
    raf = visible && !document.hidden && !reduced.matches ? requestAnimationFrame(draw) : 0;
  }
  const wake = () => { if (!raf && visible && !document.hidden && !reduced.matches) raf = requestAnimationFrame(draw); };
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(canvas);
  document.addEventListener('visibilitychange', wake);
  reduced.addEventListener('change', () => {
    document.documentElement.classList.toggle('has-gl', !reduced.matches);
    wake();
  });
})();
