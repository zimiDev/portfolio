// Real-time Chrome DevTools Protocol over its local debugging pipe.
// No third-party browser packages or remote resources are needed.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const [chrome, url] = process.argv.slice(2);
const WIDTHS = [320, 360, 390, 412, 768, 1024, 1366];
const profile = await mkdtemp(join(tmpdir(), 'portfolio-browser-'));
const browser = spawn(chrome, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
  '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
  '--remote-debugging-pipe', '--user-data-dir=' + profile, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });

const requests = new Map();
const errors = new Map();
let sequence = 0, buffer = '', stderr = '';
browser.stderr.setEncoding('utf8').on('data', chunk => {
  stderr = (stderr + chunk).slice(-4000);
});
function rejectPending(error) {
  for (const entry of requests.values()) {
    clearTimeout(entry.timer);
    entry.reject(error);
  }
  requests.clear();
}
browser.on('error', rejectPending);
browser.on('exit', (code, signal) => rejectPending(
  new Error(`Chrome exited (${signal ?? code}): ${stderr}`),
));
browser.stdio[3].on('error', rejectPending);
browser.stdio[4].on('error', rejectPending);
browser.stdio[4].setEncoding('utf8').on('data', chunk => {
  buffer += chunk;
  for (let end; (end = buffer.indexOf('\0')) !== -1;) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (message.id !== undefined) {
      const entry = requests.get(message.id);
      if (!entry) continue;
      requests.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
      else entry.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.get(message.sessionId)?.push(
        message.params.exceptionDetails.exception?.description ??
        message.params.exceptionDetails.text,
      );
    }
  }
});
function command(method, params = {}, sessionId, timeout = 15000) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      requests.delete(id);
      reject(new Error(`Timed out waiting for Chrome: ${method}`));
    }, timeout);
    requests.set(id, { resolve, reject, timer });
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
}
async function evaluate(session, expression, timeout = 15000) {
  const response = await command('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  }, session, timeout);
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description ??
      response.exceptionDetails.text);
  }
  return response.result.value;
}
async function ready(session) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      if (await evaluate(session,
        `location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && document.documentElement.classList.contains('js-ready')`)) return;
    } catch (error) {
      if (!/execution context|Cannot find context/i.test(String(error))) throw error;
    }
    await sleep(50);
  }
  throw new Error('Page did not finish loading and initialize JavaScript');
}
async function click(session, selector) {
  const point = await evaluate(session, `(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    element.scrollIntoView({block:'center', inline:'center', behavior:'instant'});
    const {x,y,width,height} = element.getBoundingClientRect();
    return {x:x+width/2,y:y+height/2};
  })()`);
  await command('Input.dispatchMouseEvent', {
    type: 'mousePressed', ...point, button: 'left', clickCount: 1,
  }, session);
  await command('Input.dispatchMouseEvent', {
    type: 'mouseReleased', ...point, button: 'left', clickCount: 1,
  }, session);
}
async function test(width) {
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
  let session;
  try {
    ({ sessionId: session } = await command('Target.attachToTarget', {
      targetId, flatten: true,
    }));
    errors.set(session, []);
    await command('Runtime.enable', {}, session);
    await command('Page.enable', {}, session);
    await command('Emulation.setDeviceMetricsOverride', {
      width, height: 1000, deviceScaleFactor: 1, mobile: width <= 768,
    }, session);
    const navigation = await command('Page.navigate', { url }, session);
    if (navigation.errorText) throw new Error(navigation.errorText);
    await ready(session);
    const snapshot = await evaluate(session, `(async () => {
      const deadline = Date.now() + 5000;
      while (document.querySelector('#lc-state').textContent === 'Updating…' && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      const data = await (await fetch('data/leetcode.json')).json();
      const read = id => document.querySelector('#lc-' + id).textContent.replace(/,/g, '');
      return {
        valid: document.querySelector('#lc-state').textContent === 'Synced snapshot' &&
          document.querySelector('#lc-source').textContent === 'Repository snapshot' &&
          read('total') === String(data.solvedProblem) &&
          read('easy') === String(data.easySolved) &&
          read('medium') === String(data.mediumSolved) &&
          read('hard') === String(data.hardSolved),
        externalRequests: performance.getEntriesByType('resource').filter(entry =>
          /leetcode-api|alfa-leetcode/i.test(entry.name)).length,
      };
    })()`);
    const imageResults = await evaluate(session, `Promise.race([
      Promise.all([...document.images].map(async image => {
        image.loading = 'eager';
        try { await image.decode(); } catch {}
        return { src: image.getAttribute('src'), loaded: image.complete && image.naturalWidth > 0 };
      })),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Image readiness timeout')), 15000)),
    ])`, 20000);
    const filterResults = {};
    for (const filter of ['ai', 'software', 'all']) {
      await click(session, '[data-filter="' + filter + '"]');
      filterResults[filter] = await evaluate(session, `(() => {
        const filter = ${JSON.stringify(filter)};
        const cards = [...document.querySelectorAll('.project')];
        const visible = cards.filter(card => !card.hidden);
        const expected = cards.filter(card => filter === 'all' ||
          card.dataset.category.split(/\\s+/).includes(filter));
        return visible.length === expected.length &&
          visible.every(card => expected.includes(card)) &&
          (filter === 'all' || (expected.length > 0 && expected.length < cards.length)) &&
          document.querySelector('[data-filter="' + filter + '"]').getAttribute('aria-pressed') === 'true';
      })()`);
    }
    let nav = true;
    if (await evaluate(session, "getComputedStyle(document.querySelector('.menu-toggle')).display !== 'none'")) {
      await click(session, '.menu-toggle');
      nav = await evaluate(session, "document.querySelector('.menu-toggle').getAttribute('aria-expanded') === 'true'");
      await command('Input.dispatchKeyEvent', {
        type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }, session);
      await command('Input.dispatchKeyEvent', {
        type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      }, session);
      nav = nav && await evaluate(session, "document.querySelector('.menu-toggle').getAttribute('aria-expanded') === 'false'");
    }
    const layout = await evaluate(session, `({
      viewport: innerWidth,
      overflow: document.documentElement.scrollWidth > ${width} + 1,
      projects: document.querySelectorAll('.project').length,
    })`);
    const images = imageResults.length > 0 && imageResults.every(image => image.loaded);
    const filters = Object.values(filterResults).every(Boolean);
    const pageErrors = errors.get(session);
    return {
      width, ...layout, images,
      brokenImages: imageResults.filter(image => !image.loaded).map(image => image.src),
      filters, filterResults, nav, pageErrors, snapshot,
      pass: layout.viewport === width && !layout.overflow &&
        layout.projects === 8 && images && filters && nav && pageErrors.length === 0 &&
        snapshot.valid && snapshot.externalRequests === 0,
    };
  } finally {
    if (session) errors.delete(session);
    await command('Target.closeTarget', {targetId});
  }
}

try {
  await command('Browser.getVersion');
  const results = [];
  for (const width of WIDTHS) {
    let result;
    try { result = await test(width); }
    catch (error) { result = { width, pass: false, error: String(error) }; }
    results.push(result);
    console.log(JSON.stringify(result));
  }
  if (results.length !== WIDTHS.length || !results.every(result => result.pass)) {
    throw new Error('Responsive verification failed');
  }
  console.log('All seven offline viewport checks passed.');
} finally {
  if (browser.exitCode === null && browser.signalCode === null) {
    try { await command('Browser.close', {}, undefined, 3000); } catch {}
  }
  if (browser.exitCode === null && browser.signalCode === null) browser.kill('SIGTERM');
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
