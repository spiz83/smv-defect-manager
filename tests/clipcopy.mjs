// 📋 Copy to clipboard (Spiro 2026-12-04):
//   - a SUBJECT line leads the copied text: "Defect Report - <Contractor/Trade>
//     - <Address>", so it drops straight into an email;
//   - after copying, it OFFERS to mark the copied OPEN defects as "Booked in"
//     (Open → Pending), asking first and leaving Pending/Completed alone;
//   - the supplier SEARCH label shows the relevant trade word ("Costas Plumbing
//     — Plumber"), not the first raw CH line item ("… — Sewer & Water Supply
//     Costs").
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const __here = dirname(fileURLToPath(import.meta.url));
const REPO = join(__here, '..');
const ROOT = REPO, PORT = 8181;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0], f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('x'); }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  r.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const SEED = {
  addresses: [
    { id: 1, lot: '5', street: 'Lot 5, 22 Skylark Road', streetName: 'Skylark Road', lotNo: 5, suburb: 'GREENVALE', propertyNumber: '306628', active: true },
  ],
  contractors: [
    // A real trade placeholder — so friendlyTradeOf has a known word to find.
    { id: 1, name: 'Plumber', isTradePlaceholder: true, isActive: true, trades: 'Plumber' },
    // The real sub: its FIRST trade is "Sewer & Water Supply Costs", so the old
    // label read "Costas Plumbing — Sewer & Water Supply Costs".
    { id: 2, name: 'Costas Plumbing', trades: 'Sewer & Water Supply Costs, Plumber (Material & Labour)' },
  ],
  trades: [{ id: 1, name: 'Plumber' }],
  defects: [
    { id: 101, addressId: 1, contractorId: 2, description: 'Install mixer and cover plate level', location: 'Bathroom', status: 'open', createdAt: '2026-10-01T00:00:00.000Z' },
    { id: 102, addressId: 1, contractorId: 2, description: 'Rectify water hammer', location: 'Ensuite', status: 'open', createdAt: '2026-10-01T00:00:00.000Z' },
    { id: 103, addressId: 1, contractorId: 2, description: 'Clear shower waste', location: 'Bathroom', status: 'pending', createdAt: '2026-10-01T00:00:00.000Z' },
    { id: 104, addressId: 1, contractorId: 2, description: 'Install toilet level', location: 'WC', status: 'completed', createdAt: '2026-10-01T00:00:00.000Z' },
  ],
};

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
const page = await ctx.newPage();
await ctx.route('**', route => {
  const u = route.request().url();
  if (u.startsWith(`http://localhost:${PORT}`)) {
    if (u.includes('/sw.js')) return route.fulfill({ status: 404, body: '' });
    return route.continue();
  }
  return route.fulfill({ status: 200, contentType: u.includes('fonts.googleapis') ? 'text/css' : 'application/javascript', body: '' });
});
const errs = [];
page.on('pageerror', e => errs.push(String(e).slice(0, 240)));
await page.addInitScript(seed => {
  localStorage.setItem('defectTrackerDB', JSON.stringify(seed));
  localStorage.setItem('dm_preview', '0');
}, SEED);
await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'load' });
await page.waitForFunction(() => typeof window.render === 'function');
await page.waitForFunction(() => !document.getElementById('splash'), { timeout: 15000 });
await page.evaluate(() => {
  window.CloudJobs = { isManager: () => true, currentUserId: () => 'me' };
  // navigator.clipboard is read-only, so capture the text at the app's own
  // writeToClipboard seam instead — still runs the real function (and its
  // success-callback threading), just records what was handed to it.
  const _orig = window.writeToClipboard;
  window.writeToClipboard = (text, okMsg, after) => { window.__clip = text; return _orig(text, okMsg, after); };
  window.__confirmReturn = true;
  window.confirm = (msg) => { window.__confirmMsg = msg; return window.__confirmReturn; };
});

const fail = [];
const check = (l, c, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (d ? '  ' + d : '')); if (!c) fail.push(l); };

