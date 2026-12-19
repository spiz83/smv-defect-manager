// COMPLETED items grouped by contractor/trade on the address screen (Spiro
// 2026-12-19: "in the completed tab I still want separation of what task /
// contractor it relates to similar to the open and pending sections").
//
// The address view rendered every completed defect as ONE flat list under
// "✓ Completed (N)", so on a job with dozens done you couldn't tell whose work
// was whose. It now has a "✓ Completed (N)" divider followed by one section per
// contractor/trade, each headed with the name and its count — the same shape
// the Open/Pending groups use. The grouping assertions FAIL on the old markup
// (there was a single section and no per-contractor header under it).
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const __here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__here, '..'), PORT = 8177;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0], f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('x'); }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  r.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const T = '2026-10-01T00:00:00.000Z';
const SEED = {
  addresses: [{ id: 1, lot: '4', street: 'Lot 4, 20 Skylark Road', streetName: 'Skylark Road', lotNo: 4, suburb: 'GREENVALE', propertyNumber: '306632', active: true }],
  contractors: [
    { id: 1, name: 'Painter', isTradePlaceholder: true, isActive: true, trades: 'Painter' },
    { id: 2, name: 'Carpenter', isTradePlaceholder: true, isActive: true, trades: 'Carpenter' },
    { id: 3, name: 'Roof Plumber', isTradePlaceholder: true, isActive: true, trades: 'Roof Plumber' },
  ],
  trades: [{ id: 1, name: 'Painter' }, { id: 2, name: 'Carpenter' }, { id: 3, name: 'Roof Plumber' }],
  defects: [
    { id: 1, addressId: 1, contractorId: 2, description: 'Adjust entry door margins', status: 'open', createdAt: T },
    { id: 2, addressId: 1, contractorId: 3, description: 'Front LHS & RHS flashing missing', status: 'completed', completed: true, createdAt: T },
    { id: 3, addressId: 1, contractorId: 2, description: 'Install joinery screw caps', status: 'completed', completed: true, createdAt: T },
    { id: 4, addressId: 1, contractorId: 2, description: 'Frame over to rhs garage opening', status: 'completed', completed: true, createdAt: T },
    { id: 5, addressId: 1, contractorId: 1, description: 'Touch up architraves', status: 'completed', completed: true, createdAt: T },
    { id: 6, addressId: 1, contractorId: null, description: 'Courtyard toppings', status: 'completed', completed: true, createdAt: T },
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

const fail = [];
const check = (l, c, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (d ? '  ' + d : '')); if (!c) fail.push(l); };

const read = () => page.evaluate(() => {
  const div = [...document.querySelectorAll('.completed-divider')].find(e => /Completed/.test(e.textContent));
  if (!div) return null;
  // every contractor section AFTER the divider belongs to the completed area
  const groups = [];
  for (let n = div.nextElementSibling; n; n = n.nextElementSibling) {
    if (!n.classList.contains('contractor-section')) continue;
    groups.push({
      head: (n.querySelector('.supplier-name-txt') || {}).textContent || '',
      items: [...n.querySelectorAll('.defect-text')].map(e => e.textContent.trim()),
    });
  }
  return { divider: div.textContent.trim(), groups };
});

await page.evaluate(() => { state.defectStatusFilter = ['open', 'pending', 'completed']; viewDefectsForAddress(1); });
await page.waitForTimeout(300);
const r = await read();
console.log(JSON.stringify(r, null, 1));

check('a "✓ Completed (5)" divider heads the completed area', !!r && /Completed \(5\)/.test(r.divider), r && r.divider);
check('completed items are split into one section per contractor/trade (4: Roof Plumber, Carpenter, Painter, Unassigned)',
  !!r && r.groups.length === 4, r && r.groups.map(g => g.head).join(' | '));
const g = n => r && r.groups.find(x => x.head.startsWith(n));
check('Carpenter group holds exactly its 2 completed items, with "(2)" in its header',
  !!g('Carpenter') && g('Carpenter').items.length === 2 && /\(2\)/.test(g('Carpenter').head)
  && g('Carpenter').items.every(t => /screw caps|garage opening/.test(t)), g('Carpenter') && JSON.stringify(g('Carpenter')));
check('Roof Plumber group holds the flashing item', !!g('Roof Plumber') && /flashing/.test(g('Roof Plumber').items.join()), '');
check('a completed defect with NO contractor lands under "Unassigned" (no crash)', !!g('Unassigned') && /Courtyard/.test(g('Unassigned').items.join()), '');
check('the open Carpenter item is NOT pulled into the completed area',
  !!r && !r.groups.some(x => x.items.some(t => /entry door/.test(t))), '');

// Filter Completed off → the whole completed area disappears, as before.
await page.evaluate(() => { state.defectStatusFilter = ['open', 'pending']; render(); });
await page.waitForTimeout(200);
check('with Completed filtered out, no completed area renders', (await read()) === null, '');

check('no page errors', errs.length === 0, JSON.stringify(errs));

console.log(fail.length ? `\nFAILED (${fail.length}):\n` + fail.map(f => ' - ' + f).join('\n') : '\nALL CHECKS PASSED');
await browser.close();
server.close();
process.exit(fail.length ? 1 : 0);
