// "New best Frenzy" only when the all-time best for that style is beaten, not on every new board.
const { chromium } = require('playwright');
const path = require('path');
const file = 'file://' + path.resolve('../../../shoal/index.html');
(async()=>{
const browser = await chromium.launch();
const errors=[]; let page;
// one Pop Frenzy on board idx that scores 16 (a group of four), then the end card's title
const run = async (store) => {
  // a fresh context each time, seeded before the game loads (the game saves over storage as it unloads)
  const ctx = await browser.newContext({ viewport:{width:1200,height:820} });
  await ctx.addInitScript(s=>{ if (s && !localStorage.getItem('shoal.v3')) localStorage.setItem('shoal.v3',JSON.stringify(s)); }, store);
  page = await ctx.newPage(); page.on('pageerror',e=>errors.push(e.message));
  await page.goto(file); await page.waitForTimeout(300);
  await page.evaluate(()=>{const G=__shoal.G;G.layout=[...Array(16).keys()].map(i=>({kind:(i+(i>>2))%4,ch:''}));G.cleared=true;__shoal.Frenzy.open()});
  await page.locator('#fz-go').click(); await page.waitForTimeout(200);
  const geo=await page.evaluate(()=>{const b=__shoal.Frenzy.board,cv=document.getElementById('fz'),k=cv.clientWidth/cv.width;return{left:b.ox*k,top:b.oy*k,size:b.S*k}});
  await page.evaluate(()=>{const F=__shoal.Frenzy.state;F.cols.forEach((c,x)=>c.forEach((f,h)=>f.kind=(x+2*h)%4));F.cols[0][0].kind=F.cols[1][0].kind=F.cols[0][1].kind=F.cols[1][1].kind;F.cols[3][3].kind=0;F.cols[2][3].kind=1;F.cols[2][2].kind=2;F.cols[3][2].kind=3});
  await page.mouse.click(geo.left+geo.size*.5/4, geo.top+geo.size*3.5/4); await page.waitForTimeout(60);
  await page.evaluate(()=>{__shoal.Frenzy.state.left=.1}); await page.waitForTimeout(300);
  const out = [await page.locator('#fz-title').innerText(), await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('shoal.v3'));return {fmb:s.fmb, fm:s.p[__shoal.G.idx].fm}})];
  await ctx.close(); return out;
};
const other = 799;   // an old extra board, never today's
const cases = [
  ['first ever Frenzy', null, 'Frenzy over'],
  ['beats an older board\'s 10', { p:{[other]:{fm:10}}, fmb:10 }, 'New best Frenzy'],
  ['ties the record of 16', { p:{}, fmb:16 }, 'Frenzy over'],
  ['new board, record 40 elsewhere', { p:{}, fmb:40 }, 'Frenzy over'],
  ['old save, record 40 only per board', { p:{[other]:{fm:40}} }, 'Frenzy over'],
  ['old save, 10 per board', { p:{[other]:{fm:10}} }, 'New best Frenzy'],
];
let bad = 0;
for (const [name, store, want] of cases) {
  const [got, s] = await run(store);
  if (got !== want) bad++;
  console.log(got === want ? 'ok  ' : 'FAIL', name, '|', got, JSON.stringify(s));
}
console.log('errors', errors); await browser.close(); process.exit(bad||errors.length ? 1 : 0);
})();
