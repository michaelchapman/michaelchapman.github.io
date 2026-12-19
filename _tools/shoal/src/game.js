(() => {
'use strict';
const PUZZLES = window.__SHOAL_PUZZLES__;
const STEMS = {};
for (const e of window.__SHOAL_STEMS__.split(' ')) { const [w,list] = e.split(':'); STEMS[w] = list.split(','); }
delete window.__SHOAL_PUZZLES__; delete window.__SHOAL_STEMS__;
const EPOCH = Date.UTC(2026, 10, 5);          // No. 1
const STORE = 'shoal.v3';                     // changes whenever the boards do, so old progress is never replayed onto new boards
const $ = id => document.getElementById(id);
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const C = { seaA:cssv('--sea-a'), seaB:cssv('--sea-b'), deep:cssv('--deep'), foam:cssv('--foam'), sand:cssv('--sand'), ink:cssv('--ink'), sun:cssv('--sun'), coral:cssv('--coral') };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
const fmt = s => { s = Math.max(0, Math.round(s)); return Math.floor(s/60) + ':' + String(s%60).padStart(2,'0'); };
const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* ---------- storage: progress only, the game works without it ---------- */
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { saved = {}; }
const persist = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) {} };
if (!saved.p) {   // first visit since the boards changed: keep the streak, counts and settings, drop per-board progress
  saved.p = {};
  try {
    const old = JSON.parse(localStorage.getItem('shoal.v2'));
    if (old) { for (const k of ['streak','last','n','c','mute','seen','fzm']) if (old[k] !== undefined) saved[k] = old[k]; persist(); localStorage.removeItem('shoal.v2'); }
  } catch (e) {}
}

/* ---------- board geometry and puzzle decoding ---------- */
const NB = [...Array(16)].map(() => []), EDGE = [], EID = {};
const ek = (a,b) => a < b ? a*16+b : b*16+a;
for (let a=0;a<16;a++) for (let b=a+1;b<16;b++) {
  if (Math.abs(a%4-b%4) <= 1 && Math.abs((a>>2)-(b>>2)) <= 1) { NB[a].push(b); NB[b].push(a); EID[ek(a,b)] = EDGE.length; EDGE.push([a,b]); }
}
function decode(line) {
  const [b,m,w] = line.split('|');
  const [m0,m1] = m.split('.').map(s => parseInt(s,36));
  const edges = new Set();
  EDGE.forEach((e,i) => { if ((i<21 ? m0>>i : m1>>(i-21)) & 1) edges.add(i); });
  const words = w.split(' ');   // every dictionary word that can be traced on this board, each traceable one way
  const linked = (p,q) => edges.has(EID[ek(p,q)]);
  const info = {};
  for (const word of words) {
    const tiles = new Set(), used = new Set(), walk = path => {
      if (path.length === word.length) { path.forEach((t,i) => { tiles.add(t); if (i) used.add(EID[ek(path[i-1],t)]); }); return; }
      const c = path[path.length-1];
      for (const n of NB[c]) if (!path.includes(n) && linked(c,n) && b[n] === word[path.length]) walk([...path,n]);
    };
    for (let s=0;s<16;s++) if (b[s] === word[0]) walk([s]);
    info[word] = { tiles, used };
  }
  const star = words.reduce((a,c) => c.length > a.length ? c : a, '');
  return { letters:b, edges, words, info, star, linked };
}
// The secret: fish are freed in a fixed colour rotation, so a finished board always has four of each colour.
// The rotation's starting order changes from board to board.
function paletteFor(idx) {
  const p = [0,1,2,3]; let s = idx*2654435761 % 2147483647 + 1;
  for (let i=3;i>0;i--) { s = s*48271 % 2147483647; const j = s % (i+1); [p[i],p[j]] = [p[j],p[i]]; }
  return p;
}
const WORD_PTS = len => ({4:10,5:20,6:35,7:50,8:70,9:90}[len] || 110);

/* ---------- state ---------- */
const G = {};
let today = 0, pending = [], downAt = 0;

function liveSets(found) {
  const left = G.pz.words.filter(w => !found.has(w));
  const tiles = new Set(), edges = new Set();
  for (const w of left) { G.pz.info[w].tiles.forEach(t => tiles.add(t)); G.pz.info[w].used.forEach(e => edges.add(e)); }
  return { tiles, edges };
}
function freshTile(i) { return { ch:G.pz.letters[i], on:true, sink:0, fish:null, hop:-1, shake:-1 }; }
function newFish(i, kind, born) {
  const x = i%4, y = i>>2;
  return { kind, ch:'', x, y, tx:x, ty:y, born, wob:Math.random()*6.28, flip:(i*7+3)%3 ? 1 : -1, pop:-1, jolt:-1 };
}
function loadPuzzle(idx) {
  pending.forEach(clearTimeout); pending = [];
  Object.assign(G, { idx, pz:decode(PUZZLES[idx]), found:[], log:[], palette:paletteFor(idx), freed:0, fresh:new Set(), path:[], typed:'', phase:'words', start:0, spent:0, starAt:null, gave:false,
    tiles:[], width:{}, dying:{}, flash:null, popping:false, spawnEnd:0, fish:[], grid:null, layout:null, popScore:0, popBest:0, cleared:false, frenzyBest:0, popFrenzyBest:0, armed:false, msg:null, confirm:false, stuck:null, hover:null });
  for (let i=0;i<16;i++) G.tiles.push(freshTile(i));
  G.pz.edges.forEach(e => G.width[e] = 1);
  const s = saved.p[idx];
  if (s) {
    G.spent = s.t || 0; G.starAt = s.st ?? null; G.gave = !!s.gave;
    G.popBest = s.pop || 0; G.cleared = !!s.clr; G.frenzyBest = s.fz || 0; G.popFrenzyBest = s.fm || 0;
    for (const w of s.f || []) enterWord(w, true);
    if (s.done) enterFish(true);
  }
  fx.length = 0; ripples.length = 0;
  sizeBoard(); renderAll();
}
function save() {
  saved.p[G.idx] = { f:G.log, t:Math.round(elapsed()), st:G.starAt, gave:G.gave||undefined, done:G.phase!=='words'||undefined, pop:G.popBest||undefined, clr:G.cleared||undefined, fz:G.frenzyBest||undefined, fm:G.popFrenzyBest||undefined };
  persist();
}
function elapsed() { return G.spent + (G.start && G.phase==='words' ? (performance.now()-G.start)/1000 : 0); }
function touchClock() { if (!G.start && G.phase==='words') G.start = performance.now(); }
function freezeClock() { if (G.start) { G.spent += (performance.now()-G.start)/1000; G.start = 0; } }
document.addEventListener('visibilitychange', () => { if (document.hidden) { freezeClock(); if (G.phase==='words' && G.pz) save(); } });

/* ---------- finding words ---------- */
function stemsOf(word) {
  const pz = G.pz;
  return (STEMS[word] || []).filter(w => pz.words.includes(w));
}
// Finding a word also finds the shorter words inside it that share its stem.
function enterWord(word, quiet) {
  const pz = G.pz, names = [word, ...stemsOf(word)];
  const targets = names.filter(w => pz.words.includes(w) && !G.found.includes(w));
  G.log.push(word);
  if (targets.length) applyWords(targets, quiet);
  return targets;
}
function applyWords(words, quiet) {
  const was = liveSets(new Set(G.found));
  G.found.push(...words);
  const now = liveSets(new Set(G.found));
  const t0 = performance.now();
  let washed = 0;
  was.edges.forEach(e => { if (!now.edges.has(e)) { if (quiet) delete G.width[e]; else { G.dying[e] = t0; washed++; } } });
  let n = 0;
  [...was.tiles].sort((a,b) => a-b).forEach(t => {
    if (now.tiles.has(t)) return;
    const tile = G.tiles[t], delay = quiet ? 0 : 360 + 110*n++;
    const kind = G.palette[G.freed++ % 4];
    tile.on = false; tile.kind = kind;
    if (quiet) { tile.sink = 1; tile.fish = newFish(t, kind, -1e6); G.fish.push(tile.fish); return; }
    tile.sinkAt = t0 + delay;
    G.spawnEnd = delay + 120;
    pending.push(setTimeout(() => {
      if (tile.fish || G.phase !== 'words') return;
      tile.fish = newFish(t, kind, performance.now()); G.fish.push(tile.fish);
      splash(t); Sound.splash();
    }, delay + 120));
  });
  if (!quiet) G.tip = n ? 'sink' : washed ? 'wash' : null;
}

/* ---------- rules taught as they happen ---------- */
// The help sheet keeps only the basics; each other rule is explained once, the first time it happens.
const TIPS = {
  stem: 'Finding a word also finds the shorter words inside it that share its stem.',
  wash: 'A path washed away: none of the words you still need runs along it.',
  sink: 'Every word through that letter is found, so it sank and a fish took its place.',
  fish: 'Now pop the shoal: tap two or more touching fish of the same colour. Diagonals count.',
};
function teach(key, after = 0) {
  saved.tips = saved.tips || {};
  if (saved.tips[key] || !TIPS[key]) return false;
  saved.tips[key] = 1; persist();
  const show = () => { say(TIPS[key], 'tip', 5200); srSay(TIPS[key]); };
  if (after) pending.push(setTimeout(show, after)); else show();
  return true;
}
const joinWords = list => { const up = list.map(w => w.toUpperCase()); return up.length < 2 ? up[0] : up.slice(0,-1).join(', ') + ' and ' + up[up.length-1]; };
function trySubmit() {
  const path = G.path, word = path.map(t => G.pz.letters[t]).join('');
  if (!word) return;
  if (word.length < 4) return refuse('Four letters or more');
  if (!G.pz.words.includes(word)) return refuse('Not in the dictionary');
  if (G.found.includes(word)) return refuse('Already found');
  touchClock();
  const t0 = performance.now();
  G.spawnEnd = 0;
  const targets = enterWord(word, false);
  G.fresh = new Set(targets);
  const extras = targets.filter(w => w !== word);
  path.forEach((t,i) => G.tiles[t].hop = t0 + i*55);
  G.flash = { path:[...path], t:t0 };
  const gotStar = targets.includes(G.pz.star);
  if (gotStar) G.starAt = elapsed();
  G.path = []; G.typed = ''; G.confirm = false;
  Sound.word(word.length);
  const praise = gotStar ? 'The star word!' : ({4:'Nice',5:'Good one',6:'Lovely'}[word.length] || 'Superb');
  say(extras.length ? `${praise}, plus ${joinWords(extras)}` : praise, 'good', extras.length ? 2600 : 1500);
  const done = G.found.length === G.pz.words.length, wait = extras.length ? 2700 : 1600;
  if (!done && !(extras.length && teach('stem', wait)) && G.tip) teach(G.tip, wait);
  G.tip = null;
  save(); renderAll();
  if (G.found.length === G.pz.words.length) { freezeClock(); pending.push(setTimeout(() => enterFish(false), G.spawnEnd + 900)); }
}
function refuse(text) {
  const t0 = performance.now();
  G.fresh = new Set();
  G.path.forEach(t => G.tiles[t].shake = t0);
  G.path = []; G.typed = '';
  Sound.nope(); say(text, 'bad'); renderAll();
}
function say(text, cls, ms = 1500) {
  G.msg = { text, cls }; renderReadout();
  clearTimeout(G.msgT); G.msgT = setTimeout(() => { G.msg = null; renderReadout(); }, ms);
}
function giveUp() {
  freezeClock(); G.gave = true; G.path = []; G.typed = '';
  enterFish(false);
}

/* ---------- pointer tracing ---------- */
const B = { cv:$('board'), ctx:null, S:0, cell:0, bg:null, sea:makeSea(7) };
B.ctx = B.cv.getContext('2d');
function tileAt(px, py, radius) {
  const c = Math.floor(px/B.cell), r = Math.floor(py/B.cell);
  if (c<0||c>3||r<0||r>3) return -1;
  const dx = px-(c+.5)*B.cell, dy = py-(r+.5)*B.cell;
  return Math.hypot(dx,dy) <= radius*B.cell ? r*4+c : -1;
}
const P = { down:false, moved:false, submitOnUp:false, id:null };
const tileLive = t => G.tiles[t].on;
const edgeLive = (a,b) => { const e = EID[ek(a,b)]; return e !== undefined && G.width[e] !== undefined && !(e in G.dying); };
function local(e) { const r = B.cv.getBoundingClientRect(); return [(e.clientX-r.left)*B.S/r.width, (e.clientY-r.top)*B.S/r.height]; }

B.cv.addEventListener('pointerdown', e => {
  Sound.wake(); e.preventDefault();
  const [x,y] = local(e);
  if (G.phase === 'fish') { tapFish(x,y); return; }
  if (G.phase !== 'words') return;
  const t = tileAt(x,y,.46);
  const f = fishAt(x,y);
  if (f && !G.path.length) { f.jolt = performance.now(); Sound.bubble(); burst(f.x, f.y, 3); }
  G.typed = ''; G.msg = null;
  if (t < 0 || !tileLive(t)) { if (G.path.length) { G.path = []; renderReadout(); renderActions(); } return; }
  touchClock();
  P.down = true; P.moved = false; P.submitOnUp = false; P.id = e.pointerId;
  try { B.cv.setPointerCapture(e.pointerId); } catch (err) {}
  const path = G.path, tail = path[path.length-1];
  if (!path.length) { path.push(t); Sound.step(0); }
  else if (t === tail) P.submitOnUp = true;
  else if (path.includes(t)) path.length = path.indexOf(t)+1;
  else if (edgeLive(tail,t)) { path.push(t); Sound.step(path.length-1); }
  else { G.path = [t]; Sound.step(0); }
  renderReadout(); renderActions();
});
B.cv.addEventListener('pointermove', e => {
  const [x,y] = local(e);
  if (G.phase === 'fish' && !P.down) { updateHover(x,y); return; }
  if (!P.down || e.pointerId !== P.id) return;
  const t = tileAt(x,y,.36);
  const path = G.path, tail = path[path.length-1];
  if (t < 0 || t === tail || !tileLive(t)) return;
  if (path.length > 1 && t === path[path.length-2]) { path.pop(); P.moved = true; P.submitOnUp = false; renderReadout(); renderActions(); return; }
  if (!path.includes(t) && edgeLive(tail,t)) { path.push(t); P.moved = true; P.submitOnUp = false; Sound.step(path.length-1); renderReadout(); renderActions(); }
});
function pointerEnd(e) {
  if (!P.down || e.pointerId !== P.id) return;
  P.down = false;
  if (P.moved && G.path.length >= 2) trySubmit();
  else if (P.submitOnUp) { if (G.path.length === 1) { G.path = []; renderReadout(); renderActions(); } else trySubmit(); }
}
B.cv.addEventListener('pointerup', pointerEnd);
B.cv.addEventListener('pointercancel', () => { P.down = false; });
B.cv.addEventListener('pointerleave', () => { if (G.hover) G.hover = null; });