const statuses = () => page.evaluate(() =>
  Object.fromEntries((db.data.defects || []).map(d => [d.id, d.status || (d.completed ? 'completed' : 'open')])));

// Put the app on the contractor view for Costas Plumbing and copy.
async function doCopy(confirmAnswer) {
  return page.evaluate(async (ans) => {
    window.__confirmReturn = ans;
    window.__clip = null; window.__confirmMsg = null;
    state.currentView = 'view-defects-contractor';
    state.filters = { contractorId: 2 };
    copyDefectsToClipboard();
    await new Promise(r => setTimeout(r, 30));
    return { clip: window.__clip, confirmMsg: window.__confirmMsg };
  }, confirmAnswer);
}

// ── Scenario A: copy and ACCEPT the booked-in prompt ──
{
  const before = await statuses();
  check('starts with two Open items', before[101] === 'open' && before[102] === 'open', JSON.stringify(before));
  const { clip, confirmMsg } = await doCopy(true);
  console.log('\n--- clipboard (first line) ---\n' + String(clip || '').split('\n')[0] + '\n---');

  check('the copied text leads with a Defect Report subject line',
    /^Defect Report - Costas Plumbing - /.test(clip || ''), (clip || '').split('\n')[0]);
  check('…and the subject carries the address, not the raw trade',
    /Skylark/.test((clip || '').split('\n')[0]), '');
  check('a blank line separates the subject from the body',
    /^Defect Report[^\n]*\n\n/.test(clip || ''), '');

  check('it ASKED before booking in (did not assume)', !!confirmMsg, confirmMsg || 'no prompt');
  check('…and the prompt names "Booked in"', /Booked in/i.test(confirmMsg || ''), '');

  const after = await statuses();
  check('the two Open items are now Pending (Booked in)',
    after[101] === 'pending' && after[102] === 'pending', JSON.stringify(after));
  check('the already-Pending item is untouched', after[103] === 'pending', '');
  check('the Completed item is left Completed (not reopened)', after[104] === 'completed', '');
}

// ── Scenario B: DECLINE leaves every status as it was ──
{
  // reset statuses to a fresh mix
  await page.evaluate(() => {
    const s = { 201: 'open', 202: 'pending', 203: 'completed' };
    db.data.defects = [
      { id: 201, addressId: 1, contractorId: 2, description: 'Seal penetration', location: 'Roof', status: 'open', createdAt: '2026-10-01T00:00:00.000Z' },
      { id: 202, addressId: 1, contractorId: 2, description: 'Adjust tap', location: 'Laundry', status: 'pending', createdAt: '2026-10-01T00:00:00.000Z' },
      { id: 203, addressId: 1, contractorId: 2, description: 'Cap stub', location: 'Garage', status: 'completed', createdAt: '2026-10-01T00:00:00.000Z' },
    ];
  });
  const before = await statuses();
  const { clip, confirmMsg } = await doCopy(false);
  check('decline still copies (subject + body present)', /^Defect Report - /.test(clip || ''), '');
  check('…it still ASKED', !!confirmMsg, '');
  const after = await statuses();
  check('declining changes NO statuses', JSON.stringify(after) === JSON.stringify(before), JSON.stringify(after));
}

// ── Scenario C: the friendly search label ──
{
  const r = await page.evaluate(() => ({
    costas: friendlyTradeOf(db.getContractor(2)),
    placeholder: friendlyTradeOf(db.getContractor(1)),
  }));
  check('friendlyTradeOf resolves Costas Plumbing to "Plumber", not "Sewer & Water Supply Costs"',
    r.costas === 'Plumber', JSON.stringify(r));
  // A placeholder keeps its own name as its trade word.
  check('a trade placeholder maps to its own name', r.placeholder === 'Plumber', JSON.stringify(r));
}

check('no page errors throughout', errs.length === 0, JSON.stringify(errs));

console.log(fail.length ? `\nFAILED (${fail.length}):\n` + fail.map(f => ' - ' + f).join('\n') : '\nALL CHECKS PASSED');
await browser.close();
server.close();
process.exit(fail.length ? 1 : 0);
