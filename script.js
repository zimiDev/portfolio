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
  const saved = { gh: '29 Dec 2026, 09:54 UZT', lc: '29 Dec 2026, 09:54 UZT' };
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
    const sources = [
      ['https://leetcode-api-faisalshohag.vercel.app/zimidev', 'LeetCode Stats API'],
      ['https://alfa-leetcode-api.onrender.com/zimidev/solved', 'Alfa LeetCode API']
    ];
    let result, checked = null, source;
    for (const [url, label] of sources) {
      try { result = normalizeLeet(await json(url)); source = label; break; }
      catch { /* Try the other public provider before falling back. */ }
    }
    if (!result) {
      const data = await json(new URL('data/leetcode.json', document.baseURI).href);
      if (!data.checkedAt || Number.isNaN(Date.parse(data.checkedAt))) throw new Error('Invalid snapshot time');
      result = normalizeLeet(data);
      checked = data.checkedAt;
      source = 'Repository snapshot';
    }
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
      state(key, 'error', 'Saved · API unavailable');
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