/* ---------- typing ---------- */
function pathFor(word) {
  const L = G.pz.letters, start = G.path;
  const walk = p => {
    if (p.length === word.length) return p;
    const c = p[p.length-1];
    for (const n of NB[c]) if (!p.includes(n) && tileLive(n) && edgeLive(c,n) && L[n] === word[p.length]) { const r = walk([...p,n]); if (r) return r; }
    return null;
  };
  if (start.length && start.length <= word.length && start.every((t,i) => L[t] === word[i])) { const r = walk([...start]); if (r) return r; }
  for (let s=0;s<16;s++) if (L[s] === word[0] && tileLive(s)) { const r = walk([s]); if (r) return r; }
  return null;
}
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (!$('help').hidden) {
    if (e.key === 'Escape') closeHelp();
    else if (e.key === 'Tab') { e.preventDefault(); $('help-close').focus(); }   // the dialog's only control keeps focus
    return;
  }
  if (!$('frenzy').hidden) { Frenzy.key(e, true); return; }
  if (G.phase === 'fish') { fishKey(e); return; }
  if (G.phase !== 'words') return;
  if (e.key === 'Enter') { if (document.activeElement && document.activeElement.tagName === 'BUTTON') return; e.preventDefault(); trySubmit(); return; }
  if (e.key === 'Escape') { G.path = []; G.typed = ''; renderReadout(); renderActions(); return; }
  if (e.key === 'Backspace') {
    e.preventDefault();
    G.typed = G.path.map(t => G.pz.letters[t]).join('').slice(0,-1);
    G.path = G.typed ? pathFor(G.typed) || [] : [];
    renderReadout(); renderActions(); return;
  }
  if (/^[a-zA-Z]$/.test(e.key)) {
    Sound.wake(); touchClock();
    const word = G.path.map(t => G.pz.letters[t]).join('') + e.key.toLowerCase();
    const p = pathFor(word);
    if (p) { G.path = p; G.msg = null; Sound.step(p.length-1); renderReadout(); renderActions(); }
    else { Sound.nope(); say('No path spells ' + word.toUpperCase(), 'bad'); }
  }
});

/* ---------- fish phase ---------- */
function enterFish(quiet) {
  const t0 = performance.now();
  G.fresh = new Set();
  G.phase = 'fish'; G.path = [];
  for (let i=0;i<16;i++) {
    const tile = G.tiles[i];
    if (tile.on) { tile.on = false; tile.sink = 1; const r = newFish(i, -1, -1e6); r.ch = tile.ch; tile.fish = r; G.fish.push(r); }
    else if (!tile.fish) { tile.sink = 1; tile.fish = newFish(i, tile.kind, -1e6); G.fish.push(tile.fish); }
  }
  if (G.gave) { for (const e in G.width) delete G.width[e]; }
  G.layout = G.tiles.map(t => ({ kind:t.fish ? t.fish.kind : -1, ch:t.fish ? t.fish.ch : '' }));
  resetFish(quiet);
  if (!quiet) {
    G.fish.forEach((f,i) => f.bounce = t0 + i*45);
    Sound.fanfare();
    recordFinish();
    teach('fish', 1200);
  }
  save(); renderAll();
}
function recordFinish() {
  saved.n = (saved.n||0)+1;
  if (G.idx === today && !G.gave) {
    const day = dayNumber();
    if (saved.last !== day) { saved.streak = saved.last === day-1 ? (saved.streak||0)+1 : 1; saved.last = day; }
  }
  persist();
}
function resetFish(quiet) {
  G.fish = []; G.grid = [[],[],[],[]]; G.popScore = 0; G.stuck = null; G.hover = null;
  for (let c=0;c<4;c++) for (let r=3;r>=0;r--) {
    const i = r*4+c, l = G.layout[i], f = newFish(i, l.kind, -1e6);
    f.ch = l.ch; f.row = r; G.fish.push(f); G.grid[c].push(f); G.tiles[i].fish = null;
  }
  if (!quiet) G.fish.forEach((f,i) => f.bounce = performance.now() + i*25);
  if (!hasMove()) checkEnd();
}
const AROUND = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];   // diagonals count
function fishCell(c,h) { return G.grid[c] && G.grid[c][h]; }
function groupAt(c,h) {
  const f0 = fishCell(c,h);
  if (!f0 || f0.kind < 0 || f0.pop >= 0) return [];
  const seen = new Set([f0]), st = [[c,h]], out = [];
  while (st.length) {
    const [x,y] = st.pop(); out.push(fishCell(x,y));
    for (const [p,q] of AROUND.map(([d,e]) => [x+d,y+e])) {
      const f = fishCell(p,q);
      if (f && f.kind === f0.kind && !seen.has(f)) { seen.add(f); st.push([p,q]); }
    }
  }
  return out;
}
function locate(px,py) {
  const c = Math.floor(px/B.cell), row = Math.floor(py/B.cell);
  if (c<0||c>3||row<0||row>3) return null;
  return [c, 3-row];
}
function fishAt(px,py) {
  const c = Math.floor(px/B.cell), r = Math.floor(py/B.cell);
  return G.fish.find(f => Math.round(f.x) === c && Math.round(f.y) === r && f.pop < 0);
}
function updateHover(x,y) { const l = locate(x,y); const g = l ? groupAt(l[0],l[1]) : []; G.hover = g.length >= 2 ? new Set(g) : null; B.cv.style.cursor = G.hover ? 'pointer' : 'default'; }
function tapFish(x,y) {
  if (G.popping) return;
  const l = locate(x,y); if (!l) return;
  const g = groupAt(l[0],l[1]);
  if (g.length < 2) {
    const f = fishCell(l[0],l[1]);
    if (f) { f.jolt = performance.now(); Sound.nope(); }
    if (f && f.kind >= 0) say('This fish needs a neighbour of the same colour', 'bad');
    return;
  }
  G.popping = true; G.hover = null;
  const t0 = performance.now();
  g.forEach((f,i) => { f.pop = t0 + i*70; pending.push(setTimeout(() => { burst(f.x,f.y,9,f.kind); Sound.pop(i); }, i*70)); });
  const gain = g.length*g.length*3;
  G.popScore += gain;
  pending.push(setTimeout(() => {
    const set = new Set(g);
    G.grid = G.grid.map(col => col.filter(f => !set.has(f))).filter(col => col.length);
    G.grid.forEach((col,cx) => col.forEach((f,h) => { f.tx = cx; f.ty = 3-h; }));
    G.fish = G.fish.filter(f => !set.has(f));
    G.popping = false;
    checkEnd(); save(); renderAll();
  }, g.length*70 + 180));
  say('+' + gain, 'good');
}
/* ---------- keyboard and screen readers ---------- */
// In the fish phase the arrow keys move a cursor over the board and Enter or Space pops its group.
// #board-desc spells out the board for screen readers; #sr-live announces where the cursor is.
const COLOUR = ['red', 'yellow', 'purple', 'green'];
const fishName = f => !f ? 'empty' : f.kind < 0 ? 'a rock' : `a ${COLOUR[f.kind]} ${FISH[f.kind].name}`;
function srSay(text) { const el = $('sr-live'); el.textContent = ''; requestAnimationFrame(() => { el.textContent = text; }); }
function fishKey(e) {
  if (document.activeElement !== B.cv) return;
  const moves = { ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1] };
  if (!G.kc) G.kc = { c:0, row:3 };
  if (moves[e.key]) {
    e.preventDefault();
    G.kc.c = clamp(G.kc.c + moves[e.key][0], 0, 3); G.kc.row = clamp(G.kc.row + moves[e.key][1], 0, 3);
    const h = 3 - G.kc.row, f = fishCell(G.kc.c, h), g = f ? groupAt(G.kc.c, h) : [];
    G.hover = g.length >= 2 ? new Set(g) : null;
    srSay(`Row ${G.kc.row+1}, column ${G.kc.c+1}: ${fishName(f)}` + (g.length >= 2 ? `, ${g.length} in its group` : f && f.kind >= 0 ? ', no neighbour of the same colour' : ''));
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault(); Sound.wake();
    tapFish((G.kc.c+.5)*B.cell, (G.kc.row+.5)*B.cell);
  }
}
const DIRS = { '-1,-1':'up left', '-1,0':'up', '-1,1':'up right', '0,-1':'left', '0,1':'right', '1,-1':'down left', '1,0':'down', '1,1':'down right' };
function describeBoard() {
  const out = [];
  if (G.phase === 'words') {
    for (let t=0;t<16;t++) {
      if (!tileLive(t)) continue;
      const links = NB[t].filter(n => tileLive(n) && edgeLive(t,n))
        .map(n => `${G.pz.letters[n].toUpperCase()} ${DIRS[[(n>>2)-(t>>2), (n%4)-(t%4)].join()]}`);
      out.push(`Row ${(t>>2)+1}, column ${t%4+1}: ${G.pz.letters[t].toUpperCase()}, joined to ${links.join(', ')}.`);
    }
    B.cv.setAttribute('aria-label', 'Four by four letter board. Type a word and press Enter, or trace letters along the paths.');
  } else {
    for (let row=0;row<4;row++) {
      const cells = [0,1,2,3].map(c => fishName(fishCell(c, 3-row)).replace(/^an? /, ''));
      out.push(`Row ${row+1}: ${cells.join(', ')}.`);
    }
    B.cv.setAttribute('aria-label', 'Fish board. Use the arrow keys to choose a fish, and Enter or Space to pop it with the touching fish of the same colour.');
  }
  $('board-desc').textContent = out.join(' ');
}

function hasMove() { for (let c=0;c<G.grid.length;c++) for (let h=0;h<G.grid[c].length;h++) if (groupAt(c,h).length >= 2) return true; return false; }
function checkEnd() {
  if (hasMove()) return;
  const left = G.fish.length;
  if (!left) {
    G.popScore += 100; G.popBest = Math.max(G.popBest, G.popScore);
    if (!G.cleared) saved.c = (saved.c||0)+1;
    G.cleared = true; Sound.fanfare();
    const t0 = performance.now();
    for (let i=0;i<26;i++) pending.push(setTimeout(() => burst(Math.random()*3, Math.random()*3, 4, i%4), i*40));
    G.flashAll = t0;
    G.stuck = null; persist(); return;
  }
  G.popBest = Math.max(G.popBest, G.popScore);
  const rocks = G.fish.some(f => f.kind < 0);
  G.stuck = { left, can: !rocks && canClear(G.layout), rocks };
}
function canClear(layout) {
  let cols = []; for (let c=0;c<4;c++) { const col = []; for (let r=3;r>=0;r--) col.push(layout[r*4+c].kind); cols.push(col); }
  const memo = new Map();
  const go = cs => {
    if (!cs.length) return true;
    const key = cs.map(c => c.join('')).join('|');
    if (memo.has(key)) return memo.get(key);
    const seen = new Set(); let ok = false;
    for (let x=0;x<cs.length && !ok;x++) for (let y=0;y<cs[x].length && !ok;y++) {
      if (seen.has(x*8+y)) continue;
      const k = cs[x][y], g = [], st = [[x,y]]; seen.add(x*8+y);
      while (st.length) {
        const [a,b] = st.pop(); g.push([a,b]);
        for (const [p,q] of AROUND.map(([d,e]) => [a+d,b+e])) if (cs[p] && cs[p][q] === k && !seen.has(p*8+q)) { seen.add(p*8+q); st.push([p,q]); }
      }
      if (g.length < 2 || k < 0) continue;
      const next = cs.map(c => [...c]);
      g.sort((m,n) => n[1]-m[1]).forEach(([a,b]) => next[a].splice(b,1));
      if (go(next.filter(c => c.length))) ok = true;
    }
    memo.set(key, ok); return ok;
  };
  return go(cols);
}
function totalScore() {
  const w = G.found.reduce((n,x) => n + WORD_PTS(x.length), 0);
  const star = G.found.includes(G.pz.star) ? 50 : 0;
  const speed = G.gave ? 0 : Math.max(0, Math.round(300 - elapsed()/2));
  return w + star + speed + (G.popBest||G.popScore) + frenzyTop();
}
const frenzyTop = () => Math.max(G.frenzyBest||0, G.popFrenzyBest||0);   // best of either Frenzy style

