// Renders the link-preview images (1200x630 preview.jpg) and apple-touch-icon.png files for the
// home page, TimeCat, Top Banana and The King's Line. Brasshaven, Drone Season and Shoal make their
// own in their _tools folders.
//
//   node _tools/previews/render.cjs
//
// Needs Playwright's Chromium. Serves the repo on a local port so the self-hosted fonts load.
// Each game's card is its box cover from the home page shelf beside the game's name and line.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };

const GAMES = [
  { dir: 'timecat', href: '/timecat/', name: 'TimeCat', font: "'Press Start 2P'", size: 52, bg: ['#5a2a8f', '#0b0620'], ink: '#f5b942',
    line: 'A pixel-art time-loop puzzle game. Nine lives, one timeline.' },
  { dir: 'top-banana', href: '/top-banana/', name: 'Top Banana', font: "'Lilita One'", size: 92, bg: ['#1d6b4a', '#0d3327'], ink: '#ffd23f',
    line: 'Help a runaway monkey climb the tallest tree in the jungle.' },
  { dir: 'kings-line', href: '/kings-line/', name: 'The King’s Line', font: "'IM Fell English'", size: 84, bg: ['#7a1022', '#12183a'], ink: '#e9cf86',
    line: 'Trace the ancestry of any English or British monarch.' },
];

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();

  // Home: the shelf itself, at link-card size.
  const home = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await home.goto(base + '/');
  await home.evaluate(() => document.fonts.ready);
  await home.waitForTimeout(400);
  await home.screenshot({ path: path.join(ROOT, 'preview.jpg'), type: 'jpeg', quality: 88 });
  await home.close();

  // Each cover as the shelf draws it (its SVG leans on the page's styles), flat and at twice the size.
  const shelf = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
  await shelf.goto(base + '/');
  await shelf.addStyleTag({ content: '.box{transform:none!important;transition:none!important}.face::after{display:none!important}*{animation-play-state:paused!important}' });
  await shelf.evaluate(() => document.fonts.ready);
  await shelf.waitForTimeout(600);
  const covers = {};
  for (const g of GAMES) {
    const png = await (await shelf.$(`a[href="${g.href}"] .face`)).screenshot({ animations: 'disabled' });
    covers[g.dir] = `<img src="data:image/png;base64,${png.toString('base64')}" alt="">`;
  }
  await shelf.close();

  for (const g of GAMES) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await page.goto(base + '/');   // same origin, so /assets/fonts/fonts.css loads
    await page.setContent(`<!doctype html><html><head><link rel="stylesheet" href="${base}/assets/fonts/fonts.css"><style>
      html,body{margin:0;width:1200px;height:630px;overflow:hidden}
      body{background:radial-gradient(circle at 30% 40%,${g.bg[0]},${g.bg[1]} 75%);display:flex;align-items:center;gap:64px;padding:0 72px;box-sizing:border-box;font-family:Archivo,sans-serif;color:#f3ece0}
      .cover{flex:none;width:378px;height:504px;border-radius:6px;overflow:hidden;box-shadow:0 24px 48px rgba(0,0,0,.55),0 0 0 2px rgba(255,255,255,.08);transform:rotate(-2deg)}
      .cover img{display:block;width:100%;height:100%}
      h1{font-family:${g.font};font-weight:400;font-size:${g.size}px;line-height:1.1;margin:0 0 28px;color:${g.ink};text-shadow:0 4px 0 rgba(0,0,0,.35)}
      p{font-size:34px;line-height:1.3;margin:0 0 40px;font-weight:500}
      small{font-size:24px;font-weight:700;letter-spacing:.06em;color:rgba(243,236,224,.7)}
    </style></head><body><div class="cover">${covers[g.dir]}</div><div><h1>${g.name}</h1><p>${g.line}</p><small>michaelchapman.me</small></div></body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(ROOT, g.dir, 'preview.jpg'), type: 'jpeg', quality: 88 });
    await page.close();

    const icon = await browser.newPage({ viewport: { width: 180, height: 180 } });
    // iOS rounds the corners itself, so the touch icon is the SVG's square background edge to edge.
    const svg = fs.readFileSync(path.join(ROOT, g.dir, 'icon.svg'), 'utf8').replace(/rx="14"/, 'rx="0"');
    await icon.setContent(`<body style="margin:0">${svg.replace('<svg ', '<svg width="180" height="180" ')}</body>`);
    await icon.screenshot({ path: path.join(ROOT, g.dir, 'apple-touch-icon.png') });
    await icon.close();
  }
  await browser.close();
  server.close();
  console.log('rendered previews and touch icons');
})();
