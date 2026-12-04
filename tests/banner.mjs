// The report's header BANNER (Spiro 2026-12-04): "make the banner look awesome,
// polished — feature this style" (the app splash), and "don't need this passage
// [Status / Address / Contractor] directly below the logo".
//
// So the band now carries TWO brand marks — the company (Creation Homes) and
// the software (the splash's EZ tile + stacked "Defect / Manager" wordmark) —
// plus the report's title, date and an item-count pill; and the old filter-
// summary line that sat under it is gone.
//
// Like tocaddr.mjs this RENDERS THE REAL PDF (jsPDF served from node_modules,
// read back with pdfjs) and checks the drawing, because the drawing is the
// thing that changed. The two load-bearing assertions each FAIL on the old
// banner: the software wordmark "Manager" now sits in the top band, and the
// removed "Status: …" line no longer appears anywhere in the document.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const __here = dirname(fileURLToPath(import.meta.url));
const REPO = join(__here, '..');
const JSPDF = join(__here, 'node_modules/jspdf/dist/jspdf.umd.js');
const ROOT = REPO, PORT = 8176;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0], f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('x'); }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  r.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const ADDRS = [
  { id: 1, lot: '1', street: 'Lot 1, 14 Skylark Road', streetName: 'Skylark Road', lotNo: 1, suburb: 'GREENVALE', propertyNumber: '306634', active: true },
];
const defects = [
  { id: 101, addressId: 1, contractorId: 2, description: 'Align door with jamb and adjust margin', location: 'Entry', status: 'open', createdAt: '2026-10-01T00:00:00.000Z' },
  { id: 102, addressId: 1, contractorId: 2, description: 'Adjust robe door margins', location: 'Bedroom 3', status: 'pending', createdAt: '2026-10-01T00:00:00.000Z' },
  { id: 103, addressId: 1, contractorId: 1, description: 'Touch up architraves', location: 'Hallway', status: 'open', createdAt: '2026-10-01T00:00:00.000Z' },
];
const SEED = {
  addresses: ADDRS,
  contractors: [
    { id: 1, name: 'Painter', isTradePlaceholder: true, isActive: true, trades: 'Painter' },
    { id: 2, name: 'Carpenter', isTradePlaceholder: true, isActive: true, trades: 'Carpenter' },
  ],
  trades: [{ id: 1, name: 'Painter' }, { id: 2, name: 'Carpenter' }],
  defects,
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
  if (u.includes('jspdf')) {
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(JSPDF, 'utf8') });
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
await page.evaluate(() => { window.CloudJobs = { isManager: () => true, currentUserId: () => 'me' }; render(); });
await page.evaluate(() => {
  const origCreate = window.URL.createObjectURL ? window.URL.createObjectURL.bind(window.URL) : null;
  window.__pdfBlobs = [];
  if (origCreate) window.URL.createObjectURL = (b) => { window.__pdfBlobs.push(b); return origCreate(b); };
});

// Filter to ONE contractor and TWO statuses on purpose: that is exactly the
// case the old code drew "Status: open, pending   ·   Contractor: Carpenter"
// directly under the logo. If the line is really gone, it is gone here.
const pdfB64 = await page.evaluate(async () => {
  window.__pdfBlobs = [];
  const o = { statuses: ['open', 'pending'], addressIds: [1], contractorIds: [2], from: null, to: null, photos: false };
  const list = reportFilteredDefects(o);
  await generateDefectPDF(list, o);
  const b = (window.__pdfBlobs || []).slice(-1)[0];
  if (!b) return null;
  const buf = await b.arrayBuffer();
  let s = ''; const u8 = new Uint8Array(buf);
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
});

const fail = [];
const check = (l, c, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (d ? '  ' + d : '')); if (!c) fail.push(l); };

check('the PDF actually rendered', !!pdfB64, pdfB64 ? `${Math.round(pdfB64.length / 1365)} KB` : 'no bytes');

if (pdfB64) {
  const _pdfjs = await import('./node_modules/pdfjs-dist/legacy/build/pdf.js');
  const { getDocument } = _pdfjs.default || _pdfjs;
  const data = Buffer.from(pdfB64, 'base64');
  const doc = await getDocument({ data: new Uint8Array(data), useSystemFonts: true }).promise;

  // Collect every text item across the document, with its y (points from the
  // page bottom). A4 is 841.9pt tall; the 33mm band is the top ~93.5pt, so
  // band text sits at y >= ~748.
  const BAND_Y = 740;
  const all = [];           // { str, y, page }
  let flat = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    tc.items.forEach(i => all.push({ str: i.str, y: i.transform[5], page: p }));
    flat += ' ' + tc.items.map(i => i.str).join(' ');
  }
  flat = flat.replace(/\s+/g, ' ');
  const band = all.filter(i => i.y >= BAND_Y);
  const bandStr = band.map(i => i.str).join(' ').replace(/\s+/g, ' ');
  console.log('\n--- band text (y>=' + BAND_Y + ') ---\n' + bandStr + '\n---');

  // ── the masthead carries: the "DEFECT REPORT" eyebrow, the JOB ADDRESS as
  //    the big title, the gold defect-count circle, and a "POWERED BY" credit
  //    with the EZ tile + "Defect Manager". Each is absent from the old banner.
  const bandHas = (s) => band.some(i => i.str.includes(s));
  // Letter-spaced labels (the eyebrow, "POWERED BY", "DEFECTS") come back from
  // pdfjs as separate glyphs, so compare against a space-stripped copy.
  const tight = bandStr.replace(/\s+/g, '');
  check('the "DEFECT REPORT" eyebrow is in the band', /DEFECTREPORT/.test(tight), '');
  check('the job ADDRESS is the big title (not a buried "Address:" line)',
    /Skylark/.test(bandStr), bandStr.match(/Lot[^·]*Skylark[^·]*/)?.[0] || '');
  check('the gold circle shows the defect COUNT + "DEFECTS"',
    /2DEFECTS/.test(tight), tight.match(/\d?DEFECTS?/)?.[0] || '');
  check('a "POWERED BY" credit is present', /POWEREDBY/.test(tight), '');
  check('…with the EZ tile', bandHas('EZ'), '');
  check('…and the "Defect Manager" name', bandHas('Defect') && bandHas('Manager'), '');

  // "Manager" must be the BAND credit, not just the page footer
  // ("EZ Defect Manager · Defect Report" at the very bottom, y ~ 21pt).
  const mgr = all.filter(i => i.str.includes('Manager'));
  check('the "Manager" credit sits in the band, not only the footer',
    mgr.some(i => i.y >= BAND_Y), 'ys=' + JSON.stringify(mgr.map(i => Math.round(i.y))));

  // ── the removed filter-summary line is GONE (present on the old banner) ──
  check('the "Status: open, pending" filter line is gone',
    !/Status:\s*open/i.test(flat), '');
  check('no "Contractor: …" summary line under the logo',
    !/Contractor:\s*Carpenter/i.test(flat), '');
  check('no "Address: …" prefixed summary line (the address is the title now)',
    !/Address:\s*Lot/i.test(flat), '');

  // the status-count pills (a different, kept element) still summarise the mix
  check('the status-count pills still appear (OPEN / PENDING)',
    /OPEN/.test(flat) && /PENDING/.test(flat), '');

  check('no page errors while drawing the banner', errs.length === 0, JSON.stringify(errs));
}

console.log(fail.length ? `\nFAILED (${fail.length}):\n` + fail.map(f => ' - ' + f).join('\n') : '\nALL CHECKS PASSED');
await browser.close();
server.close();
process.exit(fail.length ? 1 : 0);