/* ---------- drawing ---------- */
function alga(c,x,y,s,rot) {
  c.save(); c.translate(x,y); c.rotate(rot); c.beginPath();
  for (let i=0;i<5;i++) {
    const t = i/4, len = s*(.42-.26*t), yy = s*(.5-t*.95);
    for (const d of [-1,1]) { c.moveTo(0,yy); c.ellipse(d*len*.55,yy-s*.05,len*.62,s*.075,d*-.45,0,6.3); }
  }
  c.moveTo(0,-s*.5); c.ellipse(0,-s*.56,s*.08,s*.15,0,0,6.3);
  c.fill(); c.lineWidth = s*.05; c.strokeStyle = c.fillStyle; c.beginPath(); c.moveTo(0,s*.55); c.lineTo(0,-s*.5); c.stroke();
  c.restore();
}
function paintWater(c, W, H, cell, seed) {
  let s = seed;
  const r = () => (s = (s*16807)%2147483647)/2147483647;
  const cols = Math.ceil(W/cell), rows = Math.ceil(H/cell);
  for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
    const light = (x+y)%2, x0 = x*cell, y0 = y*cell;
    const g = c.createLinearGradient(x0,y0,x0+cell*.4,y0+cell);
    g.addColorStop(0, shade(light ? C.seaB : C.seaA, .07)); g.addColorStop(1, shade(light ? C.seaB : C.seaA, -.06));
    c.fillStyle = g; c.fillRect(x0, y0, cell+1, cell+1);
    // weed: a darker shadow beneath, then the frond lit from above
    const ax = (x+.5)*cell, ay = (y+.5)*cell, rot = r()*6.28, base = light ? '#4e8ff2' : '#2f66dd';
    c.lineCap = 'round';
    c.fillStyle = rgba(shade(base,-.45), .35); alga(c, ax+cell*.02, ay+cell*.035, cell*.74, rot);
    const w = c.createLinearGradient(ax, ay-cell*.4, ax, ay+cell*.4); w.addColorStop(0, shade(base,.14)); w.addColorStop(1, shade(base,-.08));
    c.fillStyle = w; alga(c, ax, ay, cell*.74, rot);
  }
  // fine grain, and a deeper sea toward the bottom and edges
  c.save(); c.globalAlpha = .05; c.globalCompositeOperation = 'overlay';
  c.fillStyle = c.createPattern(texture('grain'),'repeat'); c.fillRect(0,0,W,H); c.restore();
  const v = c.createRadialGradient(W/2,H*.28,Math.min(W,H)*.2,W/2,H*.5,Math.max(W,H)*.78);
  v.addColorStop(0,'rgba(120,190,255,.10)'); v.addColorStop(.55,'rgba(4,14,80,0)'); v.addColorStop(1,'rgba(4,14,80,.34)');
  c.fillStyle = v; c.fillRect(0,0,W,H);
}
const shapeOf = i => { // cut-paper wobble, fixed per tile
  const o = []; let s = (i+1)*9973;
  for (let k=0;k<20;k++) { s = (s*48271)%2147483647; o.push((s/2147483647-.5)*.055); }
  return o;
};
const SHAPES = [...Array(16).keys()].map(shapeOf);
function blob(c,cx,cy,r,off) {
  const n = off.length, pts = [];
  for (let i=0;i<n;i++) {
    const a = i/n*6.2832+.2, ca = Math.cos(a), sa = Math.sin(a);
    const R = r*(1+off[i])/Math.pow(ca*ca*ca*ca+sa*sa*sa*sa,.25);
    pts.push([cx+ca*R, cy+sa*R]);
  }
  c.beginPath();
  const mid = (p,q) => [(p[0]+q[0])/2,(p[1]+q[1])/2];
  let m = mid(pts[n-1],pts[0]); c.moveTo(m[0],m[1]);
  for (let i=0;i<n;i++) { m = mid(pts[i],pts[(i+1)%n]); c.quadraticCurveTo(pts[i][0],pts[i][1],m[0],m[1]); }
  c.closePath();
}
const FISH = [
  { // flame angelfish: deep body, swept fins, dark bars
    name:'angelfish', emoji:'🟥',
    parts:w => [
      ['#ffb02e', c => { c.moveTo(.32,-.42); c.quadraticCurveTo(-.1,-.98,-.82,-.9); c.quadraticCurveTo(-.6,-.5,-.6,-.22); c.closePath(); }],
      ['#ffb02e', c => { c.moveTo(.32,.42); c.quadraticCurveTo(-.1,.98,-.82,.9); c.quadraticCurveTo(-.6,.5,-.6,.22); c.closePath(); }],
      ['#ffb02e', c => { c.moveTo(-.55,0); c.lineTo(-1.04,-.42+w*.1); c.quadraticCurveTo(-.9,w*.2,-1.04,.42+w*.1); c.closePath(); }],
      ['#ff4a2e', c => { c.ellipse(.06,0,.76,.58,0,0,6.3); }],
    ],
    marks:(c) => { c.fillStyle = '#9c1838'; for (const x of [-.42,-.1,.22]) { c.beginPath(); c.moveTo(x,-.62); c.quadraticCurveTo(x+.1,0,x,.62); c.lineTo(x+.13,.62); c.quadraticCurveTo(x+.23,0,x+.13,-.62); c.closePath(); c.fill(); } },
    clip:c => c.ellipse(.06,0,.76,.58,0,0,6.3), eye:[.5,-.14],
  },
  { // butterflyfish: round disc, pointed snout, eye bar
    name:'butterflyfish', emoji:'🟨',
    parts:w => [
      ['#ffe36b', c => { c.moveTo(-.5,-.3); c.lineTo(-.96,-.32+w*.1); c.quadraticCurveTo(-1.06,w*.15,-.96,.32+w*.1); c.lineTo(-.5,.3); c.closePath(); }],
      ['#ffc629', c => { c.moveTo(.1,-.64); c.quadraticCurveTo(-.5,-.86,-.78,-.42); c.lineTo(-.4,-.3); c.closePath(); c.moveTo(.1,.64); c.quadraticCurveTo(-.5,.86,-.78,.42); c.lineTo(-.4,.3); c.closePath(); }],
      ['#ffc629', c => { c.arc(-.02,0,.68,0,6.3); c.moveTo(.42,-.3); c.quadraticCurveTo(.76,-.12,.98,0); c.quadraticCurveTo(.76,.12,.42,.3); c.closePath(); }],
    ],
    marks:(c) => { c.fillStyle = C.ink; c.fillRect(.24,-.8,.17,1.6); c.beginPath(); c.arc(-.42,-.26,.13,0,6.3); c.fill(); },
    clip:c => { c.arc(-.02,0,.68,0,6.3); }, eye:[.33,-.14], eyeOnBar:true,
  },
  { // anthias: slim body with a long lyre tail
    name:'anthias', emoji:'🟪',
    parts:w => [
      ['#ffc2e2', c => { c.moveTo(-.5,0); c.quadraticCurveTo(-.9,-.2+w*.1,-1.26,-.56+w*.2); c.quadraticCurveTo(-1,-.05+w*.1,-1.0,w*.1); c.quadraticCurveTo(-1,.05+w*.1,-1.26,.56+w*.2); c.quadraticCurveTo(-.9,.2+w*.1,-.5,0); c.closePath(); }],
      ['#c21fb0', c => { c.moveTo(.42,-.28); c.lineTo(.3,-.82); c.lineTo(.08,-.42); c.quadraticCurveTo(-.3,-.56,-.62,-.3); c.lineTo(-.2,-.2); c.closePath(); }],
      ['#c21fb0', c => { c.moveTo(.1,.32); c.quadraticCurveTo(-.1,.66,-.42,.62); c.lineTo(-.4,.24); c.closePath(); }],
      ['#ff4da6', c => { c.ellipse(.04,0,.8,.37,0,0,6.3); }],
    ],
    marks:(c) => { c.strokeStyle = '#ffe36b'; c.lineWidth = .085; c.lineCap = 'round'; c.beginPath(); c.moveTo(.74,.04); c.quadraticCurveTo(.42,.2,.08,.08); c.stroke(); },
    clip:c => c.ellipse(.04,0,.8,.37,0,0,6.3), eye:[.5,-.1],
  },
  { // wrasse: long torpedo with lengthwise stripes
    name:'wrasse', emoji:'🟩',
    parts:w => [
      ['#16b8a6', c => { c.moveTo(-.68,0); c.lineTo(-1.1,-.34+w*.14); c.quadraticCurveTo(-.98,w*.12,-1.1,.34+w*.14); c.closePath(); }],
      ['#16b8a6', c => { c.moveTo(.3,-.28); c.quadraticCurveTo(-.2,-.5,-.72,-.2); c.lineTo(-.2,-.1); c.closePath(); }],
      ['#3fe07f', c => { c.moveTo(.98,.02); c.quadraticCurveTo(.76,-.33,.2,-.33); c.quadraticCurveTo(-.5,-.33,-.82,0); c.quadraticCurveTo(-.5,.33,.2,.33); c.quadraticCurveTo(.76,.33,.98,.02); c.closePath(); }],
    ],
    marks:(c) => {
      c.lineCap = 'round'; c.lineWidth = .09;
      c.strokeStyle = '#ff4da6'; c.beginPath(); c.moveTo(.6,-.13); c.quadraticCurveTo(0,-.21,-.72,-.03); c.stroke();
      c.strokeStyle = '#1c4fd0'; c.beginPath(); c.moveTo(.56,.1); c.quadraticCurveTo(0,.18,-.72,.04); c.stroke();
    },
    clip:c => { c.moveTo(.98,.02); c.quadraticCurveTo(.76,-.33,.2,-.33); c.quadraticCurveTo(-.5,-.33,-.82,0); c.quadraticCurveTo(-.5,.33,.2,.33); c.quadraticCurveTo(.76,.33,.98,.02); c.closePath(); }, eye:[.62,-.06],
  },
];
/* ---------- seasons: small surprises on certain days (London time), never explained in the game.
   ?season=<id> on the address previews one, and ?season=none turns them off. ---------- */
function easterSunday(y) {       // anonymous Gregorian computus
  const a = y%19, b = Math.floor(y/100), c = y%100, d = Math.floor(b/4), e = b%4, f = Math.floor((b+8)/25), g = Math.floor((b-f+1)/3);
  const h = (19*a+b-d-g+15)%30, i = Math.floor(c/4), k = c%4, l = (32+2*e+2*i-h-k)%7, m = Math.floor((a+11*h+22*l)/451);
  return Date.UTC(y, Math.floor((h+l-7*m+114)/31)-1, (h+l-7*m+114)%31+1);
}
const SEASONS = {
  xmas:      { hat:'santa', drift:'snow' },                     // 1 to 26 December
  newyear:   { hat:'tophat', burst:'confetti' },                // 31 December and 1 January
  valentine: { hat:'blush', drift:'hearts', burst:'hearts' },   // 14 February
  fools:     { hat:'disguise' },                                // 1 April
  easter:    { hat:'bunny' },                                   // Good Friday to Easter Monday
  solstice:  { hat:'shades' },                                  // 21 June
  pirate:    { hat:'pirate' },                                  // 19 September, Talk Like a Pirate Day
  halloween: { hat:'witch', burst:'embers' },                   // 29 to 31 October
  birthday:  { hat:'party', burst:'sparks' },                   // 5 November: Shoal's No. 1, and Bonfire Night
};
function seasonOn(y, m, d) {
  const md = m*100+d, day = Date.UTC(y,m-1,d), easter = easterSunday(y);
  if (md >= 1201 && md <= 1226) return 'xmas';
  if (md === 1231 || md === 101) return 'newyear';
  if (md === 214) return 'valentine';
  if (md === 401) return 'fools';
  if (day >= easter-2*864e5 && day <= easter+864e5) return 'easter';
  if (md === 621) return 'solstice';
  if (md === 919) return 'pirate';
  if (md >= 1029 && md <= 1031) return 'halloween';
  if (md === 1105) return 'birthday';
  return null;
}
const SEASON = (() => {
  let id = null;
  try { id = new URLSearchParams(location.search).get('season'); } catch (e) {}
  if (id === null) {
    const p = new Intl.DateTimeFormat('en-GB',{ timeZone:'Europe/London', year:'numeric', month:'numeric', day:'numeric' }).formatToParts(new Date());
    const g = t => +p.find(x => x.type === t).value;
    id = seasonOn(g('year'), g('month'), g('day'));
  }
  if (!SEASONS[id]) return { id:null };
  document.documentElement.dataset.season = id;
  return { id, ...SEASONS[id] };
})();

/* ---------- lighting helpers ---------- */
const rgba = (hex, a) => { const n = parseInt(hex.slice(1),16); return `rgba(${n>>16},${n>>8&255},${n&255},${a})`; };
function shade(hex, k) {         // k > 0 lightens toward white, k < 0 darkens toward deep blue
  const n = parseInt(hex.slice(1),16), ch = [n>>16, n>>8&255, n&255], to = k > 0 ? [255,255,255] : [8,14,70], t = Math.abs(k);
  return '#' + ch.map((v,i) => Math.round(v+(to[i]-v)*t).toString(16).padStart(2,'0')).join('');
}
const TEX = {};
function texture(name) {         // small tileable textures, made once
  if (TEX[name]) return TEX[name];
  const N = name === 'grain' ? 128 : 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const c = cv.getContext('2d'), img = c.createImageData(N,N), d = img.data;
  let s = 977; const r = () => (s = (s*16807)%2147483647)/2147483647;
  if (name === 'grain') {
    for (let i=0;i<N*N;i++) { const v = r()*255; d[i*4] = d[i*4+1] = d[i*4+2] = v; d[i*4+3] = 255; }
  } else {               // caustics: bright threads where two cells of a wrapped Worley field meet
    const P = [...Array(14)].map(() => [r()*N, r()*N]);
    for (let y=0;y<N;y++) for (let x=0;x<N;x++) {
      let f1 = 1e9, f2 = 1e9;
      for (const [px,py] of P) {
        let dx = Math.abs(x-px), dy = Math.abs(y-py); if (dx > N/2) dx = N-dx; if (dy > N/2) dy = N-dy;
        const q = dx*dx+dy*dy; if (q < f1) { f2 = f1; f1 = q; } else if (q < f2) f2 = q;
      }
      const e = Math.sqrt(f2)-Math.sqrt(f1), v = Math.pow(Math.max(0,1-e/(N*.075)),1.8);
      const o = (y*N+x)*4; d[o] = 210; d[o+1] = 240; d[o+2] = 255; d[o+3] = v*255;
    }
  }
  c.putImageData(img,0,0);
  return TEX[name] = cv;
}

/* ---------- the sea: light, caustics and drifting things, drawn over the painted water ---------- */
function makeSea(count) { return { count, bits:[], t0:performance.now() }; }
function seaLight(c, sea, x0, y0, W, H, unit, now, dt) {
  c.save(); c.beginPath(); c.rect(x0,y0,W,H); c.clip();
  const t = calm ? 0 : (now-sea.t0)/1000;
  // caustic net and shafts of light, painted small and stretched over the water: they are soft anyway
  const q = 3, w = Math.ceil(W/q), h = Math.ceil(H/q);
  if (!sea.off || sea.off.width !== w || sea.off.height !== h) { sea.off = document.createElement('canvas'); sea.off.width = w; sea.off.height = h; sea.oc = sea.off.getContext('2d'); }
  const o = sea.oc, u = unit/q;
  o.clearRect(0,0,w,h);
  const pat = o.createPattern(texture('caustic'),'repeat'), k = u*2.2/256;
  for (const [a,dx,dy,al] of [[0,7,4,.5],[1,-5,6,.38]]) {   // two layers drifting against each other
    o.save(); o.globalAlpha = al;
    o.translate((t*dx*u/60) % (256*k), (t*dy*u/60) % (256*k)); o.scale(k*(1+a*.31),k*(1+a*.31));
    o.fillStyle = pat; o.fillRect(-512, -512, (w/k)+1024, (h/k)+1024); o.restore();
  }
  for (let i=0;i<4;i++) {                                    // shafts slanting in from the surface
    const sw = Math.sin(t*.25+i*1.7)*.06, x = w*(.12+i*.27+sw), bw = w*(.07+.04*((i*7)%3));
    const g = o.createLinearGradient(0,0,0,h*.95);
    g.addColorStop(0,'rgba(220,240,255,.6)'); g.addColorStop(1,'rgba(220,240,255,0)');
    o.fillStyle = g; o.beginPath();
    o.moveTo(x,0); o.lineTo(x+bw,0); o.lineTo(x+bw*2.2-w*.18,h); o.lineTo(x-w*.18,h); o.closePath(); o.fill();
  }
  c.globalCompositeOperation = 'screen'; c.globalAlpha = .32;
  c.drawImage(sea.off, x0, y0, w*q, h*q);
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  // drifting bubbles, or snow, or hearts
  const kind = SEASON.drift || 'bubble', n = kind === 'snow' ? Math.round(sea.count*2.2) : sea.count;
  if (!calm) {
    while (sea.bits.length < n) sea.bits.push(driftBit(kind, sea.bits.length < n/2 && sea.fresh !== false));
    sea.fresh = false;
    for (let i=sea.bits.length-1;i>=0;i--) {
      const b = sea.bits[i]; b.age += dt;
      b.y += b.v*dt; b.x += Math.sin(b.age*b.sp+b.ph)*b.sw*dt;
      if (b.y < -.08 || b.y > 1.08) sea.bits.splice(i,1);
    }
    for (const b of sea.bits) {
      const x = x0+b.x*W, y = y0+b.y*H, r = b.r*unit;
      c.globalAlpha = Math.min(1,b.age*2)*b.a;
      if (kind === 'snow') {
        const g = c.createRadialGradient(x,y,0,x,y,r); g.addColorStop(0,'rgba(255,255,255,1)'); g.addColorStop(.55,'rgba(255,255,255,.85)'); g.addColorStop(1,'rgba(255,255,255,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x,y,r,0,6.3); c.fill();
      } else if (kind === 'hearts') {
        c.fillStyle = '#ff7fb8'; heart(c,x,y,r*2.4,Math.sin(b.age*b.sp)*.3); c.fill();
      } else {
        c.strokeStyle = 'rgba(235,246,255,.75)'; c.lineWidth = Math.max(1,r*.18);
        c.beginPath(); c.arc(x,y,r,0,6.3); c.stroke();
        c.fillStyle = 'rgba(235,246,255,.18)'; c.fill();
        c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.arc(x-r*.35,y-r*.35,r*.22,0,6.3); c.fill();
      }
    }
    c.globalAlpha = 1;
  }
  c.restore();
}
function driftBit(kind, anywhere) {
  const snow = kind === 'snow', up = !snow;
  return { x:Math.random(), y:anywhere ? Math.random() : (up ? 1.06 : -.06), age:anywhere ? 1 : 0,
    v:(snow ? .035+Math.random()*.05 : -(.04+Math.random()*.07)), r:snow ? .016+Math.random()*.026 : .014+Math.random()*.026,
    sp:1+Math.random()*1.5, ph:Math.random()*6.28, sw:snow ? .03 : .015, a:snow ? .55+Math.random()*.4 : .5+Math.random()*.4 };
}
function heart(c, x, y, r, rot) {
  c.save(); c.translate(x,y); c.rotate(rot||0); c.beginPath();
  c.moveTo(0,r*.35); c.bezierCurveTo(-r*1.1,-r*.25,-r*.45,-r*1.05,0,-r*.4); c.bezierCurveTo(r*.45,-r*1.05,r*1.1,-r*.25,0,r*.35); c.closePath();
  c.restore();
}
// one particle, in whatever shape the day calls for
function particle(c, p, x, y, r) {
  if (p.shape === 'heart') { c.fillStyle = p.col; heart(c,x,y,r*1.5,p.vx*.2); c.fill(); return; }
  if (p.shape === 'confetti') {
    c.save(); c.translate(x,y); c.rotate(p.age*9+p.vx); c.scale(1,Math.cos(p.age*13+p.vy)); c.fillStyle = p.col; c.fillRect(-r*1.1,-r*.55,r*2.2,r*1.1); c.restore(); return;
  }
  if (p.shape === 'spark') {
    c.save(); c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(x,y,0,x,y,r*2.2); g.addColorStop(0,p.col); g.addColorStop(1,rgba(p.col,0));
    c.fillStyle = g; c.beginPath(); c.arc(x,y,r*2.2,0,6.3); c.fill(); c.restore(); return;
  }
  if (p.ring) { c.strokeStyle = p.col; c.lineWidth = Math.max(1,r*.28); c.beginPath(); c.arc(x,y,r*1.2,0,6.3); c.stroke(); return; }
  c.fillStyle = p.col; c.beginPath(); c.arc(x,y,r,0,6.3); c.fill();
  if (r > 3) { c.fillStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.arc(x-r*.3,y-r*.3,r*.3,0,6.3); c.fill(); }
}
const BURST = {
  confetti: { shape:'confetti', cols:['#ffc629','#ff5b3a','#3fe07f','#ff4da6','#f7fbff','#6fb4ff'] },
  hearts:   { shape:'heart', cols:['#ff4da6','#ff7fb8','#f7fbff','#ff2e63'] },
  sparks:   { shape:'spark', cols:['#ffd75e','#ff9a2e','#fff3c4','#ff5b3a'] },
  embers:   { shape:'spark', cols:['#ff8a1f','#ffc629','#b44dff'] },
};
function dress(p, i) {           // gives a burst particle the day's look, now and then
  const b = BURST[SEASON.burst]; if (!b || i%2) return p;
  p.shape = b.shape; p.col = b.cols[i%b.cols.length]; p.ring = false; if (b.shape === 'confetti') { p.g = 2.4; p.life *= 1.6; }
  return p;
}

/* ---------- fish: each pose is painted once into a sprite, with shading, fin rays, scales and a soft shadow ---------- */
const SPR = new Map(), WAGS = 11;
const HAT_DROP = () => HATS[SEASON.hat] && !HATS[SEASON.hat].onEye ? .07 : 0;   // a hat needs a little headroom on the top row
const SPAN = { l:1.75, r:1.45, t:2.15, b:1.5 };    // room around a fish, in fish units, for fins, hats and shadow
function drawFish(c, kind, x, y, size, flip, wag, rot) {
  if (size <= 0) return;
  const px = Math.max(8, Math.pow(2, Math.ceil(Math.log2(size)*3)/3));   // sizes step by about a quarter
  const wi = Math.round((clamp(wag,-1,1)+1)/2*(WAGS-1));
  const key = kind+'|'+px.toFixed(1)+'|'+wi;
  let s = SPR.get(key);
  if (!s) {
    if (SPR.size > 150) SPR.delete(SPR.keys().next().value);
    s = fishSprite(kind, px, wi/(WAGS-1)*2-1); SPR.set(key, s);
  } else if (SPR.size > 40) { SPR.delete(key); SPR.set(key, s); }
  c.save(); c.translate(x,y); if (rot) c.rotate(rot); c.scale(flip*size/px, size/px);
  c.drawImage(s, -SPAN.l*px, -SPAN.t*px);
  c.restore();
}
function fishSprite(kind, px, wag) {
  const Wd = Math.ceil((SPAN.l+SPAN.r)*px), Ht = Math.ceil((SPAN.t+SPAN.b)*px);
  const mk = () => { const cv = document.createElement('canvas'); cv.width = Wd; cv.height = Ht; const c = cv.getContext('2d'); c.translate(SPAN.l*px, SPAN.t*px); c.scale(px,px); c.lineJoin = 'round'; c.lineCap = 'round'; return [cv,c]; };
  const k = FISH[kind], parts = k.parts(wag), hat = HATS[SEASON.hat], spot = SPOTS[kind];
  // the white paper edge, as one piece, so its shadow is one soft shape
  const [ev, e] = mk();
  e.fillStyle = C.foam; e.strokeStyle = C.foam; e.lineWidth = .17;
  for (const [,fn] of parts) { e.beginPath(); fn(e); e.fill(); e.stroke(); }
  if (hat) hatAt(e, hat, spot, k, true);
  const [cv, c] = mk();
  c.save(); c.setTransform(1,0,0,1,0,0);
  c.shadowColor = 'rgba(3,12,70,.45)'; c.shadowBlur = px*.16; c.shadowOffsetY = px*.13;
  c.drawImage(ev,0,0); c.restore();
  // fins: base colour, rays fanning out from the body, a lighter translucent rim
  parts.forEach(([col,fn], i) => {
    const body = i === parts.length-1;
    c.fillStyle = col; c.beginPath(); fn(c); c.fill();
    if (body) return;
    c.save(); c.beginPath(); fn(c); c.clip();
    c.strokeStyle = rgba(shade(col,-.5).slice(0,7), .28); c.lineWidth = .028; c.beginPath();
    for (let a=0;a<6.28;a+=.13) { c.moveTo(Math.cos(a)*.3, Math.sin(a)*.3); c.lineTo(Math.cos(a)*1.5, Math.sin(a)*1.5); }
    c.stroke();
    const g = c.createRadialGradient(0,0,.35,0,0,1.3); g.addColorStop(0,'rgba(255,255,255,0)'); g.addColorStop(1,'rgba(255,255,255,.38)');
    c.fillStyle = g; c.fillRect(-1.6,-1.6,3.2,3.2);
    const d = c.createLinearGradient(0,-1,0,1); d.addColorStop(0,'rgba(255,255,255,.12)'); d.addColorStop(1,'rgba(8,16,80,.22)');
    c.fillStyle = d; c.fillRect(-1.6,-1.6,3.2,3.2);
    c.restore();
  });
  // body: markings, scales, rounded shading and a glossy highlight
  const [ex,ey] = k.eye;
  c.save(); c.beginPath(); k.clip(c); c.clip();
  k.marks(c);
  c.strokeStyle = 'rgba(10,20,90,.08)'; c.lineWidth = .018; c.beginPath();
  for (let row=0, y=-.75; y<.8; y+=.105, row++) for (let x=-.95+(row%2)*.065; x<ex-.12; x+=.13) { c.moveTo(x,y+.07); c.arc(x,y,.07,Math.PI/2,Math.PI*1.5); }
  c.stroke();
  const g = c.createLinearGradient(0,-.75,0,.75);
  g.addColorStop(0,'rgba(255,255,255,.42)'); g.addColorStop(.38,'rgba(255,255,255,.04)'); g.addColorStop(.6,'rgba(8,16,80,0)'); g.addColorStop(1,'rgba(8,16,80,.42)');
  c.fillStyle = g; c.fillRect(-1.5,-1.5,3,3);
  const r = c.createRadialGradient(ex+.15,ey,0,ex+.15,ey,.9); r.addColorStop(0,'rgba(255,255,255,.16)'); r.addColorStop(1,'rgba(255,255,255,0)');
  c.fillStyle = r; c.fillRect(-1.5,-1.5,3,3);
  c.strokeStyle = 'rgba(8,16,80,.26)'; c.lineWidth = .04; c.beginPath(); c.arc(ex+.2,ey+.16,.36,2.15,3.7); c.stroke();
  c.save(); c.translate(ex-.38, ey-.2); c.rotate(-.12);
  const h = c.createRadialGradient(0,0,0,0,0,.34); h.addColorStop(0,'rgba(255,255,255,.62)'); h.addColorStop(1,'rgba(255,255,255,0)');
  c.scale(1,.32); c.fillStyle = h; c.beginPath(); c.arc(0,0,.34,0,6.3); c.fill(); c.restore();
  c.restore();
  // eye: white with a rim, a deep iris and a catchlight
  if (!(hat && hat.hidesEye)) {
    c.fillStyle = C.foam; c.beginPath(); c.arc(ex,ey,.13,0,6.3); c.fill();
    c.strokeStyle = 'rgba(8,16,80,.35)'; c.lineWidth = .02; c.stroke();
    const ir = c.createRadialGradient(ex+.01,ey-.02,0,ex+.025,ey,.08); ir.addColorStop(0,'#3a4fae'); ir.addColorStop(1,C.ink);
    c.fillStyle = ir; c.beginPath(); c.arc(ex+.025,ey,.078,0,6.3); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(ex+.005,ey-.032,.027,0,6.3); c.fill();
    c.beginPath(); c.arc(ex+.06,ey+.03,.012,0,6.3); c.fill();
  }
  if (hat && hat.patch) {   // a pirate's eye patch, its strap running up under the hat
    c.strokeStyle = '#0c0a16'; c.lineWidth = .04; c.beginPath(); c.moveTo(ex-.3,ey-.2); c.lineTo(ex+.26,ey+.18); c.stroke();
    c.fillStyle = '#16131f'; c.beginPath(); c.ellipse(ex,ey,.15,.13,.5,0,6.3); c.fill();
    c.fillStyle = 'rgba(255,255,255,.2)'; c.beginPath(); c.ellipse(ex-.04,ey-.05,.06,.03,.5,0,6.3); c.fill();
  }
  if (hat) hatAt(c, hat, spot, k, false);
  return cv;
}
// where a hat sits on each fish: just behind the eye on the crown of the head, leaning back a little
const SPOTS = [ { x:.34, y:-.46, rot:-.2, s:.95 }, { x:.14, y:-.6, rot:-.18, s:.95 }, { x:.36, y:-.3, rot:-.18, s:.8 }, { x:.42, y:-.26, rot:-.22, s:.76 } ];
function hatAt(c, hat, spot, k, edge) {
  c.save();
  if (hat.onEye) { const z = (hat.zoom||1)*(spot.s*.5+.5); c.translate(k.eye[0], k.eye[1]); c.scale(z, z); }
  else { c.translate(spot.x, spot.y); c.rotate(spot.rot); c.scale(spot.s, spot.s); }
  hat.draw(c, edge);
  c.restore();
}
// paper pieces: on the edge pass each is outlined in white, on the colour pass filled and lit
function piece(c, edge, fill, path, lw = .14) {
  c.beginPath(); path(c);
  if (edge) { c.lineWidth = lw; c.fill(); c.stroke(); return; }
  c.fillStyle = typeof fill === 'function' ? fill(c) : fill; c.fill();
}
const vgrad = (top, bot, y0 = -1, y1 = .1) => c => { const g = c.createLinearGradient(0,y0,0,y1); g.addColorStop(0,top); g.addColorStop(1,bot); return g; };
const fur = (y0, y1) => vgrad('#ffffff', '#cfdcf2', y0, y1);
const HATS = {
  santa: { draw(c, e) {
    const cap = c => { c.moveTo(-.36,0); c.quadraticCurveTo(-.4,-.32,-.33,-.52); c.quadraticCurveTo(-.48,-.56,-.62,-.66); c.quadraticCurveTo(-.42,-1.02,.0,-.9); c.quadraticCurveTo(.24,-.5,.36,0); c.closePath(); };
    piece(c, e, vgrad('#ff4f5a','#b0122c',-.95,0), cap);
    if (!e) { c.save(); c.beginPath(); cap(c); c.clip();
      c.fillStyle = 'rgba(90,0,20,.28)'; c.beginPath(); c.moveTo(-.36,0); c.quadraticCurveTo(-.4,-.32,-.33,-.52); c.quadraticCurveTo(-.48,-.56,-.62,-.66); c.quadraticCurveTo(-.36,-.62,-.2,-.5); c.quadraticCurveTo(-.2,-.2,-.1,0); c.closePath(); c.fill();
      c.fillStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.ellipse(.05,-.55,.05,.2,-.35,0,6.3); c.fill(); c.restore(); }
    piece(c, e, fur(-.16,.12), c => { c.moveTo(-.44,-.1); c.quadraticCurveTo(0,-.2,.44,-.1); c.quadraticCurveTo(.5,.02,.44,.12); c.quadraticCurveTo(0,.04,-.44,.12); c.quadraticCurveTo(-.5,.02,-.44,-.1); c.closePath(); });
    piece(c, e, fur(-.78,-.52), c => { c.arc(-.64,-.66,.14,0,6.3); });
    if (!e) { c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.arc(-.69,-.71,.045,0,6.3); c.fill();
      c.fillStyle = 'rgba(150,170,210,.45)'; for (const [x,y] of [[-.3,0],[-.1,-.04],[.12,-.03],[.3,.02],[-.2,.06],[.2,.07]]) { c.beginPath(); c.arc(x,y,.022,0,6.3); c.fill(); } }
  } },
  party: { draw(c, e) {
    const cone = c => { c.moveTo(-.27,0); c.lineTo(-.03,-.82); c.lineTo(.27,0); c.quadraticCurveTo(0,.07,-.27,0); c.closePath(); };
    piece(c, e, '#ffc629', cone);
    if (!e) { c.save(); c.beginPath(); cone(c); c.clip(); c.fillStyle = '#ff4da6';
      for (let i=-3;i<4;i++) { c.beginPath(); c.moveTo(i*.22-.4,0); c.lineTo(i*.22-.29,0); c.lineTo(i*.22+.15,-.9); c.lineTo(i*.22+.04,-.9); c.closePath(); c.fill(); }
      c.fillStyle = vgrad('rgba(255,255,255,.3)','rgba(10,20,90,.25)',-.8,0)(c); c.fillRect(-.5,-1,1,1.1);
      c.fillStyle = 'rgba(10,20,90,.18)'; c.beginPath(); c.moveTo(-.03,-.82); c.lineTo(.27,0); c.lineTo(.08,.02); c.closePath(); c.fill(); c.restore(); }
    piece(c, e, '#3fe07f', c => { for (let i=0;i<5;i++) { const a = i/5*6.28; c.moveTo(-.03,-.86); c.ellipse(-.03+Math.cos(a)*.07,-.86+Math.sin(a)*.07,.07,.04,a,0,6.3); } });
  } },
  tophat: { draw(c, e) {
    piece(c, e, vgrad('#2c3466','#0b1030',-.8,0), c => { c.moveTo(-.22,-.04); c.lineTo(-.25,-.72); c.quadraticCurveTo(0,-.8,.25,-.72); c.lineTo(.22,-.04); c.closePath(); });
    if (!e) { c.fillStyle = '#ffc629'; c.fillRect(-.23,-.22,.46,.1); c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(-.15,-.68,.05,.42); }
    piece(c, e, vgrad('#3a4380','#0b1030',-.1,.06), c => { c.ellipse(0,-.03,.4,.08,0,0,6.3); });
    if (!e) { c.fillStyle = '#ff5b3a'; star(c,.16,-.3,.09); c.fill(); }
  } },
  witch: { draw(c, e) {
    const cone = c => { c.moveTo(-.28,-.04); c.quadraticCurveTo(-.12,-.5,-.04,-.86); c.quadraticCurveTo(-.2,-.95,-.42,-.86); c.quadraticCurveTo(-.2,-.8,-.08,-.82); c.quadraticCurveTo(.12,-.4,.28,-.04); c.closePath(); };
    piece(c, e, vgrad('#5b3a8c','#24124a',-.9,0), cone);
    piece(c, e, vgrad('#6a47a0','#1d0e3d',-.12,.08), c => { c.ellipse(0,-.02,.56,.11,-.04,0,6.3); });
    if (!e) {
      c.fillStyle = '#ff8a1f'; c.beginPath(); c.moveTo(-.26,-.12); c.lineTo(.26,-.12); c.lineTo(.24,-.22); c.lineTo(-.24,-.22); c.closePath(); c.fill();
      c.strokeStyle = '#ffc629'; c.lineWidth = .035; c.strokeRect(-.06,-.215,.12,.09);
      c.fillStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.ellipse(-.1,-.45,.03,.2,.15,0,6.3); c.fill();
    }
  } },
  bunny: { draw(c, e) {
    for (const [dx,rot,flop] of [[-.13,-.32,0],[.12,.12,1]]) {
      c.save(); c.translate(dx,.02); c.rotate(rot);
      const ear = c => { if (flop) { c.moveTo(-.09,0); c.quadraticCurveTo(-.16,-.5,0,-.62); c.quadraticCurveTo(.3,-.72,.42,-.46); c.quadraticCurveTo(.18,-.5,.09,-.4); c.lineTo(.09,0); c.closePath(); } else c.ellipse(0,-.42,.12,.44,0,0,6.3); };
      piece(c, e, fur(-.9,0), ear);
      if (!e) { c.fillStyle = vgrad('#ffb3d1','#ff7fb0',-.8,0)(c); c.beginPath(); if (flop) { c.moveTo(-.03,-.06); c.quadraticCurveTo(-.08,-.45,.02,-.54); c.quadraticCurveTo(.2,-.6,.3,-.48); c.quadraticCurveTo(.12,-.46,.04,-.36); c.closePath(); } else c.ellipse(0,-.42,.055,.33,0,0,6.3); c.fill(); }
      c.restore();
    }
  } },
  pirate: { hidesEye:true, draw(c, e) {
    piece(c, e, vgrad('#2c2a3a','#0c0a16',-.6,0), c => { c.moveTo(-.48,0); c.quadraticCurveTo(-.5,-.3,-.3,-.34); c.quadraticCurveTo(-.15,-.62,0,-.6); c.quadraticCurveTo(.15,-.62,.3,-.34); c.quadraticCurveTo(.5,-.3,.48,0); c.quadraticCurveTo(0,-.12,-.48,0); c.closePath(); });
    if (!e) {
      c.strokeStyle = '#ffc629'; c.lineWidth = .04; c.beginPath(); c.moveTo(-.44,-.04); c.quadraticCurveTo(0,-.16,.44,-.04); c.stroke();
      c.fillStyle = C.foam; c.beginPath(); c.arc(0,-.34,.085,0,6.3); c.fill(); c.fillRect(-.05,-.3,.1,.07);
      c.fillStyle = '#0c0a16'; c.beginPath(); c.arc(-.03,-.35,.022,0,6.3); c.arc(.03,-.35,.022,0,6.3); c.fill();
    }
  }, patch:true },
  shades: { onEye:true, zoom:1.45, draw(c, e) {
    piece(c, e, '#151a3a', c => { c.moveTo(-.12,0); c.lineTo(-.55,-.04); }, .1);
    if (!e) { c.strokeStyle = '#151a3a'; c.lineWidth = .05; c.beginPath(); c.moveTo(-.1,-.03); c.lineTo(-.55,-.06); c.stroke(); }
    piece(c, e, c => { const g = c.createLinearGradient(0,-.15,0,.15); g.addColorStop(0,'#3d4a8f'); g.addColorStop(.5,'#10153a'); g.addColorStop(1,'#ff5b9a'); return g; }, c => { c.moveTo(-.18,-.12); c.lineTo(.22,-.12); c.quadraticCurveTo(.24,.16,.02,.16); c.quadraticCurveTo(-.2,.16,-.18,-.12); c.closePath(); });
    if (!e) { c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.moveTo(-.1,-.08); c.lineTo(-.02,-.08); c.lineTo(-.1,.06); c.closePath(); c.fill(); }
  } },
  blush: { onEye:true, draw(c, e) {   // rosy cheeks and a little heart
    if (e) return;
    const g = c.createRadialGradient(.08,.22,0,.08,.22,.2); g.addColorStop(0,'rgba(255,80,150,.75)'); g.addColorStop(1,'rgba(255,80,150,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(.08,.22,.2,.13,0,0,6.3); c.fill();
    c.fillStyle = '#ff2e63'; heart(c,-.06,-.4,.24,-.25); c.fill();
    c.fillStyle = 'rgba(255,255,255,.6)'; c.beginPath(); c.arc(-.12,-.42,.03,0,6.3); c.fill();
  } },
  disguise: { onEye:true, zoom:1.15, draw(c, e) {
    piece(c, e, '#151a3a', c => { c.arc(0,0,.19,0,6.3); }, .12);
    if (!e) { c.fillStyle = 'rgba(200,230,255,.25)'; c.beginPath(); c.arc(0,0,.15,0,6.3); c.fill(); }
    if (!e) { c.strokeStyle = '#151a3a'; c.lineWidth = .05; c.beginPath(); c.arc(0,0,.17,0,6.3); c.stroke(); c.beginPath(); c.moveTo(-.17,-.02); c.lineTo(-.5,-.05); c.stroke();
      c.strokeStyle = '#2a1a10'; c.lineWidth = .07; c.beginPath(); c.moveTo(-.16,-.26); c.quadraticCurveTo(0,-.36,.18,-.24); c.stroke(); }
    piece(c, e, vgrad('#4a2c18','#1c0e06',.1,.35), c => { c.moveTo(.06,.2); c.quadraticCurveTo(.2,.12,.36,.2); c.quadraticCurveTo(.36,.36,.22,.36); c.quadraticCurveTo(.16,.28,.1,.34); c.quadraticCurveTo(-.06,.4,-.1,.28); c.quadraticCurveTo(-.06,.2,.06,.2); c.closePath(); });
  } },
};
function star(c, x, y, r) {
  c.beginPath(); for (let i=0;i<10;i++) { const a = i/10*6.2832-Math.PI/2, q = i%2 ? r*.45 : r; i ? c.lineTo(x+Math.cos(a)*q, y+Math.sin(a)*q) : c.moveTo(x+Math.cos(a)*q, y+Math.sin(a)*q); } c.closePath();
}
function drawRock(c,x,y,size,ch) {
  const sh = SHAPES[ch.charCodeAt(0)%16];
  c.save(); c.shadowColor = 'rgba(3,12,70,.45)'; c.shadowBlur = size*.12; c.shadowOffsetY = size*.06;
  const g = c.createLinearGradient(x,y-size*.7,x,y+size*.7); g.addColorStop(0,'#90a3d4'); g.addColorStop(1,'#55679e');
  c.fillStyle = g; blob(c,x,y,size*.74,sh); c.fill(); c.restore();
  c.fillStyle = 'rgba(255,255,255,.18)'; blob(c,x-size*.06,y-size*.08,size*.55,sh); c.fill();
  c.fillStyle = C.deep; c.font = `${size*.72}px ${tileFont}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(ch.toUpperCase(), x, y+size*.04);
}
const tileFont = "'Rammetto One','Arial Black',sans-serif";
const fx = [], ripples = [];
function splash(t) {
  const x = t%4, y = t>>2;
  ripples.push({ x, y, t:performance.now() });
  for (let i=0;i<10;i++) { const a = i/10*6.28; fx.push({ x:x, y:y, vx:Math.cos(a)*(1.1+Math.random()), vy:Math.sin(a)*(1.1+Math.random())-.7, g:3, r:.022+Math.random()*.03, life:.5+Math.random()*.2, age:0, col:C.foam }); }
}
function burst(cx, cy, n, kind) {
  const cols = kind === undefined || kind < 0 ? [C.foam] : [FISH[kind].parts(0).slice(-1)[0][0], C.foam, C.sun];
  for (let i=0;i<n;i++) { const a = Math.random()*6.28, v = .6+Math.random()*1.5; fx.push(dress({ x:cx, y:cy, vx:Math.cos(a)*v, vy:Math.sin(a)*v-.6, g:-1, r:.03+Math.random()*.05, life:.45+Math.random()*.4, age:0, col:cols[i%cols.length], ring:i%3===0 }, i)); }
}
function sizeBoard() {
  const dpr = Math.min(window.devicePixelRatio||1, 3);
  const css = B.cv.clientWidth || 360;
  const S = Math.round(css*dpr);
  if (B.cv.width !== S) { B.cv.width = S; B.cv.height = S; }
  B.S = S; B.cell = S/4;
  const off = document.createElement('canvas'); off.width = off.height = S;
  paintWater(off.getContext('2d'), S, S, B.cell, (G.idx||0)*131+7);
  B.bg = off;
}
const easeOutBack = t => { const k = 1.70158; t -= 1; return 1+(k+1)*t*t*t+k*t*t; };
function draw(now, dt) {
  const c = B.ctx, S = B.S, cell = B.cell;
  if (!S || !G.pz) return;
  c.clearRect(0,0,S,S);
  c.drawImage(B.bg,0,0);
  seaLight(c, B.sea, 0, 0, S, S, cell, now, dt);
  const cen = i => [((i%4)+.5)*cell, ((i>>2)+.5)*cell];

  for (let i=ripples.length-1;i>=0;i--) {
    const r = ripples[i], t = (now-r.t)/700;
    if (t >= 1) { ripples.splice(i,1); continue; }
    c.strokeStyle = C.foam; c.globalAlpha = .7*(1-t); c.lineWidth = cell*.03*(1-t)+1;
    c.beginPath(); c.arc((r.x+.5)*cell,(r.y+.5)*cell,cell*(.2+.45*t),0,6.3); c.stroke();
  }
  c.globalAlpha = 1;

  // advance wash-aways
  const R = cell*.355, W0 = cell*.25;
  for (const e in G.dying) {
    const t = (now-G.dying[e])/420;
    if (t >= 1) { delete G.dying[e]; delete G.width[e]; }
    else G.width[e] = 1-t*t;
  }
  const tileScale = t => {
    const tile = G.tiles[t];
    if (tile.on) return 1;
    if (tile.sinkAt === undefined) return tile.sink >= 1 ? 0 : 1;
    const k = clamp((now-tile.sinkAt)/260,0,1);
    if (k >= 1) { tile.sink = 1; return 0; }
    return 1-k*k;
  };
  const eachEdge = fn => { for (const e in G.width) { const [a,b] = EDGE[e], [ax,ay] = cen(a), [bx,by] = cen(b), w = G.width[e]; fn(ax,ay,bx,by,w); } };
  const layer = (dx,dy,col) => {
    c.strokeStyle = col; c.fillStyle = col; c.lineCap = 'round';
    eachEdge((ax,ay,bx,by,w) => {
      c.lineWidth = W0*(.4+.6*w);
      const mx = (ax+bx)/2, my = (ay+by)/2;
      c.globalAlpha = Math.min(1,w*2);
      c.beginPath(); c.moveTo(ax+dx,ay+dy); c.lineTo(ax+dx+(mx-ax)*w,ay+dy+(my-ay)*w); c.moveTo(bx+dx,by+dy); c.lineTo(bx+dx+(mx-bx)*w,by+dy+(my-by)*w); c.stroke();
    });
    c.globalAlpha = 1;
    for (let i=0;i<16;i++) {
      const s = tileScale(i); if (s <= 0) continue;
      const [x,y] = cen(i); blob(c,x+dx,y+dy,R*s,SHAPES[i]); c.fill();
    }
  };
  // paper lifted off the sea: a soft shadow under the flat cut-paper one
  c.save(); c.shadowColor = 'rgba(2,8,60,.5)'; c.shadowBlur = cell*.09; c.shadowOffsetY = cell*.035;
  layer(cell*.028,cell*.036,C.deep); c.restore();
  const sandLit = c.createLinearGradient(0,0,S*.35,S);
  sandLit.addColorStop(0,'#fff0c9'); sandLit.addColorStop(.5,C.sand); sandLit.addColorStop(1,'#f6c97c');
  layer(0,0,sandLit);
  for (let i=0;i<16;i++) {       // each tile domed a little: light upper left, warm shade lower right
    const s = tileScale(i); if (s <= 0) continue;
    const [x,y] = cen(i), rr = R*s;
    const hl = c.createRadialGradient(x-rr*.38,y-rr*.42,0,x-rr*.2,y-rr*.2,rr*1.25);
    hl.addColorStop(0,'rgba(255,255,255,.55)'); hl.addColorStop(.55,'rgba(255,255,255,0)'); hl.addColorStop(.8,'rgba(190,110,30,0)'); hl.addColorStop(1,'rgba(190,110,30,.22)');
    c.fillStyle = hl; blob(c,x,y,rr,SHAPES[i]); c.fill();
  }
  c.save(); c.globalCompositeOperation = 'multiply'; c.globalAlpha = .07;
  c.fillStyle = c.createPattern(texture('grain'),'repeat'); c.fillRect(0,0,S,S); c.restore();

  // live tiles, trace, letters
  const inPath = new Set(G.path), offset = i => {
    const t = G.tiles[i]; let dx = 0, dy = 0;
    if (t.hop >= 0) { const k = (now-t.hop)/300; if (k >= 0 && k < 1) dy = -Math.sin(k*3.1416)*cell*.13; else if (k >= 1) t.hop = -1; }
    if (t.shake >= 0) { const k = (now-t.shake)/260; if (k < 1) dx = Math.sin(k*18)*cell*.03*(1-k); else t.shake = -1; }
    return [dx,dy];
  };
  for (const i of G.path) {
    const [x,y] = cen(i), g = c.createRadialGradient(x-R*.35,y-R*.4,0,x,y,R*1.1);
    g.addColorStop(0,'#ffe68a'); g.addColorStop(1,'#ffb81f');
    c.fillStyle = g; blob(c,x,y,R*1.02,SHAPES[i]); c.fill();
  }
  const ribbon = (path,col) => {
    if (path.length < 2) return;
    c.save(); c.strokeStyle = col; c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = cell*.13;
    c.shadowColor = rgba(col,.55); c.shadowBlur = cell*.08;
    c.beginPath(); path.forEach((t,i) => { const [x,y] = cen(t); i ? c.lineTo(x,y) : c.moveTo(x,y); }); c.stroke();
    c.shadowColor = 'transparent'; c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = cell*.035;
    c.beginPath(); path.forEach((t,i) => { const [x,y] = cen(t); i ? c.lineTo(x,y-cell*.025) : c.moveTo(x,y-cell*.025); }); c.stroke();
    c.restore();
  };
  ribbon(G.path, C.coral);
  if (G.flash) {
    const t = (now-G.flash.t)/380;
    if (t >= 1) G.flash = null;
    else { c.globalAlpha = 1-t; ribbon(G.flash.path, C.sun); c.globalAlpha = 1; }
  }
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `${cell*.4}px ${tileFont}`;
  for (let i=0;i<16;i++) {
    const s = tileScale(i); if (s <= 0) continue;
    const [x,y] = cen(i), [dx,dy] = offset(i);
    c.save(); c.translate(x+dx,y+dy+cell*.015); c.scale(s,s);
    const ch = G.tiles[i].ch.toUpperCase();
    c.fillStyle = 'rgba(255,255,255,.7)'; c.fillText(ch,0,cell*.014);      // pressed into the paper
    c.fillStyle = inPath.has(i) && G.path[G.path.length-1] === i ? '#7a1420' : C.ink;
    c.fillText(ch,0,0);
    c.restore();
  }

  // fish
  const ease = Math.min(1, dt*11);
  const sorted = [...G.fish].sort((p,q) => p.y-q.y);
  for (const f of sorted) {
    f.x += (f.tx-f.x)*ease;
    const fall = f.ty-f.y; f.vy = (f.vy||0) + 26*dt;
    if (fall > .002) { f.y = Math.min(f.ty, f.y + f.vy*dt); if (f.y >= f.ty) f.vy = -f.vy*.22; } else { f.y += fall*ease; f.vy = 0; }
    let sc = 1, bob = 0, ang = 0;
    const size = cell*.36;
    if (f.born > 0) { const k = clamp((now-f.born)/420,0,1); sc *= k >= 1 ? 1 : Math.max(0,easeOutBack(k)); bob -= (1-k)*cell*.35*Math.sin(k*3.14); }
    if (f.bounce) { const k = (now-f.bounce)/520; if (k > 0 && k < 1) { bob -= Math.abs(Math.sin(k*6.28))*cell*.16*(1-k); } else if (k >= 1) f.bounce = 0; }
    if (f.jolt >= 0) { const k = (now-f.jolt)/320; if (k < 1) ang = Math.sin(k*20)*.3*(1-k); else f.jolt = -1; }
    if (f.pop >= 0) { const k = (now-f.pop)/170; if (k >= 1) continue; if (k > 0) sc *= 1+k*.5; }
    if (G.hover && G.hover.has(f)) sc *= 1.1;
    if (!calm) bob += Math.sin(now/620+f.wob)*cell*.02;
    const x = (f.x+.5)*cell, y = (f.y+.5+(f.kind < 0 ? 0 : HAT_DROP()))*cell+bob;
    if (f.kind < 0) { drawRock(c,x,y,cell*.5,f.ch); continue; }
    const wag = calm ? 0 : Math.sin(now/170+f.wob*3);
    drawFish(c,f.kind,x,y,size*sc*(f.kind===3?1.02:f.kind===2?.95:1),f.flip,wag,ang);
  }
  c.globalAlpha = 1;
  if (G.phase === 'fish' && G.kc && document.activeElement === B.cv) {
    c.strokeStyle = C.sun; c.lineWidth = Math.max(3, cell*.05);
    c.beginPath(); c.roundRect(G.kc.c*cell+cell*.06, G.kc.row*cell+cell*.06, cell*.88, cell*.88, cell*.18); c.stroke();
  }

  // particles
  for (let i=fx.length-1;i>=0;i--) {
    const p = fx[i]; p.age += dt;
    if (p.age >= p.life) { fx.splice(i,1); continue; }
    p.vy += p.g*dt; p.x += p.vx*dt; p.y += p.vy*dt;
    const k = 1-p.age/p.life, x = (p.x+.5)*cell, y = (p.y+.5)*cell, r = p.r*cell*(.5+k*.5);
    c.globalAlpha = Math.min(1,k*2);
    particle(c, p, x, y, r);
  }
  c.globalAlpha = 1;
}
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(.05,(now-lastT)/1000); lastT = now;
  if ($('frenzy').hidden) { draw(now,dt); tickClock(); } else Frenzy.step(now,dt);
  requestAnimationFrame(frame);
}
let clockShown = '';
function tickClock() {
  const el = $('clock'); if (!el) return;
  const s = fmt(elapsed());
  if (s !== clockShown) { el.textContent = s; clockShown = s; }
}
new ResizeObserver(() => { if (G.pz) sizeBoard(); }).observe(B.cv);

/* ---------- DOM panels ---------- */
function renderReadout() {
  const el = $('readout');
  if (G.path.length && !(G.msg && G.msg.cls === 'bad')) {
    const letters = G.path.map(t => G.pz.letters[t]);
    el.innerHTML = `<div class="trail${letters.length>8?' long':''}">${letters.map(l => `<span>${l}</span>`).join('')}</div>`;
    return;
  }
  if (G.msg) { el.innerHTML = `<div class="msg ${G.msg.cls}">${esc(G.msg.text)}</div>`; return; }
  el.innerHTML = `<div class="msg">${esc(restingLine())}</div>`;
}
function restingLine() {
  if (G.phase === 'words') {
    if (!G.found.length) return 'Trace along the paths to spell words of four letters or more';
    const left = G.pz.words.length - G.found.length;
    return left === 1 ? 'One word left' : `${left} words left`;
  }
  if (G.cleared && !G.fish.length) return 'Shoal cleared. You unlocked the Frenzy';
  if (G.stuck) {
    if (G.stuck.rocks) return 'Rocks stay put, so this shoal cannot be cleared';
    const n = G.stuck.left, f = n === 1 ? '1 fish left' : `${n} fish left`;
    return G.stuck.can ? `${f}. This shoal can be cleared, so try another order` : `${f}. No order clears this shoal. The fish depend on how you solve the board`;
  }
  return 'Tap two or more touching fish of the same colour. Diagonals count';
}
function renderActions() {
  const el = $('actions'), html = [];
  if (G.phase === 'words') {
    if (G.confirm) {
      html.push(`<button class="btn go" id="a-reveal">Reveal the remaining words</button><button class="btn quiet" id="a-keep">Keep playing</button>`);
    } else {
      if (G.path.length >= 4 && !P.down) html.push(`<button class="btn go" id="a-enter">Enter word</button>`);
      else if (G.path.length) html.push(`<button class="btn quiet" id="a-clear">Clear</button>`);
      else html.push(`<button class="btn quiet" id="a-done">I’m done</button>`);
    }
  } else {
    if (G.cleared) html.push(`<button class="btn frenzy" id="a-frenzy">Play the Frenzy</button>`);
    if ((G.fish.length < 16 || G.stuck) && G.layout.some(l => l.kind >= 0)) html.push(`<button class="btn" id="a-reset">Put the fish back</button>`);
  }
  el.innerHTML = html.join('');
}
function renderSide() {
  const el = $('side'), pz = G.pz, foundSet = new Set(G.found);
  const byLen = {};
  pz.words.forEach(w => { const b = byLen[w.length] || (byLen[w.length] = { all:0, left:0 }); b.all++; if (!foundSet.has(w)) b.left++; });
  const dots = [...pz.words].sort((a,b) => (a===pz.star)-(b===pz.star)).map(w => w);
  const fCount = G.found.length;
  const nonStarFound = G.found.filter(w => w !== pz.star).length;
  const bubbles = dots.map((w,i) => {
    if (w === pz.star) return `<li class="star${foundSet.has(w)?' on':''}"></li>`;
    return `<li class="${i < nonStarFound ? 'on' : ''}"></li>`;
  }).join('');
  const lens = Object.keys(byLen).map(Number).sort((a,b) => a-b).map(l => {
    const b = byLen[l];
    return `<li class="${b.left?'':'done'}">${l} letters: <b>${b.left}</b></li>`;
  }).join('');
  const shown = [...G.found].reverse().map(w => `<li class="${[w===pz.star?'star':'', G.fresh.has(w)?'fresh':''].join(' ').trim()}">${w}</li>`);
  const missed = G.phase === 'fish' ? pz.words.filter(w => !foundSet.has(w)).map(w => `<li class="missed">${w}</li>`) : [];
  let top = '';
  if (G.phase === 'words') {
    top = `<div>
      <div class="count"><strong>${fCount} of ${pz.words.length}</strong> words<span class="clock" id="clock">${fmt(elapsed())}</span></div>
      <ul class="bubbles" aria-hidden="true">${bubbles}</ul>
    </div>
    <ul class="lens" aria-label="Words left by length">${lens}</ul>`;
  } else {
    const allFound = fCount === pz.words.length;
    const heading = G.cleared ? 'Shoal cleared' : allFound ? `All ${fCount} words found` : `${fCount} of ${pz.words.length} words`;
    const streak = saved.streak > 1 && G.idx === today ? `<p>${saved.streak} days in a row.</p>` : '';
    top = `<div class="card" id="results">
      <h2>${heading}</h2>
      <dl class="stats">
        <div><dt>Time</dt><dd>${G.gave ? 'Gave up' : fmt(elapsed())}</dd></div>
        <div><dt>Star word</dt><dd>${G.starAt != null ? fmt(G.starAt) : 'Missed'}</dd></div>
        <div><dt>Score</dt><dd id="score">${totalScore()}</dd></div>
      </dl>
      ${frenzyTop() ? `<p>Best Frenzy: ${frenzyTop()}.</p>` : ''}${streak}
      <div class="row">
        <button class="btn" id="a-copy">Copy result</button>
        <button class="btn" id="a-next">Another board</button>
        ${G.idx !== today ? '<button class="btn" id="a-today">Today’s board</button>' : ''}
      </div>
    </div>`;
  }
  const empty = !shown.length && !missed.length ? `<p class="empty">Words you find land here. The longest gets a star.</p>` : '';
  el.innerHTML = `${top}<div class="words"><h2>${G.phase==='fish' && missed.length ? 'Words' : 'Found'}</h2>${empty}<ul class="chips">${shown.join('')}${missed.join('')}</ul></div>`;
}
function renderHeader() {
  const dayN = dayNumber() + 1;
  const part = o => new Intl.DateTimeFormat('en-GB',{ timeZone:'Europe/London', ...o }).format(new Date());
  $('dateline').innerHTML = G.idx === today ? `<b>No. ${dayN}</b><span class="wd">${part({ weekday:'long' })} </span>${part({ day:'numeric', month:'long' })}` : `<b>Extra board</b>Board E${G.idx+1}`;
}
function renderAll() { renderHeader(); renderReadout(); renderActions(); renderSide(); describeBoard(); clockShown = ''; }

function shareText() {
  const pz = G.pz, rows = [];
  for (let r=0;r<4;r++) rows.push(G.layout.slice(r*4,r*4+4).map(l => l.kind < 0 ? '⬜' : FISH[l.kind].emoji).join(''));
  const label = G.idx === today ? `Shoal No. ${dayNumber()+1}` : 'Shoal extra board';
  const lines = [label, `${G.found.length}/${pz.words.length} words${G.gave ? '' : ' in ' + fmt(elapsed())}`];
  if (G.starAt != null) lines.push(`⭐ at ${fmt(G.starAt)}`);
  lines.push(...rows);
  if (G.cleared) lines.push(frenzyTop() ? `Shoal cleared, Frenzy ${frenzyTop()}` : 'Shoal cleared');
  return lines.join('\n');
}
document.addEventListener('click', async e => {
  const id = e.target.id; if (!id) return;
  Sound.wake();
  if (id === 'a-enter') trySubmit();
  else if (id === 'a-clear') { G.path = []; renderReadout(); renderActions(); }
  else if (id === 'a-done') { G.confirm = true; renderActions(); }
  else if (id === 'a-keep') { G.confirm = false; renderActions(); }
  else if (id === 'a-reveal') { G.confirm = false; giveUp(); }
  else if (id === 'a-reset') { resetFish(false); renderAll(); }
  else if (id === 'a-frenzy') Frenzy.open();
  else if (id === 'a-next') loadPuzzle(pickExtra());
  else if (id === 'a-today') loadPuzzle(today);
  else if (id === 'a-copy') {
    const btn = e.target, text = shareText();
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
    catch (err) { btn.textContent = 'Copy failed'; const p = document.createElement('pre'); p.textContent = text; p.style.cssText = 'margin:0;-webkit-user-select:all;user-select:all;white-space:pre-wrap'; btn.closest('.card').append(p); }
  }
});
function dayNumber() {
  const p = new Intl.DateTimeFormat('en-GB',{ timeZone:'Europe/London', year:'numeric', month:'numeric', day:'numeric' }).formatToParts(new Date());
  const g = t => +p.find(x => x.type === t).value;
  return Math.max(0, Math.round((Date.UTC(g('year'),g('month')-1,g('day'))-EPOCH)/864e5));
}
function pickExtra() {
  const n = PUZZLES.length; let i = 0, tries = 0;
  do { i = Math.floor(Math.random()*n); tries++; } while ((saved.p[i] || i === today || Math.abs(i-today) < 30) && tries < 400);
  return i;
}
let helpFrom = null;
const openHelp = () => { helpFrom = document.activeElement; $('help').hidden = false; $('help-close').focus(); };
const closeHelp = () => { $('help').hidden = true; saved.seen = 1; persist(); (helpFrom && helpFrom !== document.body ? helpFrom : B.cv).focus(); helpFrom = null; };
$('btn-help').onclick = openHelp;
$('help-close').onclick = closeHelp;
$('help').addEventListener('click', e => { if (e.target === $('help')) closeHelp(); });

/* ---------- sound: everything is synthesised after the first tap ----------
   iOS Safari is fussy about Web Audio. It only starts a context from a touchend, click or keydown
   (not pointerdown or touchstart), it parks the context as "interrupted" after a call, Siri or a trip
   to the home screen, and older versions stay silent until a sound actually plays inside a gesture.
   So every gesture nudges the context back to running and plays a one-sample silent buffer. */
const Sound = (() => {
  let ac = null, primed = false, on = saved.mute ? false : true;
  const A = window.AudioContext || window.webkitAudioContext;
  const resume = () => { if (ac && ac.state !== 'running' && ac.state !== 'closed') { try { const p = ac.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) {} } };
  const prime = () => {   // a silent sample played inside the gesture is what finally unlocks older iOS
    try { const s = ac.createBufferSource(); s.buffer = ac.createBuffer(1,1,ac.sampleRate); s.connect(ac.destination); s.start(0); primed = true; } catch (e) {}
  };
  const wake = () => {
    if (!A) return;
    if (!ac || ac.state === 'closed') { try { ac = new A(); primed = false; } catch (e) { ac = null; return; } }
    if (ac.state !== 'running' || !primed) { resume(); prime(); }
  };
  for (const type of ['touchend','pointerup','click','keydown']) document.addEventListener(type, wake, { capture:true, passive:true });
  // coming back to the tab: try straight away, and the next tap finishes the job if iOS says no
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
  window.addEventListener('pageshow', resume);
  const notes = [392,440,523.3,587.3,659.3,784,880,1046.5,1174.7];
  const tone = (f,d,type='sine',g=.12,when=0,to=0) => {
    if (!ac || !on) return;
    if (ac.state !== 'running') resume();
    const t = ac.currentTime+when, o = ac.createOscillator(), a = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f,t); if (to) o.frequency.exponentialRampToValueAtTime(to,t+d);
    a.gain.setValueAtTime(0,t); a.gain.linearRampToValueAtTime(g,t+.008); a.gain.exponentialRampToValueAtTime(.0008,t+d);
    o.connect(a).connect(ac.destination); o.start(t); o.stop(t+d+.02);
  };
  const noise = (d,g,freq) => {
    if (!ac || !on) return;
    if (ac.state !== 'running') resume();
    const n = Math.floor(ac.sampleRate*d), buf = ac.createBuffer(1,n,ac.sampleRate), data = buf.getChannelData(0);
    for (let i=0;i<n;i++) data[i] = (Math.random()*2-1)*(1-i/n);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), a = ac.createGain();
    s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; a.gain.value = g;
    s.connect(f).connect(a).connect(ac.destination); s.start();
  };
  return {
    wake,
    step(i) { tone(notes[Math.min(i,8)],.1,'triangle',.1); },
    word(len) { [0,2,4,5,7].slice(0,Math.min(5,len-1)).forEach((n,i) => tone(notes[n]*1.0,.16,'triangle',.11,i*.07)); },
    nope() { tone(170,.14,'sine',.08,0,120); },
    bubble() { tone(420,.12,'sine',.11,0,900); },
    pop(i) { tone(320+i*60,.09,'sine',.14,0,1200+i*90); },
    splash() { noise(.22,.12,1700); tone(240,.14,'sine',.06,0,620); },
    fanfare() { [0,2,4,5,7,8].forEach((n,i) => tone(notes[n],.2,'triangle',.11,i*.09)); },
    toggle() { on = !on; saved.mute = !on; persist(); return on; },
    get on() { return on; },
  };
})();
function syncSound() {
  $('btn-sound').setAttribute('aria-label', Sound.on ? 'Turn sound off' : 'Turn sound on');
  $('snd-path').setAttribute('d', Sound.on ? 'M4 9v6h4l5 4V5L8 9H4zm12.5 3a4 4 0 0 0-2-3.5v7a4 4 0 0 0 2-3.5z' : 'M4 9v6h4l5 4V5L8 9H4zm11.6.2-1.4 1.4 1.8 1.8-1.8 1.8 1.4 1.4 1.8-1.8 1.8 1.8 1.4-1.4-1.8-1.8 1.8-1.8-1.4-1.4-1.8 1.8z');
}
$('btn-sound').onclick = () => { Sound.wake(); Sound.toggle(); syncSound(); };
syncSound();

/* ---------- the Frenzy ----------
   Two styles. Pop (the standard): a short burst of popping matching fish while new ones drop in from the top.
   Swim (a setting, chosen on the start screen): lead the shoal to food and dodge the barracuda. */
const Frenzy = (() => {
  const cv = $('fz'), c = cv.getContext('2d');
  let W=0, H=0, U=0, bg=null, F=null, last=0, idle=null, lastNow=0;
  const sea = makeSea(10), popSea = makeSea(7);
  const DUR = 30, DUR_POP = 12;
  const pg = { S:0, cell:0, ox:0, oy:0, img:null };          // the pop board's place on screen
  const ULTRA = cssv('--ultra');
  const mode = () => saved.fzm === 'swim' ? 'swim' : 'pop';
  // All-time best for each Frenzy style, across every board. The per-board bests feed the score and
  // share text; this one decides "New best". Older saves start from the best board on record.
  function record(key, perBoard, total) {
    if (saved[key] == null) saved[key] = Math.max(0, ...Object.values(saved.p).map(b => b[perBoard] || 0));
    const prev = saved[key];
    if (total > prev) saved[key] = total;
    return prev > 0 && total > prev;   // a first ever Frenzy has no record to beat
  }
  function size() {
    const dpr = Math.min(window.devicePixelRatio||1,2.5);
    W = Math.round(cv.clientWidth*dpr); H = Math.round(cv.clientHeight*dpr); U = Math.min(W,H);
    cv.width = W; cv.height = H;
    bg = document.createElement('canvas'); bg.width = W; bg.height = H;
    paintWater(bg.getContext('2d'),W,H,Math.max(U/4,120*dpr),4242);
    const top = 66*dpr, bottom = 58*dpr, S = Math.floor(Math.max(120, Math.min(W-32*dpr, H-top-bottom, 620*dpr)));
    Object.assign(pg, { S, cell:S/4, ox:Math.round((W-S)/2), oy:Math.round(top+Math.max(0,(H-top-bottom-S)/2)) });
    pg.img = document.createElement('canvas'); pg.img.width = pg.img.height = S;
    paintWater(pg.img.getContext('2d'),S,S,pg.cell,(G.idx||0)*131+7);
  }
  addEventListener('resize', () => { if (!$('frenzy').hidden) size(); });
  // The score card comes up mid-tap, so its buttons wait a moment before they take a tap (or Enter)
  const HOLD = 1300; let holdT = 0;
  function card(title, text, go, hold = 0) {
    const k = $('fz-card'), bs = k.querySelectorAll('button');
    $('fz-title').textContent = title; $('fz-text').textContent = text; $('fz-go').textContent = go;
    clearTimeout(holdT); k.hidden = false;
    const ready = () => { k.classList.remove('hold'); bs.forEach(b => b.disabled = false); $('fz-go').focus(); };
    if (!hold) return ready();
    k.classList.add('hold'); bs.forEach(b => b.disabled = true);
    holdT = setTimeout(ready, hold);
  }
  function open() {
    try { getSelection().removeAllRanges(); } catch (e) {}
    $('frenzy').hidden = false; size(); intro();
  }
  function intro() {
    const pop = mode() === 'pop';
    F = null;
    $('fz-score').textContent = '0'; $('fz-time').textContent = pop ? DUR_POP : DUR; $('fz-bar').style.transform = 'scaleX(1)';
    $('fz-mode').textContent = pop ? 'Switch to the Swim Frenzy' : 'Switch to the Pop Frenzy';
    cv.setAttribute('aria-label', pop ? 'Frenzy mini game. Tap matching fish to pop them.' : 'Frenzy mini game. Lead your shoal to the food.');
    if (pop) {
      $('fz-spell').innerHTML = ''; idle = newPop();
      card('The Frenzy', `Pop as many fish as you can in ${DUR_POP} seconds. Your shoal starts as you left it, and new fish drop in from the top as you pop. The clock starts on your first pop.`, 'Start the Frenzy');
    } else {
      speller();
      card('The Swim Frenzy', `Your whole shoal is hungry. Drag to lead it to the food for ${DUR} seconds. Eat the letters of the star word in order for bonus time, and swerve away from the barracuda.`, 'Start the Frenzy');
    }
  }

  /* ----- Pop Frenzy ----- */
  const rnd4 = () => Math.floor(Math.random()*4);
  const mkFish = (kind,y) => ({ kind, y, ty:y, vy:0, wob:Math.random()*6.28, flip:Math.random()<.5 ? 1 : -1, jolt:-1 });
  function newPop() {     // columns run bottom to top, starting from the shoal the word game left behind
    const cols = [[],[],[],[]];
    for (let x=0;x<4;x++) for (let r=3;r>=0;r--) { const k = G.layout[r*4+x].kind; cols[x].push(mkFish(k < 0 ? rnd4() : k, r)); }
    return { mode:'pop', cols, dying:[], bits:[], pops:[], left:DUR_POP, t:0, running:false, score:0, fish:0, taps:0, big:0, s:pg.cell*.36 };
  }
  function popGroup(S,x,h) {
    const f0 = S.cols[x] && S.cols[x][h]; if (!f0) return [];
    const seen = new Set([f0]), st = [[x,h]], out = [];
    while (st.length) {
      const [a,b] = st.pop(); out.push([a,b]);
      for (const [d,e] of AROUND) { const f = S.cols[a+d] && S.cols[a+d][b+e]; if (f && f.kind === f0.kind && !seen.has(f)) { seen.add(f); st.push([a+d,b+e]); } }
    }
    return out;
  }
  const popHasMove = S => S.cols.some((col,x) => col.some((f,h) => popGroup(S,x,h).length >= 2));
  function startPop() {
    $('fz-card').hidden = true; Sound.wake();
    $('fz-spell').innerHTML = '';
    F = newPop(); idle = null;
    if (!popHasMove(F)) F.cols[0][1].kind = F.cols[0][0].kind;
  }
  function tapPop(e) {
    const r = cv.getBoundingClientRect(), px = (e.clientX-r.left)*W/r.width, py = (e.clientY-r.top)*H/r.height;
    const x = Math.floor((px-pg.ox)/pg.cell), row = Math.floor((py-pg.oy)/pg.cell);
    if (x<0||x>3||row<0||row>3) return;
    const h = 3-row, g = popGroup(F,x,h);
    if (g.length < 2) { const f = F.cols[x][h]; if (f) f.jolt = performance.now(); Sound.nope(); return; }
    F.running = true;
    const n = g.length, pts = n*n;       // bigger groups are worth more per fish
    F.score += pts; F.fish += n; F.taps++; F.big = Math.max(F.big,n);
    let sx = 0, sy = 0;
    for (const [a,b] of g) {
      const f = F.cols[a][b], fx = pg.ox+(a+.5)*pg.cell, fy = pg.oy+(Math.max(f.y,0)+.5+HAT_DROP())*pg.cell;
      f.dead = true; F.dying.push({ kind:f.kind, x:fx, y:fy, flip:f.flip, age:0 });
      bits(fx,fy,6,FISH[f.kind].parts(0).slice(-1)[0][0]); sx += fx; sy += fy;
    }
    const fresh = [];
    F.cols.forEach((col,a) => {       // the rest drop, and new fish fall in from above the board
      const keep = col.filter(f => !f.dead), top = Math.min(0, ...keep.map(f => f.y));
      for (let j=0; keep.length < 4; j++) { const f = mkFish(rnd4(), top-1-j); f.vy = 5; keep.push(f); fresh.push([a,keep.length-1]); }
      keep.forEach((f,i) => f.ty = 3-i);
      F.cols[a] = keep;
    });
    if (!popHasMove(F)) {             // never leave a board with nothing to pop
      const [a,b] = fresh[0];
      for (const [d,e] of AROUND) { const o = F.cols[a+d] && F.cols[a+d][b+e]; if (o) { F.cols[a][b].kind = o.kind; break; } }
    }
    Sound.pop(Math.min(n,7)); floater(sx/n, sy/n, '+'+pts);
  }
  function updatePop(dt) {
    F.s = pg.cell*.36;
    if (F.running) {
      const before = Math.ceil(F.left);
      F.t += dt; F.left -= dt;
      if (Math.ceil(F.left) < before && F.left > 0 && F.left <= 3) Sound.step(6);
    }
    for (const col of F.cols) for (const f of col) {
      if (f.y < f.ty) { f.vy += 75*dt; f.y += f.vy*dt; if (f.y >= f.ty) { f.y = f.ty; f.vy = 0; } }
    }
    for (let i=F.dying.length-1;i>=0;i--) { const d = F.dying[i]; d.age += dt; if (d.age >= .17) F.dying.splice(i,1); }
    for (let i=F.bits.length-1;i>=0;i--) { const p = F.bits[i]; p.age += dt; if (p.age >= p.life) { F.bits.splice(i,1); continue; } p.x += p.vx*dt; p.y += p.vy*dt; }
    for (let i=F.pops.length-1;i>=0;i--) { const p = F.pops[i]; p.age += dt; if (p.age >= .9) F.pops.splice(i,1); }
    $('fz-score').textContent = F.score;
    $('fz-time').textContent = Math.max(0,Math.ceil(F.left));
    $('fz-bar').style.transform = `scaleX(${clamp(F.left/DUR_POP,0,1)})`;
    if (F.left <= 0) finishPop();
  }
  function finishPop() {
    const total = F.score, best = record('fmb', 'fm', total);
    G.popFrenzyBest = Math.max(G.popFrenzyBest||0,total); save();
    card(best ? 'New best Frenzy' : 'Frenzy over', `You popped ${F.fish} fish in ${F.taps} ${F.taps === 1 ? 'pop' : 'pops'}. Your biggest group was ${F.big}. You scored ${total}.`, 'Pop again', HOLD);
    Sound.fanfare(); F.dying = []; F.bits = []; F.pops = []; idle = F; F = null; renderSide();
  }
  function drawPop(S, now) {
    const { S:size, cell, ox, oy } = pg, s = cell*.36, dt = Math.min(.05,(now-(lastNow||now))/1000); lastNow = now;
    const bgG = c.createRadialGradient(W/2,H*.2,0,W/2,H*.4,Math.max(W,H)*.8);
    bgG.addColorStop(0,'#2448c4'); bgG.addColorStop(1,'#0d2486');
    c.fillStyle = bgG; c.fillRect(0,0,W,H);
    c.save(); c.shadowColor = 'rgba(2,8,50,.55)'; c.shadowBlur = cell*.35; c.shadowOffsetY = cell*.12;
    c.fillStyle = C.deep; c.fillRect(ox+cell*.05, oy+cell*.06, size, size); c.restore();
    c.drawImage(pg.img, ox, oy);
    seaLight(c, popSea, ox, oy, size, size, cell, now, dt);
    if (!S) return;
    c.save(); c.beginPath(); c.rect(ox,oy,size,size); c.clip();
    S.cols.forEach((col,x) => col.forEach(f => {
      let ang = 0;
      if (f.jolt >= 0) { const k = (now-f.jolt)/320; if (k < 1) ang = Math.sin(k*20)*.3*(1-k); else f.jolt = -1; }
      const bob = calm || f.y < f.ty ? 0 : Math.sin(now/620+f.wob)*cell*.02;
      drawFish(c, f.kind, ox+(x+.5)*cell, oy+(f.y+.5+HAT_DROP())*cell+bob, s*(f.kind===3?1.02:f.kind===2?.95:1), f.flip, calm ? 0 : Math.sin(now/170+f.wob*3), ang);
    }));
    c.restore();
    for (const d of S.dying) { const k = d.age/.17; c.globalAlpha = 1-k; drawFish(c, d.kind, d.x, d.y, s*(1+k*.6), d.flip, 0, 0); }
    for (const p of S.bits) { c.globalAlpha = 1-p.age/p.life; particle(c, p, p.x, p.y, p.r); }
    c.globalAlpha = 1;
    c.font = `${s*1.05}px 'Shrikhand',Georgia,serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const p of S.pops) { c.globalAlpha = 1-p.age/.9; c.lineWidth = s*.22; c.strokeStyle = C.deep; c.lineJoin = 'round'; c.strokeText(p.text,p.x,p.y-p.age*s*2.6); c.fillStyle = C.foam; c.fillText(p.text,p.x,p.y-p.age*s*2.6); }
    c.globalAlpha = 1;
    if (S === F && !S.running) {
      const dpr = W/cv.clientWidth;
      c.fillStyle = C.foam; c.font = `700 ${17*dpr}px 'Atkinson Hyperlegible',sans-serif`;
      c.fillText('Tap matching fish. The clock starts on your first pop', W/2, Math.min(H-22*dpr, oy+size+30*dpr), W-32*dpr);
    }
  }

  /* ----- Swim Frenzy ----- */
  function speller() {
    $('fz-spell').innerHTML = G.pz.star.split('').map(l => `<span>${l}</span>`).join('');
  }
  function start() {
    if (mode() === 'pop') return startPop();
    $('fz-card').hidden = true; Sound.wake();
    speller();
    const kinds = G.layout.filter(l => l.kind >= 0).map(l => l.kind);
    const s = clamp(U*.044,17*Math.min(devicePixelRatio||1,2.5),40*Math.min(devicePixelRatio||1,2.5));
    F = { mode:'swim', t:0, left:DUR, s, score:0, eaten:0, combo:0, comboT:0, lead:{ x:W/2, y:H/2 }, fish:[], food:[], bits:[], nextFood:0, nextShark:7, shark:null, ltr:null, li:0, keys:{}, over:false, pops:[] };
    kinds.forEach((kind,i) => { const a = i/kinds.length*6.28; F.fish.push({ kind, x:W/2+Math.cos(a)*s*3, y:H/2+Math.sin(a)*s*3, vx:0, vy:0, wob:Math.random()*6.28, face:1 }); });
    for (let i=0;i<10;i++) addFood();
    addLetter(); last = performance.now();
  }
  function addFood() { const m = F.s*2; F.food.push({ x:m+Math.random()*(W-2*m), y:m*1.6+Math.random()*(H-2.6*m), r:F.s*.26, wob:Math.random()*6.28, gold:Math.random()<.12 }); }
  function addLetter() {
    if (F.li >= G.pz.star.length) { F.ltr = null; return; }
    const m = F.s*3.2; let x, y, n = 0;
    do { x = m+Math.random()*(W-2*m); y = m*1.3+Math.random()*(H-2.3*m); n++; } while (Math.hypot(x-F.lead.x,y-F.lead.y) < U*.3 && n < 20);
    F.ltr = { x, y, ch:G.pz.star[F.li], t:0 };
  }
  function bits(x,y,n,col) { for (let i=0;i<n;i++) { const a = Math.random()*6.28, v = F.s*(2+Math.random()*7); F.bits.push(dress({ x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,r:F.s*(.08+Math.random()*.14),life:.5,age:0,col }, i)); } }
  function floater(x,y,text) { F.pops.push({ x,y,text,age:0 }); }
  function update(dt) {
    if (F.mode === 'pop') return updatePop(dt);
    const L = F.lead, s = F.s;
    F.t += dt; F.left -= dt;
    if (F.keys.ArrowLeft) L.x -= U*1.2*dt; if (F.keys.ArrowRight) L.x += U*1.2*dt;
    if (F.keys.ArrowUp) L.y -= U*1.2*dt; if (F.keys.ArrowDown) L.y += U*1.2*dt;
    L.x = clamp(L.x,0,W); L.y = clamp(L.y,0,H);
    const maxV = U*1.05, fish = F.fish;
    for (const f of fish) {
      let ax = (L.x-f.x)*7, ay = (L.y-f.y)*7;
      for (const o of fish) {
        if (o === f) continue;
        const dx = f.x-o.x, dy = f.y-o.y, d = Math.hypot(dx,dy)||1;
        if (d < s*2.3) { const k = (s*2.3-d)/d*42; ax += dx*k; ay += dy*k; }
      }
      f.wob += dt*8;
      ax += Math.cos(f.wob*.37)*U*.5; ay += Math.sin(f.wob*.29)*U*.5;
      f.vx = (f.vx+ax*dt)*(1-3.2*dt); f.vy = (f.vy+ay*dt)*(1-3.2*dt);
      const v = Math.hypot(f.vx,f.vy); if (v > maxV) { f.vx *= maxV/v; f.vy *= maxV/v; }
      f.x += f.vx*dt; f.y += f.vy*dt;
      if (Math.abs(f.vx) > s*.6) f.face = f.vx > 0 ? 1 : -1;
    }
    // food
    F.nextFood -= dt;
    if (F.nextFood <= 0 && F.food.length < 26) { addFood(); F.nextFood = .22; }
    F.comboT -= dt; if (F.comboT <= 0) F.combo = 0;
    for (let i=F.food.length-1;i>=0;i--) {
      const p = F.food[i]; p.wob += dt*2;
      for (const f of fish) if (Math.hypot(f.x-p.x,f.y-p.y) < s*1.15) {
        F.food.splice(i,1); F.combo = Math.min(F.combo+1,8); F.comboT = 1;
        const pts = (p.gold?25:5)*Math.ceil(F.combo/2); F.score += pts; F.eaten++;
        Sound.pop(Math.min(F.combo,7)); bits(p.x,p.y,5,p.gold?C.sun:C.foam);
        if (p.gold || F.combo >= 4) floater(p.x,p.y,'+'+pts);
        break;
      }
    }
    // letters of the star word
    if (F.ltr) {
      F.ltr.t += dt;
      for (const f of fish) if (Math.hypot(f.x-F.ltr.x,f.y-F.ltr.y) < s*2) {
        const sp = $('fz-spell').children[F.li]; if (sp) sp.className = 'on';
        F.li++; F.score += 30; F.left = Math.min(F.left+1.5, DUR+10); bits(F.ltr.x,F.ltr.y,14,C.sun); Sound.word(5); floater(F.ltr.x,F.ltr.y,'+30');
        if (F.li >= G.pz.star.length) { F.score += 120; F.left += 5; floater(W/2,H/2,G.pz.star.toUpperCase()+' +120'); Sound.fanfare(); }
        addLetter(); break;
      }
    }
    // barracuda
    F.nextShark -= dt;
    if (!F.shark && F.nextShark <= 0) {
      const dir = Math.random()<.5 ? 1 : -1;
      F.shark = { dir, y:clamp(L.y,s*5,H-s*3), warn:.95, bites:0, x:dir>0 ? -s*9 : W+s*9 };
      F.nextShark = Math.max(2.6,6-F.t*.09);
    }
    if (F.shark) {
      const b = F.shark;
      if (b.warn > 0) { b.warn -= dt; }
      else {
        b.x += b.dir*U*1.75*dt;
        for (let i=fish.length-1;i>=0;i--) {
          const f = fish[i], dx = (f.x-b.x)*b.dir, dy = f.y-b.y;
          if (b.bites < 5 && dx > -s*4.6 && dx < s*4.6 && Math.abs(dy) < s*(dx>0?1.0:.7)) { bits(f.x,f.y,10,C.coral); fish.splice(i,1); b.bites++; Sound.nope(); }
          else if (Math.abs(dx) < s*9 && Math.abs(dy) < s*5) f.vy += (dy >= 0 ? 1 : -1)*U*5*dt;   // the rest scatter
        }
        if (b.x < -s*10 || b.x > W+s*10) F.shark = null;
      }
    }
    for (let i=F.bits.length-1;i>=0;i--) { const p = F.bits[i]; p.age += dt; if (p.age >= p.life) { F.bits.splice(i,1); continue; } p.x += p.vx*dt; p.y += p.vy*dt; }
    for (let i=F.pops.length-1;i>=0;i--) { const p = F.pops[i]; p.age += dt; if (p.age >= .9) F.pops.splice(i,1); }
    $('fz-score').textContent = F.score;
    $('fz-time').textContent = Math.max(0,Math.ceil(F.left));
    $('fz-bar').style.transform = `scaleX(${clamp(F.left/DUR,0,1)})`;
    if (F.left <= 0 || !fish.length) finish();
  }
  function finish() {
    F.over = true;
    const home = F.fish.length, bonus = home*10, total = F.score+bonus;
    const best = record('fzb', 'fz', total);
    G.frenzyBest = Math.max(G.frenzyBest||0,total); save();
    const first = home === 16 ? 'Every fish made it home' : home === 0 ? 'The barracuda got the whole shoal' : `${home} of 16 fish made it home`;
    card(best ? 'New best Frenzy' : 'Frenzy over', `${first}. ${F.eaten} bites and ${F.li} of ${G.pz.star.length} star letters. You scored ${total}${home ? `, including ${bonus} for the fish still swimming` : ''}.`, 'Swim again', HOLD);
    Sound.fanfare(); F = null; renderSide();
  }
  function draw(now) {
    if (F ? F.mode === 'pop' : mode() === 'pop') return drawPop(F || idle, now);
    const dt = Math.min(.05,(now-(lastNow||now))/1000); lastNow = now;
    c.drawImage(bg,0,0);
    seaLight(c, sea, 0, 0, W, H, U/4, now, dt);
    if (!F) return;
    const s = F.s;
    // lead marker
    c.strokeStyle = C.foam; c.globalAlpha = .4; c.lineWidth = s*.1; c.setLineDash([s*.3,s*.3]); c.beginPath(); c.arc(F.lead.x,F.lead.y,s*1.1,0,6.3); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
    for (const p of F.food) {
      const y = p.y+Math.sin(p.wob)*s*.25;
      c.fillStyle = C.foam; c.beginPath(); c.arc(p.x,y,p.r*1.45,0,6.3); c.fill();
      c.fillStyle = p.gold ? C.sun : C.coral; c.beginPath(); c.arc(p.x,y,p.r,0,6.3); c.fill();
    }
    if (F.ltr) {
      const l = F.ltr, r = s*1.5*(1+Math.sin(l.t*5)*.06);
      c.fillStyle = C.deep; c.beginPath(); c.arc(l.x+s*.12,l.y+s*.16,r,0,6.3); c.fill();
      c.fillStyle = C.sun; c.beginPath(); c.arc(l.x,l.y,r,0,6.3); c.fill();
      c.fillStyle = C.ink; c.font = `${s*1.6}px ${tileFont}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(l.ch.toUpperCase(),l.x,l.y+s*.06);
    }
    for (const f of F.fish) {
      const wag = calm ? 0 : Math.sin(now/90+f.wob);
      const tilt = clamp(f.vy/(U*1.05),-.7,.7)*f.face;
      drawFish(c,f.kind,f.x,f.y,s,f.face,wag,tilt);
    }
    if (F.shark) {
      const b = F.shark;
      if (b.warn > 0) {
        c.fillStyle = C.coral; c.globalAlpha = (Math.sin(now/55)+1)/2*.6+.4;
        const x = b.dir>0 ? s*.3 : W-s*.3, d = b.dir;
        c.beginPath(); c.moveTo(x+d*s*2,b.y); c.lineTo(x,b.y-s*1.2); c.lineTo(x,b.y+s*1.2); c.closePath(); c.fill(); c.globalAlpha = 1;
      } else barracuda(b.x,b.y,s,b.dir);
    }
    for (const p of F.bits) { c.globalAlpha = 1-p.age/p.life; particle(c, p, p.x, p.y, p.r); }
    c.globalAlpha = 1;
    c.font = `${s*1.05}px 'Shrikhand',Georgia,serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const p of F.pops) { c.globalAlpha = 1-p.age/.9; c.lineWidth = s*.22; c.strokeStyle = C.deep; c.lineJoin = 'round'; c.strokeText(p.text,p.x,p.y-p.age*s*2.6); c.fillStyle = C.foam; c.fillText(p.text,p.x,p.y-p.age*s*2.6); }
    c.globalAlpha = 1;
    if (F.t < 2.4) { c.fillStyle = C.foam; c.font = `${s*1.05}px 'Atkinson Hyperlegible',sans-serif`; c.globalAlpha = clamp(2.4-F.t,0,1); c.fillText('Drag to lead your shoal',W/2,H-s*2.6); c.globalAlpha = 1; }
  }
  function barracuda(x,y,s,dir) {
    c.save(); c.translate(x,y); c.scale(dir*s,s); c.lineJoin = 'round';
    const body = () => { c.beginPath(); c.moveTo(4.6,.15); c.quadraticCurveTo(2.6,-.82,-.8,-.72); c.quadraticCurveTo(-3,-.56,-3.9,0); c.quadraticCurveTo(-3,.56,-.8,.72); c.quadraticCurveTo(2.6,.82,4.6,.15); c.closePath(); };
    const tail = () => { c.beginPath(); c.moveTo(-3.6,0); c.lineTo(-4.8,-1); c.quadraticCurveTo(-4.3,0,-4.8,1); c.closePath(); };
    const fin = () => { c.beginPath(); c.moveTo(-.4,-.7); c.lineTo(-1.4,-1.4); c.lineTo(-1.8,-.62); c.closePath(); };
    c.fillStyle = C.foam; c.strokeStyle = C.foam; c.lineWidth = .3;
    for (const p of [tail,fin,body]) { p(); c.fill(); c.stroke(); }
    c.fillStyle = '#4b5a86'; tail(); c.fill(); fin(); c.fill(); body(); c.fill();
    c.save(); body(); c.clip(); c.fillStyle = '#c9d4ee'; c.fillRect(-5,.12,10,1); c.restore();
    c.strokeStyle = C.foam; c.lineWidth = .12; c.beginPath(); c.moveTo(4.4,.2); for (let i=0;i<6;i++) c.lineTo(4.1-i*.3,i%2 ? .2 : .42); c.stroke();
    c.fillStyle = C.sun; c.beginPath(); c.arc(2.5,-.25,.24,0,6.3); c.fill();
    c.fillStyle = C.ink; c.beginPath(); c.arc(2.56,-.25,.12,0,6.3); c.fill();
    c.restore();
  }
  const move = e => {
    if (!F || F.mode !== 'swim') return;
    const r = cv.getBoundingClientRect();
    F.lead.x = (e.clientX-r.left)*W/r.width; F.lead.y = (e.clientY-r.top)*H/r.height;
  };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); if (F && F.mode === 'pop') tapPop(e); else move(e); });
  cv.addEventListener('pointermove', move);
  document.addEventListener('keyup', e => { if (F && F.keys) F.keys[e.key] = false; });
  $('fz-go').onclick = start;
  $('fz-mode').onclick = () => { if (mode() === 'pop') saved.fzm = 'swim'; else delete saved.fzm; persist(); intro(); };
  $('fz-exit').onclick = () => { $('frenzy').hidden = true; F = null; idle = null; $('fz-card').hidden = true; renderAll(); };
  return {
    open,
    step(now,dt) { if (F && !$('fz-card').hidden) return; if (F) update(dt); draw(now); },
    key(e) { if (F && F.keys && e.key.startsWith('Arrow')) { e.preventDefault(); F.keys[e.key] = true; } },
    get state() { return F; },
    get mode() { return mode(); },
    get board() { return pg; },
  };
})();

/* ---------- no long-press menus: iOS would otherwise offer Translate and Copy while a finger is held down ---------- */
for (const el of [B.cv, $('frenzy')]) {
  el.addEventListener('touchstart', e => { if (!e.target.closest('button')) e.preventDefault(); }, { passive:false });
  el.addEventListener('contextmenu', e => e.preventDefault());
}
document.addEventListener('selectstart', e => { if (!(e.target.closest && e.target.closest('pre'))) e.preventDefault(); });
document.addEventListener('gesturestart', e => e.preventDefault());

/* ---------- start ---------- */
window.__shoal = { G, Frenzy, loadPuzzle, canClear, stemsOf, drawFish, SEASON,
  layoutOf(log) {   // what a given solving order would produce, without touching the game
    const pz = G.pz, left = pz.words.map(w => w), done = new Set(), out = Array(16).fill(-1); let n = 0;
    const uses = t => pz.words.filter(w => !done.has(w) && pz.info[w].tiles.has(t)).length;
    for (const w of log) {
      if (done.has(w)) continue;
      const before = [...Array(16).keys()].filter(t => uses(t) > 0);
      [w, ...stemsOf(w)].forEach(x => done.add(x));
      for (const t of before) if (!uses(t)) out[t] = G.palette[n++ % 4];
    }
    return out.map(kind => ({ kind }));
  } };
today = dayNumber() % PUZZLES.length;
const begin = () => {
  loadPuzzle(today);
  lastT = performance.now();
  requestAnimationFrame(frame);
};
(document.fonts && document.fonts.load ? Promise.all([document.fonts.load("40px 'Rammetto One'"),document.fonts.load("40px 'Shrikhand'")]).catch(() => {}) : Promise.resolve()).then(begin);
})();
