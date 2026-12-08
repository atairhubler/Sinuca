(() => {
'use strict';

/* ---------- constantes (cm) ---------- */
const RAIL = 6, CUSH = 3;          // madeira e borracha ao redor do pano
const R = 2.6, D = 2 * R;          // bola de 5,2 cm
const PR = 5.6;                    // raio visual da caçapa
const SIZES = { g: [254, 127], m: [224, 112], p: [198, 99] };
const SIZE_LABEL = { g: 'Grande', m: 'Média', p: 'Pequena' };
const KEY = 'mira-sinuca-v1';
const COL = { 1:'#f0c020', 2:'#2150d6', 3:'#d83030', 4:'#6a2da0', 5:'#ee7a18', 6:'#1d8a4a', 7:'#7c2020', 8:'#1a1a1a' };
const PCOL = ['#5ec8ff', '#ff82bd', '#b7f06b'];
const PNAME = ['A', 'B', 'C'];
const DIF = {
  facil:  { l: 'Fácil',         c: '#5fd38d' },
  media:  { l: 'Média',         c: '#ffd166' },
  dificil:{ l: 'Difícil',       c: '#ff9a4d' },
  muito:  { l: 'Muito difícil', c: '#ff6b6b' },
  bloq:   { l: 'Bloqueada',     c: '#98a39b' }
};
const AUTO_HITS = [{ x: 0, y: 0 }, { x: 0, y: -0.5 }, { x: 0, y: 0.5 }];

/* ---------- estado ---------- */
let L = 254, W = 127, POCKETS = [];
// hit: ponto de contato do taco na bola branca (-1..1 do raio; null = o app escolhe). y<0 é em cima, x>0 é à direita
const S = { force: 'auto', hit: null, shotMode: 'auto', mode: 'pi', split: [6, 11], turn: 0, parity: [null, null], size: 'g', cue: { x: 0, y: 0 }, balls: [], train: false, reveal: false };
let sel = { ball: null, pocket: null };
let undo = [], stash = null;
let A = null;                       // análise atual

const $ = s => document.querySelector(s);
const cv = $('#cv'), ctx = cv.getContext('2d');
let cw = 0, ch = 0, dpr = 1;
let V = { s: 1, ox: 0, oy: 0, rot: false }, fitV = { s: 1, ox: 0, oy: 0, rot: false }, zoomed = false;
let gesture = null, drag = null;
const ptrs = new Map();

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const nPlayers = () => (S.mode === 'pi' ? 2 : 3);
const hidden = () => S.train && !S.reveal;

/* ---------- mesa ---------- */
function buildPockets() {
  POCKETS = [];
  for (const y of [0, W]) for (const x of [0, L / 2, L]) {
    const sx = x === 0 ? 1 : x === L ? -1 : 0, sy = y === 0 ? 1 : -1, corner = sx !== 0;
    POCKETS.push({
      x, y, corner,
      cx: corner ? x - sx * 1.6 : x, cy: corner ? y - sy * 1.6 : y - sy * 1.0,
      ax: corner ? x + sx * 2.2 : x, ay: y + sy * (corner ? 2.2 : 0.8),
      axis: corner ? { x: -sx / Math.SQRT2, y: -sy / Math.SQRT2 } : { x: 0, y: -sy },
      h: corner ? 3.0 : 2.5, maxPhi: corner ? 62 : 58
    });
  }
}
function setDims(key) { S.size = key; [L, W] = SIZES[key]; buildPockets(); }

function shuffled(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function rack() {
  const ids = shuffled([2,3,4,5,6,7,8,9,10,11,12,13,14,15]);
  const fx = L * 0.74, dx = D * Math.sqrt(3) / 2 + 0.05, gap = 0.05;
  S.balls = []; let i = 0;
  for (let k = 1; k <= 4; k++) for (let j = 0; j <= k; j++)
    S.balls.push({ id: ids[i++], x: fx + k * dx, y: W / 2 + (j - k / 2) * (D + gap), on: true });
  S.cue = { x: L * 0.25, y: W / 2 };
}

/* ---------- regras ---------- */
function ownerOf(n) {
  if (S.mode === 'pi') { if (S.parity[0] == null) return null; return (S.parity[0] === 'par') === (n % 2 === 0) ? 0 : 1; }
  const [s1, s2] = S.split; return n <= s1 ? 0 : n <= s2 ? 1 : 2;
}
function owns(p, n) { const o = ownerOf(n); return o === null ? true : o === p; }

/* ---------- geometria da tacada ---------- */
function segDist(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, l2 = abx * abx + aby * aby;
  let t = l2 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2 : 0; t = clamp(t, 0, 1);
  return Math.hypot(a.x + abx * t - p.x, a.y + aby * t - p.y);
}

// rail: 0 cima (y=0), 1 baixo (y=W), 2 esquerda (x=0), 3 direita (x=L). O centro da bola toca a borracha a R do bordo
function railLine(rail) { return rail === 0 || rail === 2 ? R : (rail === 1 ? W - R : L - R); }
function mirrorPt(x, y, rail) {
  const l = railLine(rail);
  return rail < 2 ? { x, y: 2 * l - y } : { x: 2 * l - x, y };
}
function onRail(p, rail) { return (rail === 0 && p.y === 0) || (rail === 1 && p.y === W) || (rail === 2 && p.x === 0) || (rail === 3 && p.x === L); }
// Método do espelho: reta de `from` até `to` (já espelhado) cruza a linha da tabela? Devolve o ponto ou null
function bouncePoint(from, to, rail) {
  const horiz = rail < 2, line = railLine(rail);
  const a = horiz ? from.y : from.x, z = horiz ? to.y : to.x, k = (line - a) / (z - a);
  if (!(k > 0 && k < 1)) return null;
  const p = horiz ? { x: from.x + k * (to.x - from.x), y: line } : { x: line, y: from.y + k * (to.y - from.y) };
  const along = horiz ? p.x : p.y, len = horiz ? L : W;
  if (along < 8 || along > len - 8 || (horiz && Math.abs(along - L / 2) < 7)) return null;
  return p;
}

// rail: tabela da bola alvo. cueRail: tabela da branca (bate na lateral antes de chegar na bola fantasma). Os dois são null na tacada direta
function evalShot(c, b, pi, others, rail, cueRail) {
  const Pk = POCKETS[pi];
  let tx = Pk.ax, ty = Pk.ay, bounce = null;
  const bank = rail == null ? null : rail;
  if (bank !== null) {
    if (onRail(Pk, bank)) return { valid: false, reason: 'Essa tabela não leva até a caçapa.' };
    const m = mirrorPt(Pk.ax, Pk.ay, bank); tx = m.x; ty = m.y;
    bounce = bouncePoint(b, m, bank);
    if (!bounce) return { valid: false, reason: 'Essa tabela não é possível a partir dessa posição.' };
  }
  const vx = tx - b.x, vy = ty - b.y, d2 = Math.hypot(vx, vy);
  if (d2 < 0.5) return { valid: false, reason: 'A bola já está na boca da caçapa.' };
  const vu = { x: vx / d2, y: vy / d2 };
  const g = { x: b.x - vu.x * D, y: b.y - vu.y * D };
  if (g.x < R - 0.05 || g.x > L - R + 0.05 || g.y < R - 0.05 || g.y > W - R + 0.05)
    return { valid: false, reason: 'A branca não alcança o ponto de contato: ele fica fora da mesa.' };

  let cueBounce = null, d1, lx, ly;      // lx, ly: direção da branca no instante da batida
  if (cueRail == null) {
    const ux = g.x - c.x, uy = g.y - c.y; d1 = Math.max(Math.hypot(ux, uy), 1); lx = ux / d1; ly = uy / d1;
  } else {
    cueBounce = bouncePoint(c, mirrorPt(g.x, g.y, cueRail), cueRail);
    if (!cueBounce) return { valid: false, reason: 'A branca não consegue chegar nessa bola de tabela.' };
    const ex = g.x - cueBounce.x, ey = g.y - cueBounce.y, leg = Math.hypot(ex, ey);
    if (leg < 1) return { valid: false, reason: 'A branca não consegue chegar nessa bola de tabela.' };
    d1 = Math.hypot(cueBounce.x - c.x, cueBounce.y - c.y) + leg; lx = ex / leg; ly = ey / leg;
  }
  const cosT = lx * vu.x + ly * vu.y;
  if (cosT < 0.17) return { valid: false, reason: 'Corte fechado demais para essa caçapa.' };
  let fx = vu.x, fy = vu.y;
  if (bounce) { const q = Math.hypot(Pk.ax - bounce.x, Pk.ay - bounce.y) || 1; fx = (Pk.ax - bounce.x) / q; fy = (Pk.ay - bounce.y) / q; }
  const phi = Math.acos(clamp(fx * Pk.axis.x + fy * Pk.axis.y, -1, 1)) * 180 / Math.PI;
  if (phi > Pk.maxPhi) return { valid: false, reason: 'A bola entraria de lado demais nessa caçapa.' };

  const blockers = [];
  const tip = { x: Pk.ax, y: Pk.ay };
  const cueSegs = cueBounce ? [[c, cueBounce], [cueBounce, g]] : [[c, g]];
  for (const o of others) {
    if (cueSegs.some(([a, z]) => segDist(o, a, z) < D * 0.97)) blockers.push({ id: o.id, where: 'da branca' });
    else if (bounce ? (segDist(o, b, bounce) < D * 0.97 || segDist(o, bounce, tip) < D * 0.97) : segDist(o, b, tip) < D * 0.97) blockers.push({ id: o.id, where: 'da bola até a caçapa' });
  }
  const theta = Math.acos(clamp(cosT, -1, 1)) * 180 / Math.PI;
  const hEff = Pk.h * Math.max(Math.cos(phi * Math.PI / 180), 0.2);
  const alpha = Math.atan(hEff / d2);
  const epsDeg = Math.min(alpha * D * cosT / d1 * 180 / Math.PI, 3) * (bounce ? 0.55 : 1) * (cueBounce ? 0.5 : 1);
  const blocked = blockers.length > 0;
  const cls = blocked ? 'bloq' : epsDeg >= 0.25 ? 'facil' : epsDeg >= 0.12 ? 'media' : epsDeg >= 0.06 ? 'dificil' : 'muito';
  const cross = lx * vu.y - ly * vu.x;
  return { valid: true, pi, g, theta, phi, d1, d2, eps: epsDeg, cls, blocked, blockers, cross, bank, bounce, cueBounce, inx: lx, iny: ly };
}

// Melhor jeito de derrubar a bola b. Ordem: direta, tabela da bola, tabela da branca; bloqueadas só se não houver livre
function bestForBall(b, forced) {
  const others = S.balls.filter(o => o.on && o !== b);
  const want = S.shotMode, best = {};
  let reason = null;
  const take = (r, kind) => {
    if (!r.valid) { reason = reason || r.reason; return; }
    const k = (r.blocked ? 'b' : 'c') + kind;
    if (!best[k] || r.eps > best[k].eps) best[k] = r;
  };
  const idx = forced != null ? [forced] : [0, 1, 2, 3, 4, 5];
  for (const pi of idx) {
    if (want !== 'bank') take(evalShot(S.cue, b, pi, others, null, null), 'd');
    for (let rl = 0; rl < 4; rl++) {
      take(evalShot(S.cue, b, pi, others, rl, null), 'ob');
      take(evalShot(S.cue, b, pi, others, null, rl), 'cb');
    }
  }
  const order = want === 'bank' ? ['cob', 'ccb', 'bob', 'bcb'] : ['cd', 'cob', 'ccb', 'bd', 'bob', 'bcb'];
  const shot = order.map(k => best[k]).find(Boolean) || null;
  return { shot, reason: shot ? null : (forced != null ? reason : want === 'bank' ? 'Nenhuma tabela de uma banda funciona para essa bola.' : 'Nenhuma caçapa dá tacada para essa bola.') };
}

/* ---------- efeito, força e posição da branca ---------- */
function hitWords(h) {
  const p = [];
  if (Math.abs(h.y) >= 0.12) p.push(h.y < 0 ? 'seguida' : 'puxada');
  if (Math.abs(h.x) >= 0.12) p.push(h.x > 0 ? 'efeito direito' : 'efeito esquerdo');
  return p.length ? 'com ' + p.join(' e ') : 'sem efeito';
}
function hitBat(h) {
  const p = [];
  if (Math.abs(h.y) >= 0.12) p.push(h.y < 0 ? 'em cima' : 'embaixo');
  if (Math.abs(h.x) >= 0.12) p.push(h.x > 0 ? 'à direita' : 'à esquerda');
  return 'Bata ' + (p.join(' e ') || 'no centro');
}

// Força = alcance (cm) que a branca teria rolando livre. A branca gasta d1 até chegar na bola; a bola alvo recebe cos² da energia e a branca sen²
const LEVELS = { suave: { l: 'suave', R0: 110 }, media: { l: 'média', R0: 220 }, forte: { l: 'forte', R0: 400 } };
function forceInfo(sh) {
  const c2 = Math.max(Math.cos(sh.theta * Math.PI / 180) ** 2, 0.03);
  const need = (sh.bounce ? sh.d2 * 1.4 : sh.d2 + 8) / c2 + sh.d1 * (sh.cueBounce ? 1.35 : 1);
  const sug = ['suave', 'media', 'forte'].find(k => LEVELS[k].R0 >= need * 1.1) || 'forte';
  const use = S.force === 'auto' ? sug : S.force;
  return { need, sug, use, R0: LEVELS[use].R0, short: LEVELS[use].R0 < need };
}

// Estimativa de onde a branca para. Sai pela tangente (90° da bola alvo) e anda sen²(corte) da energia que sobrou.
// Seguida/puxada empurram para frente/trás. Se chega numa lateral, rebate; o efeito lateral muda o ângulo de saída
function cueFinish(sh, b, hit) {
  const dx = (b.x - sh.g.x) / D, dy = (b.y - sh.g.y) / D;
  const dot = sh.inx * dx + sh.iny * dy;
  let tx = sh.inx - dot * dx, ty = sh.iny - dot * dy; const tl = Math.hypot(tx, ty);
  if (tl > 1e-3) { tx /= tl; ty /= tl; } else { tx = 0; ty = 0; }
  const fc = forceInfo(sh), Rc = Math.max(fc.R0 - sh.d1, 0), c2 = Math.cos(sh.theta * Math.PI / 180) ** 2;
  const dc = Math.min(Rc * (1 - c2), 220);
  const vf = clamp(-hit.y / 0.5, -1.4, 1.4), lat = clamp(hit.x / 0.5, -1.4, 1.4);
  const vx = tx * dc + dx * vf * 0.4 * Rc * c2, vy = ty * dc + dy * vf * 0.4 * Rc * c2;
  const dist = Math.hypot(vx, vy);
  const pts = [{ x: sh.g.x, y: sh.g.y }];
  let end = { x: sh.g.x, y: sh.g.y }, rail = false;
  if (dist > 1e-6) {
    const ex = vx / dist, ey = vy / dist;
    const hx = ex > 1e-9 ? (L - R - sh.g.x) / ex : ex < -1e-9 ? (R - sh.g.x) / ex : Infinity;
    const hy = ey > 1e-9 ? (W - R - sh.g.y) / ey : ey < -1e-9 ? (R - sh.g.y) / ey : Infinity;
    const th = Math.max(Math.min(hx, hy), 0);
    if (th >= dist) end = { x: sh.g.x + vx, y: sh.g.y + vy };
    else {
      rail = true;
      const h = { x: sh.g.x + ex * th, y: sh.g.y + ey * th }; pts.push(h);
      const n = hx < hy ? { x: ex > 0 ? -1 : 1, y: 0 } : { x: 0, y: ey > 0 ? -1 : 1 };
      const dn = ex * n.x + ey * n.y;
      // a borracha empurra a bola no sentido contrário ao que a superfície girando encosta nela
      let rx = ex - 2 * dn * n.x + 0.35 * lat * n.y, ry = ey - 2 * dn * n.y - 0.35 * lat * n.x;
      const rl = Math.hypot(rx, ry) || 1, rem = (dist - th) * 0.75;
      end = { x: h.x + rx / rl * rem, y: h.y + ry / rl * rem };
    }
  }
  end = { x: clamp(end.x, R, L - R), y: clamp(end.y, R, W - R) };
  pts.push(end);
  let scratch = false, hitId = null;
  for (let i = 0; i < pts.length - 1; i++) {
    for (const p of POCKETS) if (segDist({ x: p.ax, y: p.ay }, pts[i], pts[i + 1]) < 4.5) scratch = true;
    if (hitId == null) for (const o of S.balls) if (o.on && o !== b && segDist(o, pts[i], pts[i + 1]) < D * 0.97) { hitId = o.id; break; }
  }
  return { x: end.x, y: end.y, rail, scratch, hitId, force: fc, pts };
}

// Melhor tacada seguinte, com a branca na posição estimada e a bola alvo já fora da mesa
function nextShot(b, fin) {
  const cue = S.cue, saved = { x: cue.x, y: cue.y }, mode = S.shotMode;
  let best = null, bestScore = -1e9;
  try {
    cue.x = fin.x; cue.y = fin.y; b.on = false; S.shotMode = 'auto';
    const open = S.mode === 'pi' && S.parity[0] == null;
    for (const q of S.balls) {
      if (!q.on || !(open ? q.id % 2 === b.id % 2 : owns(S.turn, q.id))) continue;
      const r = bestForBall(q, null); if (!r.shot) continue;
      const sc = r.shot.blocked ? r.shot.eps - 100 : r.shot.eps;
      if (sc > bestScore) { bestScore = sc; best = { ball: q, shot: r.shot }; }
    }
  } finally { cue.x = saved.x; cue.y = saved.y; b.on = true; S.shotMode = mode; }
  return best;
}

function analyze() {
  if (sel.ball != null && !S.balls.some(b => b.id === sel.ball && b.on)) sel = { ball: null, pocket: null };
  const pool = S.balls.filter(b => b.on && owns(S.turn, b.id));
  const list = pool.map(b => {
    const r = bestForBall(b, sel.ball === b.id ? sel.pocket : null);
    return { ball: b, shot: r.shot, reason: r.reason };
  });
  const rankKey = e => (e.shot ? (e.shot.blocked ? 1 : 0) : 2);
  list.sort((a, b) => rankKey(a) - rankKey(b) || (b.shot ? b.shot.eps : 0) - (a.shot ? a.shot.eps : 0));
  let target = null;
  if (sel.ball != null) {
    target = list.find(e => e.ball.id === sel.ball);
    if (!target) {
      const b = S.balls.find(q => q.id === sel.ball && q.on);
      const r = bestForBall(b, sel.pocket);
      target = { ball: b, shot: r.shot, reason: r.reason, outside: true };
    }
  } else {
    target = list.find(e => e.shot) || null;
  }
  if (target && target.shot && !target.shot.blocked) {
    // no modo auto, testa seguida, puxada e centro e fica com o que deixa a próxima tacada mais fácil (empate: centro)
    let bestSc = -1e9;
    for (const h of (S.hit ? [S.hit] : AUTO_HITS)) {
      const fin = cueFinish(target.shot, target.ball, h), nx = nextShot(target.ball, fin);
      const sc = (fin.scratch ? -1000 : 0) + (fin.hitId != null ? -50 : 0) + (nx ? (nx.shot.blocked ? nx.shot.eps - 100 : nx.shot.eps) : -200) - (h.y === 0 ? 0 : 0.03);
      if (sc > bestSc) { bestSc = sc; target.hit = h; target.fin = fin; target.next = nx; }
    }
  }
  return { list, target, pool };
}

/* ---------- transformação ---------- */
function P(x, y) { return V.rot ? [V.ox + (W - y) * V.s, V.oy + x * V.s] : [V.ox + x * V.s, V.oy + y * V.s]; }
function toW(sx, sy) { return V.rot ? { x: (sy - V.oy) / V.s, y: W - (sx - V.ox) / V.s } : { x: (sx - V.ox) / V.s, y: (sy - V.oy) / V.s }; }

function fit() {
  const pad = 6, ext = 2 * (CUSH + RAIL), tw = L + ext, th = W + ext;
  const sl = Math.min((cw - 2 * pad) / tw, (ch - 2 * pad) / th);
  const sp = Math.min((cw - 2 * pad) / th, (ch - 2 * pad) / tw);
  const rot = sp > sl, s = rot ? sp : sl;
  fitV = { s, rot, ox: rot ? (cw - W * s) / 2 : (cw - L * s) / 2, oy: rot ? (ch - L * s) / 2 : (ch - W * s) / 2 };
  if (zoomed && V.rot !== fitV.rot) zoomed = false;
  if (!zoomed) V = { ...fitV };
  $('#fit').hidden = !zoomed;
}
function resetZoom() { zoomed = false; V = { ...fitV }; $('#fit').hidden = true; render(); }
function zoomTo(s, ox, oy) {
  s = clamp(s, fitV.s, fitV.s * 6);
  if (s <= fitV.s * 1.02) { resetZoom(); return; }
  V = { s, ox, oy, rot: V.rot }; zoomed = true; $('#fit').hidden = false; render();
}

function resize() {
  const r = $('#stage').getBoundingClientRect();
  cw = Math.max(1, Math.round(r.width)); ch = Math.max(1, Math.round(r.height));
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  fit(); refresh();
}

/* ---------- desenho ---------- */
function poly(c, pts) { c.beginPath(); pts.forEach(([x, y], i) => { const [a, b] = P(x, y); i ? c.lineTo(a, b) : c.moveTo(a, b); }); c.closePath(); }
const rectPts = e => [[-e, -e], [L + e, -e], [L + e, W + e], [-e, W + e]];

function drawBall(c, cx, cy, r, id, o) {
  c.save(); c.globalAlpha = o.alpha == null ? 1 : o.alpha;
  c.beginPath(); c.arc(cx + r * 0.2, cy + r * 0.28, r, 0, 7); c.fillStyle = 'rgba(0,0,0,.35)'; c.fill();
  const stripe = id > 8, col = id === 0 ? '#f4f1e8' : COL[stripe ? id - 8 : id];
  c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fillStyle = stripe || id === 0 ? '#f4f1e8' : col; c.fill();
  if (stripe) { c.save(); c.beginPath(); c.arc(cx, cy, r, 0, 7); c.clip(); c.fillStyle = col; c.fillRect(cx - r, cy - r * 0.52, 2 * r, r * 1.04); c.restore(); }
  if (id > 0 && r >= 6.5) {
    c.beginPath(); c.arc(cx, cy, r * 0.52, 0, 7); c.fillStyle = '#f7f4ea'; c.fill();
    c.fillStyle = '#111'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 ${Math.round(r * 0.78)}px "Barlow Condensed","Arial Narrow",sans-serif`; c.fillText(String(id), cx, cy + r * 0.05);
  }
  const g = c.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.05, cx, cy, r);
  g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(0.35, 'rgba(255,255,255,.08)'); g.addColorStop(1, 'rgba(0,0,0,.28)');
  c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fillStyle = g; c.fill();
  if (o.ring) { c.beginPath(); c.arc(cx, cy, r + 1.6, 0, 7); c.lineWidth = 2; c.strokeStyle = o.ring; c.stroke(); }
  c.restore();
  if (o.mark) { c.beginPath(); c.arc(cx, cy, r + 4.2, 0, 7); c.lineWidth = 2.2; c.strokeStyle = o.mark; c.stroke(); }
}

function drawScene(c) {
  const e1 = CUSH + RAIL, s = V.s;
  poly(c, rectPts(e1)); c.fillStyle = '#5a3a22'; c.fill(); c.lineJoin = 'round'; c.lineWidth = 1; c.strokeStyle = '#26160a'; c.stroke();
  poly(c, rectPts(CUSH)); c.fillStyle = '#10432f'; c.fill();
  poly(c, rectPts(0));
  const [mx, my] = P(L / 2, W / 2), gr = c.createRadialGradient(mx, my, 0, mx, my, Math.hypot(L, W) * s * 0.55);
  gr.addColorStop(0, '#22805c'); gr.addColorStop(1, '#165a41'); c.fillStyle = gr; c.fill();

  // losangos nos trilhos (7 nas laterais longas, 3 nas curtas)
  c.fillStyle = '#e8dcc0'; const dr = Math.max(1.3, 0.85 * s), mid = CUSH + RAIL / 2;
  const dia = (x, y) => { const [a, b] = P(x, y); c.beginPath(); c.moveTo(a, b - dr); c.lineTo(a + dr, b); c.lineTo(a, b + dr); c.lineTo(a - dr, b); c.closePath(); c.fill(); };
  for (let k = 1; k <= 7; k++) if (k !== 4) { dia(L * k / 8, -mid); dia(L * k / 8, W + mid); }
  for (let k = 1; k <= 3; k++) { dia(-mid, W * k / 4); dia(L + mid, W * k / 4); }

  // linha da cabeceira e marcas
  c.strokeStyle = 'rgba(255,255,255,.13)'; c.lineWidth = 1; c.setLineDash([4, 5]);
  c.beginPath(); let [a, b] = P(L * 0.25, 0); c.moveTo(a, b); [a, b] = P(L * 0.25, W); c.lineTo(a, b); c.stroke(); c.setLineDash([]);
  c.fillStyle = 'rgba(255,255,255,.28)';
  for (const fx of [0.25, 0.5, 0.75]) { [a, b] = P(L * fx, W / 2); c.beginPath(); c.arc(a, b, Math.max(1, 0.5 * s), 0, 7); c.fill(); }

  const t = hidden() ? null : A && A.target, sh = t && t.shot;
  // caçapas
  POCKETS.forEach((p, i) => {
    const [x, y] = P(p.cx, p.cy);
    c.beginPath(); c.arc(x, y, PR * s, 0, 7); c.fillStyle = '#050807'; c.fill();
    c.lineWidth = 1.5; c.strokeStyle = '#2a1a0d'; c.stroke();
    if (sh && sh.pi === i) { c.beginPath(); c.arc(x, y, PR * s + 2, 0, 7); c.lineWidth = 2.5; c.strokeStyle = DIF[sh.cls].c; c.stroke(); }
  });

  // linhas de mira
  if (sh) {
    const col = DIF[sh.cls].c, Pk = POCKETS[sh.pi];
    const [x1, y1] = P(t.ball.x, t.ball.y), [x2, y2] = P(Pk.ax, Pk.ay);
    c.lineCap = 'round'; c.strokeStyle = col; c.lineWidth = 2.6; c.beginPath(); c.moveTo(x1, y1);
    if (sh.bounce) { const [kx, ky] = P(sh.bounce.x, sh.bounce.y); c.lineTo(kx, ky); }
    c.lineTo(x2, y2); c.stroke();
    if (sh.bounce) { const [kx, ky] = P(sh.bounce.x, sh.bounce.y); c.beginPath(); c.arc(kx, ky, Math.max(3, 0.7 * s), 0, 7); c.fillStyle = col; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#0c120f'; c.stroke(); }
    const [cx0, cy0] = P(S.cue.x, S.cue.y), [gx, gy] = P(sh.g.x, sh.g.y);
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.8; c.setLineDash([7, 5]);
    c.beginPath(); c.moveTo(cx0, cy0);
    if (sh.cueBounce) { const [kx, ky] = P(sh.cueBounce.x, sh.cueBounce.y); c.lineTo(kx, ky); }
    c.lineTo(gx, gy); c.stroke(); c.setLineDash([]);
    if (sh.cueBounce) { const [kx, ky] = P(sh.cueBounce.x, sh.cueBounce.y); c.beginPath(); c.arc(kx, ky, Math.max(3, 0.7 * s), 0, 7); c.fillStyle = '#ffffff'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#0c120f'; c.stroke(); }
  }

  // bolas
  const cur = S.turn;
  for (const b of S.balls) {
    if (!b.on) continue;
    const [x, y] = P(b.x, b.y), ow = ownerOf(b.id);
    const isT = t && t.ball === b;
    drawBall(c, x, y, R * s, b.id, { alpha: ow === null || ow === cur || isT ? 1 : 0.42, ring: ow === null ? null : PCOL[ow], mark: isT ? '#ffd166' : null });
  }
  { const [x, y] = P(S.cue.x, S.cue.y); drawBall(c, x, y, R * s, 0, {}); }

  // bola fantasma, ponto de contato e bloqueios
  if (sh) {
    const [gx, gy] = P(sh.g.x, sh.g.y);
    c.beginPath(); c.arc(gx, gy, R * s, 0, 7); c.fillStyle = 'rgba(255,209,102,.18)'; c.fill();
    c.lineWidth = 2; c.strokeStyle = '#ffd166'; c.setLineDash([5, 4]); c.stroke(); c.setLineDash([]);
    const [px, py] = P((sh.g.x + t.ball.x) / 2, (sh.g.y + t.ball.y) / 2);
    c.beginPath(); c.arc(px, py, Math.max(2.2, 0.55 * s), 0, 7); c.fillStyle = '#ffd166'; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#1a1405'; c.stroke();
    if (t.fin) {
      const f = t.fin;
      c.strokeStyle = 'rgba(120,200,255,.9)'; c.lineWidth = 1.8; c.setLineDash([2, 5]); c.beginPath();
      f.pts.forEach((p, i) => { const [qx, qy] = P(p.x, p.y); i ? c.lineTo(qx, qy) : c.moveTo(qx, qy); });
      c.stroke(); c.setLineDash([]);
      const [fc, fd] = P(f.x, f.y);
      c.beginPath(); c.arc(fc, fd, R * s, 0, 7); c.fillStyle = 'rgba(244,241,232,.25)'; c.fill(); c.lineWidth = 2; c.strokeStyle = f.scratch ? '#ff5d5d' : 'rgba(160,215,255,.95)'; c.stroke();
    }
    for (const k of sh.blockers) {
      const o = S.balls.find(q => q.id === k.id); if (!o) continue;
      const [ox, oy] = P(o.x, o.y); c.beginPath(); c.arc(ox, oy, R * s + 3.5, 0, 7); c.lineWidth = 2.4; c.strokeStyle = '#ff5d5d'; c.stroke();
    }
  }
}

function drawLoupe() {
  const o = drag.obj, [bx, by] = P(o.x, o.y), rad = 58;
  const lx = clamp(bx, rad + 6, cw - rad - 6);
  let ly = by - rad - 54; if (ly < rad + 6) ly = Math.min(by + rad + 54, ch - rad - 6);
  const s2 = Math.max(V.s * 3.2, 7.5), old = V;
  V = old.rot ? { s: s2, rot: true, ox: lx - (W - o.y) * s2, oy: ly - o.x * s2 } : { s: s2, rot: false, ox: lx - o.x * s2, oy: ly - o.y * s2 };
  ctx.save(); ctx.beginPath(); ctx.arc(lx, ly, rad, 0, 7); ctx.clip(); ctx.fillStyle = '#0b0f0d'; ctx.fillRect(lx - rad, ly - rad, 2 * rad, 2 * rad);
  drawScene(ctx); ctx.restore(); V = old;
  ctx.beginPath(); ctx.arc(lx, ly, rad, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = '#ffd166'; ctx.stroke();
}

function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
  drawScene(ctx);
  if (drag) drawLoupe();
}

/* ---------- textos ---------- */
function pocketLabel(pi) {
  const p = POCKETS[pi], [x, y] = P(p.x, p.y), [mx, my] = P(L / 2, W / 2);
  const hw = (V.rot ? W : L) / 2 * V.s, hh = (V.rot ? L : W) / 2 * V.s;
  const rx = (x - mx) / hw, ry = (y - my) / hh;
  const h = rx < -0.5 ? 'esquerdo' : rx > 0.5 ? 'direito' : null, v = ry < -0.5 ? 'superior' : ry > 0.5 ? 'inferior' : null;
  if (h && v) return `do canto ${v} ${h}`;
  if (h) return `do meio, lado ${h}`;
  return `do meio, lado de ${v === 'superior' ? 'cima' : 'baixo'}`;
}
function railLabel(pt) {
  const [x, y] = P(pt.x, pt.y), [mx, my] = P(L / 2, W / 2);
  const rx = (x - mx) / ((V.rot ? W : L) / 2 * V.s), ry = (y - my) / ((V.rot ? L : W) / 2 * V.s);
  return Math.abs(rx) > Math.abs(ry) ? (rx < 0 ? 'da esquerda' : 'da direita') : (ry < 0 ? 'de cima' : 'de baixo');
}
function thickness(theta) {
  if (theta < 7) return 'bola cheia, mirando no centro';
  const f = theta < 22 ? '3/4' : theta < 39 ? '1/2' : theta < 55 ? '1/4' : '1/8';
  return `pegue ${f} da bola`;
}
function ballCss(id) {
  const c = COL[id > 8 ? id - 8 : id];
  return id > 8 ? `linear-gradient(#f4f1e8 0 24%, ${c} 24% 76%, #f4f1e8 76%)` : c;
}
function groupLabel(i) {
  if (S.mode === 'pi') { const g = S.parity[i]; return g == null ? 'Mesa aberta' : g === 'par' ? 'Pares' : 'Ímpares'; }
  const [s1, s2] = S.split; return i === 0 ? `Bolas 2–${s1}` : i === 1 ? `Bolas ${s1 + 1}–${s2}` : `Bolas ${s2 + 1}–15`;
}

function renderPlayers() {
  if (S.train) { $('#players').innerHTML = '<div class="trainbar">Modo treino · bolas aleatórias</div>'; return; }
  let h = '';
  for (let i = 0; i < nPlayers(); i++) {
    const open = S.mode === 'pi' && S.parity[0] == null;
    const cnt = open ? `${S.balls.filter(b => b.on).length} na mesa` : `${S.balls.filter(b => b.on && owns(i, b.id)).length} na mesa`;
    h += `<button class="chip" data-p="${i}" aria-pressed="${S.turn === i}" style="--c:${PCOL[i]}"><span class="nm">${PNAME[i]}</span><span class="gr">${groupLabel(i)}</span><span class="ct">${S.turn === i ? 'Vez · ' : ''}${cnt}</span></button>`;
  }
  $('#players').innerHTML = h;
}

function cueSvg(h, auto) {
  const lab = hitBat(h);
  return `<svg viewBox="0 0 100 100" role="img" aria-label="${lab} da bola branca. Toque para escolher outro ponto."><defs><radialGradient id="cbg" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#e9e5d8"/><stop offset="1" stop-color="#b9b4a4"/></radialGradient></defs><circle cx="50" cy="50" r="46" fill="url(#cbg)" stroke="#000000" stroke-opacity=".4"/><circle cx="50" cy="50" r="34" fill="none" stroke="#c0392b" stroke-opacity=".35" stroke-dasharray="2 3"/><path d="M50 8v84M8 50h84" stroke="#8a8676" stroke-width="1" stroke-dasharray="3 3" opacity=".7" fill="none"/><circle cx="${50 + h.x * 46}" cy="${50 + h.y * 46}" r="7.5" fill="#d6342f" stroke="#ffffff" stroke-width="2"/></svg><small>${lab}${auto ? ' (auto)' : ''}</small>`;
}

function updateUI() {
  renderPlayers();
  $('#notice').textContent = !S.train && S.mode === 'pi' && S.parity[0] == null ? 'Mesa aberta: a primeira bola que cair define quem é par e quem é ímpar.' : '';
  const t = A.target, hide = hidden();

  // atalhos para as outras bolas
  const items = hide ? [] : A.list.filter(e => e.shot);
  $('#rank').innerHTML = items.length > 1 ? items.map(e => {
    const id = e.ball.id, d = DIF[e.shot.cls];
    return `<button class="rk" data-b="${id}" aria-pressed="${!!t && t.ball.id === id}" aria-label="Bola ${id}, ${d.l}"><span class="mb" style="background:${ballCss(id)};${id === 1 || id === 9 ? 'color:#111' : ''}">${id}</span><span class="dot" style="--dc:${d.c}"></span>${d.l}${e.shot.bounce || e.shot.cueBounce ? ' · tabela' : ''}</button>`;
  }).join('') : '';

  let title = '', detail = '', pill = '';
  const who = PNAME[S.turn];
  if (hide) {
    title = 'Treino de mira';
    detail = 'Olhe a mesa e decida qual bola e qual caçapa você jogaria. Toque numa bola (e numa caçapa, se quiser) para marcar sua escolha. Depois toque em Mostrar mira para comparar.';
  } else if (t && t.shot) {
    const sh = t.shot, d = DIF[sh.cls], side = sh.cross > 0 ? 'esquerdo' : 'direito';
    title = `Bola ${t.ball.id}${sh.bounce ? ' de tabela' : sh.cueBounce ? ', branca de tabela' : ''} ${pocketLabel(sh.pi)}`;
    pill = `<span class="pill" style="--dc:${d.c}">${d.l}</span>`;
    const how = sh.theta < 7 ? thickness(sh.theta) : `${thickness(sh.theta)}, pelo lado <b>${side}</b>`;
    if (sh.blocked) {
      const k = sh.blockers[0];
      detail = `<b>Caminho ${k.where} passa pela bola ${k.id}.</b> Toque em outra bola ou em outra caçapa.`;
    } else {
      const dist = (sh.d1 / 100).toFixed(1).replace('.', ',');
      if (sh.cueBounce) detail = `<b>A branca bate antes na lateral ${railLabel(sh.cueBounce)}:</b> mire a branca no ponto marcado na borda e ela segue até a bola fantasma (${dist} m no total). Corte de <b>${Math.round(sh.theta)}°</b> · ${how}. Tabela erra mais, então confira o ponto da borda.`;
      else detail = `Corte de <b>${Math.round(sh.theta)}°</b> · ${how}. Mire a branca na bola fantasma, a ${dist} m.`;
      if (sh.bounce) detail = `<b>Tabela na lateral ${railLabel(sh.bounce)}:</b> a bola alvo bate na borda no ponto marcado e segue para a caçapa. ` + detail + ' Tabela erra mais, então confira o ponto da borda.';
    }
  } else if (t) {
    title = `Bola ${t.ball.id}: sem tacada`; detail = t.reason || '';
  } else if (!A.pool.length) {
    title = `${who} não tem bolas na mesa`; detail = 'Passe a vez ou reinicie a partida.';
  } else {
    title = `${who}: sem tacada agora`;
    detail = 'Nenhuma bola sua tem caminho até uma caçapa, nem de tabela. Pense numa jogada de segurança.';
  }
  let extra = '';
  if (!hide && t && t.shot && !t.shot.blocked && t.fin) {
    const f = t.fin, m = (f.pts.reduce((s, p, i) => i ? s + Math.hypot(p.x - f.pts[i - 1].x, p.y - f.pts[i - 1].y) : 0, 0) / 100).toFixed(1).replace('.', ',');
    extra = `<br>Força <b>${LEVELS[f.force.use].l}</b>${S.force === 'auto' ? ' (sugerida)' : ''}${f.force.short ? (S.force === 'auto' ? ' <b style="color:#ff6b6b">e ainda é arriscada: exige muita força.</b>' : ' <b style="color:#ff6b6b">é pouca para a bola chegar na caçapa.</b>') : ''}. Branca (${hitWords(t.hit)}${S.hit ? '' : ', sugerido'}) corre ~${m} m` + (f.scratch ? ' <b style="color:#ff6b6b">e pode cair na caçapa.</b>' : f.hitId != null ? ` e pode esbarrar na bola ${f.hitId}.` : f.rail ? ' e rebate na lateral.' : '.') + (t.next ? ` Próxima: bola ${t.next.ball.id} (${DIF[t.next.shot.cls].l}).` : ' Depois ela fica sem tacada.');
    if (Math.abs(t.hit.x) >= 0.12) extra += ' Efeito lateral desvia a branca: ajuste a mira em treino.';
    if (S.train && sel.ball != null && A.list[0] && A.list[0].shot && A.list[0].ball.id !== sel.ball)
      extra += `<br>Melhor opção: bola <b>${A.list[0].ball.id}</b> (${DIF[A.list[0].shot.cls].l}).`;
    else if (S.train && sel.ball != null) extra += '<br>Sua escolha é a melhor opção do app.';
  }
  $('#info').innerHTML = `<div class="t">${title}${pill}</div><div class="d">${detail}${extra}</div>`;

  const fell = $('#b-fell'), pass = $('#b-pass'), und = $('#b-undo'), rst = $('#b-reset');
  if (S.train) {
    fell.disabled = false; fell.textContent = S.reveal ? 'Esconder mira' : 'Mostrar mira';
    pass.textContent = 'Nova jogada'; und.textContent = 'Desfazer'; und.disabled = true; rst.textContent = 'Sair do treino'; rst.classList.remove('warn');
  } else {
    fell.disabled = !t; fell.textContent = t ? `Caiu a ${t.ball.id}` : 'Caiu';
    pass.textContent = 'Passar vez'; und.textContent = 'Desfazer'; und.disabled = !undo.length;
    if (!resetArmed) rst.textContent = 'Reiniciar';
  }
  const mb = $('#modebtn'); mb.textContent = S.shotMode === 'bank' ? 'Só tabela' : 'Direta + tabela'; mb.setAttribute('aria-pressed', String(S.shotMode === 'bank'));
  const eff = t && t.hit ? t.hit : (S.hit || { x: 0, y: 0 });
  $('#spinbtn').textContent = S.hit ? 'Efeito: manual' : 'Auto: ' + hitWords(eff).replace('com ', '');
  $('#spinbtn').setAttribute('aria-pressed', String(!!S.hit));
  const fb = $('#forcebtn'), fi = t && t.fin ? t.fin.force : null;
  fb.textContent = S.force === 'auto' ? 'Auto: ' + (fi ? LEVELS[fi.sug].l : 'força') : 'Força: ' + LEVELS[S.force].l;
  fb.setAttribute('aria-pressed', String(S.force !== 'auto'));
  $('#cueball').innerHTML = hide ? '' : cueSvg(eff, !S.hit);
}

function refresh() { A = analyze(); render(); updateUI(); }

/* ---------- ações ---------- */
function pocketBall(id) {
  const b = S.balls.find(q => q.id === id && q.on); if (!b) return;
  undo.push({ k: 'pocket', id, x: b.x, y: b.y, parity: [...S.parity], turn: S.turn });
  b.on = false;
  if (S.mode === 'pi' && S.parity[0] == null) {
    const par = id % 2 === 0, t = S.turn;
    S.parity[t] = par ? 'par' : 'impar'; S.parity[1 - t] = par ? 'impar' : 'par';
  }
  sel = { ball: null, pocket: null }; save(); refresh();
}
function doUndo() {
  const u = undo.pop(); if (!u) return;
  if (u.k === 'pocket') { const b = S.balls.find(q => q.id === u.id); b.on = true; b.x = u.x; b.y = u.y; S.parity = u.parity; }
  S.turn = u.turn; sel = { ball: null, pocket: null }; save(); refresh();
}
function passTurn() { undo.push({ k: 'turn', turn: S.turn }); S.turn = (S.turn + 1) % nPlayers(); sel = { ball: null, pocket: null }; save(); refresh(); }

let resetArmed = 0;
function newGame() {
  S.turn = 0; S.parity = [null, null]; undo.length = 0; sel = { ball: null, pocket: null };
  rack(); save(); refresh(); buildSheet();
}
function setMode(m) { S.mode = m; S.turn = 0; S.parity = [null, null]; undo.length = 0; sel = { ball: null, pocket: null }; save(); refresh(); buildSheet(); }
function setSize(k) {
  if (!SIZES[k] || k === S.size) return;
  const oL = L, oW = W; setDims(k);
  const f = o => { o.x = clamp(o.x * L / oL, R, L - R); o.y = clamp(o.y * W / oW, R, W - R); };
  f(S.cue); S.balls.forEach(f); undo.length = 0; zoomed = false; fit(); save(); refresh(); buildSheet();
}

/* ---------- modo treino ---------- */
function randomLayout() {
  const ids = shuffled(S.balls.map(b => b.id)), n = 5 + Math.floor(Math.random() * 4), placed = [];
  const place = () => {
    for (let k = 0; k < 300; k++) {
      const x = 14 + Math.random() * (L - 28), y = 14 + Math.random() * (W - 28);
      if (POCKETS.some(p => Math.hypot(p.x - x, p.y - y) < 16)) continue;
      if (placed.every(q => Math.hypot(q.x - x, q.y - y) > D * 1.6)) { const p = { x, y }; placed.push(p); return p; }
    }
    return null;
  };
  S.balls.forEach(b => { b.on = false; });
  S.cue = place() || { x: L * 0.25, y: W / 2 };
  ids.slice(0, n).forEach(id => { const p = place(); if (!p) return; const b = S.balls.find(q => q.id === id); b.on = true; b.x = p.x; b.y = p.y; });
}
function newDrill() {
  for (let tries = 0; tries < 80; tries++) {
    randomLayout(); sel = { ball: null, pocket: null };
    const a = analyze(), t = a.target;
    if (t && t.shot && !t.shot.blocked && t.shot.cls !== 'muito') break;
  }
  S.reveal = false; sel = { ball: null, pocket: null }; refresh();
}
function enterTrain() {
  stash = JSON.parse(JSON.stringify({ mode: S.mode, split: S.split, turn: S.turn, parity: S.parity, cue: S.cue, balls: S.balls, undo }));
  undo = []; S.train = true; S.mode = 'pi'; S.parity = [null, null]; S.turn = 0;
  closeSheets(); newDrill();
}
function exitTrain() {
  if (!S.train || !stash) return;
  Object.assign(S, { mode: stash.mode, split: stash.split, turn: stash.turn, parity: stash.parity, cue: stash.cue, balls: stash.balls });
  undo = stash.undo; stash = null; S.train = false; S.reveal = false; sel = { ball: null, pocket: null }; refresh();
}

/* ---------- salvar e carregar ---------- */
function save() {
  if (S.train) return;
  try { localStorage.setItem(KEY, JSON.stringify({ v: 1, mode: S.mode, split: S.split, turn: S.turn, parity: S.parity, size: S.size, cue: S.cue, balls: S.balls })); } catch (e) {}
}
function load() {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!j || j.v !== 1 || !SIZES[j.size] || !Array.isArray(j.balls) || j.balls.length !== 14) return false;
    const ids = new Set(j.balls.map(b => b.id));
    if (ids.size !== 14 || ![...ids].every(i => Number.isInteger(i) && i >= 2 && i <= 15)) return false;
    setDims(j.size);
    const ok = o => o && Number.isFinite(o.x) && Number.isFinite(o.y) && o.x >= 0 && o.x <= L && o.y >= 0 && o.y <= W;
    if (!ok(j.cue) || !j.balls.every(ok)) return false;
    S.mode = j.mode === '3' ? '3' : 'pi';
    S.split = Array.isArray(j.split) && j.split[0] >= 2 && j.split[0] <= 13 && j.split[1] > j.split[0] && j.split[1] <= 14 ? j.split : [6, 11];
    S.parity = Array.isArray(j.parity) && (j.parity[0] === 'par' || j.parity[0] === 'impar') ? [j.parity[0], j.parity[1]] : [null, null];
    S.turn = clamp(j.turn | 0, 0, nPlayers() - 1);
    S.cue = { x: j.cue.x, y: j.cue.y };
    S.balls = j.balls.map(b => ({ id: b.id, x: b.x, y: b.y, on: b.on !== false }));
    return true;
  } catch (e) { return false; }
}

/* ---------- ajustes ---------- */
function buildSheet() {
  const [s1, s2] = S.split;
  let h = '<h2>Ajustes</h2>';
  if (S.train) {
    h += '<div class="grp"><div class="lbl">Treino</div><p class="note">Você está no modo treino. Sua partida continua guardada e volta quando você sair.</p><button class="btn wide" data-act="train-off">Sair do treino</button></div>';
    h += '<button class="btn primary wide" data-act="close">Fechar</button>';
    $('#card').innerHTML = h; return;
  }
  h += `<div class="grp"><div class="lbl">Jogadores</div><div class="seg">
    <button data-act="mode" data-v="pi" aria-pressed="${S.mode === 'pi'}">2 ou dupla</button>
    <button data-act="mode" data-v="3" aria-pressed="${S.mode === '3'}">3 jogadores</button></div></div>`;
  if (S.mode === 'pi') {
    const open = S.parity[0] == null;
    const txt = open ? 'A mesa está aberta. A primeira bola que cair define quem é par e quem é ímpar.'
      : `A é ${S.parity[0] === 'par' ? 'par' : 'ímpar'} e B é ${S.parity[1] === 'par' ? 'par' : 'ímpar'}.`;
    h += `<div class="grp"><div class="lbl">Par e ímpar</div><p class="note">${txt}</p><div class="row">
      <button data-act="swap" ${open ? 'disabled' : ''}>Trocar par e ímpar</button>
      <button data-act="reopen" ${open ? 'disabled' : ''}>Reabrir mesa</button></div></div>`;
  } else {
    let oa = '', ob = '';
    for (let i = 2; i <= 13; i++) oa += `<option value="${i}" ${i === s1 ? 'selected' : ''}>2 a ${i}</option>`;
    for (let i = s1 + 1; i <= 14; i++) ob += `<option value="${i}" ${i === s2 ? 'selected' : ''}>${s1 + 1} a ${i}</option>`;
    h += `<div class="grp"><div class="lbl">Faixas das bolas</div>
      <div class="sel"><span>Jogador A</span><select id="sel-a" aria-label="Faixa do jogador A">${oa}</select></div>
      <div class="sel"><span>Jogador B</span><select id="sel-b" aria-label="Faixa do jogador B">${ob}</select></div>
      <p class="note">O jogador C fica com as bolas ${s2 + 1} a 15.</p></div>`;
  }
  h += `<div class="grp"><div class="lbl">Mesa</div><div class="seg">` +
    Object.keys(SIZES).map(k => `<button data-act="size" data-v="${k}" aria-pressed="${S.size === k}">${SIZE_LABEL[k]}<br><small>${(SIZES[k][0] / 100).toFixed(2).replace('.', ',')} × ${(SIZES[k][1] / 100).toFixed(2).replace('.', ',')} m</small></button>`).join('') +
    `</div><p class="note">Bolas de 5,2 cm. A tacada é calculada pela geometria da mesa, então use o tamanho mais próximo da sua.</p></div>`;
  h += `<div class="grp"><div class="lbl">Treino</div><p class="note">Sorteia bolas na mesa. Você escolhe a jogada de cabeça e depois confere com o app.</p><button class="btn wide" data-act="train-on">Começar treino</button></div>`;
  h += `<div class="grp"><div class="lbl">Foto da mesa (experimental)</div><p class="note">Tire uma foto de cima da mesa. Você marca os 4 cantos do pano e o app tenta achar as bolas. Confira os números antes de aplicar.</p><button class="btn wide" data-act="photo">Escolher foto</button></div>`;
  h += '<button class="btn primary wide" data-act="close">Fechar</button>';
  $('#card').innerHTML = h;
}
function closeSheets() { $('#sheet').hidden = true; }
function openSheet(on) { $('#sheet').hidden = !on; if (on) { buildSheet(); const f = $('#card').querySelector('button'); if (f) f.focus(); } }

$('#sheet').addEventListener('click', e => {
  if (e.target === $('#sheet')) return openSheet(false);
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'close') openSheet(false);
  else if (a === 'mode') setMode(b.dataset.v);
  else if (a === 'size') setSize(b.dataset.v);
  else if (a === 'swap') { S.parity = [S.parity[1], S.parity[0]]; save(); refresh(); buildSheet(); }
  else if (a === 'reopen') { S.parity = [null, null]; save(); refresh(); buildSheet(); }
  else if (a === 'train-on') enterTrain();
  else if (a === 'train-off') { exitTrain(); openSheet(false); }
  else if (a === 'photo') $('#photo-in').click();
});
$('#sheet').addEventListener('change', e => {
  if (e.target.id === 'sel-a') { S.split[0] = +e.target.value; if (S.split[1] <= S.split[0]) S.split[1] = S.split[0] + 1; }
  else if (e.target.id === 'sel-b') S.split[1] = +e.target.value; else return;
  sel = { ball: null, pocket: null }; save(); refresh(); buildSheet();
});
$('#btn-set').addEventListener('click', () => openSheet(true));
document.addEventListener('keydown', e => { if (e.key === 'Escape') openSheet(false); });

/* ---------- botões ---------- */
$('#players').addEventListener('click', e => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  const p = +b.dataset.p; if (p === S.turn) return;
  undo.push({ k: 'turn', turn: S.turn }); S.turn = p; sel = { ball: null, pocket: null }; save(); refresh();
});
$('#rank').addEventListener('click', e => {
  const b = e.target.closest('[data-b]'); if (!b) return;
  sel = { ball: +b.dataset.b, pocket: null }; refresh();
});
$('#b-fell').addEventListener('click', () => {
  if (S.train) { S.reveal = !S.reveal; refresh(); return; }
  if (A.target) pocketBall(A.target.ball.id);
});
$('#b-pass').addEventListener('click', () => { if (S.train) newDrill(); else passTurn(); });
$('#b-undo').addEventListener('click', doUndo);
$('#fit').addEventListener('click', resetZoom);
$('#forcebtn').addEventListener('click', () => { const o = ['auto', 'suave', 'media', 'forte']; S.force = o[(o.indexOf(S.force) + 1) % 4]; refresh(); });
$('#spinbtn').addEventListener('click', () => { S.hit = S.hit ? null : { ...((A.target && A.target.hit) || { x: 0, y: 0 }) }; refresh(); });
$('#modebtn').addEventListener('click', () => { S.shotMode = S.shotMode === 'bank' ? 'auto' : 'bank'; sel = { ball: null, pocket: null }; refresh(); });
$('#b-reset').addEventListener('click', e => {
  const btn = e.currentTarget;
  if (S.train) { exitTrain(); return; }
  if (!resetArmed) {
    resetArmed = setTimeout(() => { resetArmed = 0; btn.textContent = 'Reiniciar'; btn.classList.remove('warn'); }, 3000);
    btn.textContent = 'Confirmar?'; btn.classList.add('warn');
  } else {
    clearTimeout(resetArmed); resetArmed = 0; btn.textContent = 'Reiniciar'; btn.classList.remove('warn'); newGame();
  }
});

/* ---------- escolher o ponto do taco na bola branca ---------- */
let cueDrag = false;
function hitFromEvent(e) {
  const svg = $('#cueball svg'); if (!svg) return;
  const r = svg.getBoundingClientRect();
  let x = ((e.clientX - r.left) / r.width * 100 - 50) / 46, y = ((e.clientY - r.top) / r.height * 100 - 50) / 46;
  const m = Math.hypot(x, y); if (m > 0.75) { x *= 0.75 / m; y *= 0.75 / m; }
  if (m < 0.08) { x = 0; y = 0; }
  S.hit = { x: +x.toFixed(2), y: +y.toFixed(2) }; refresh();
}
$('#cueball').addEventListener('pointerdown', e => { if (hidden()) return; $('#cueball').setPointerCapture(e.pointerId); cueDrag = true; hitFromEvent(e); });
$('#cueball').addEventListener('pointermove', e => { if (cueDrag) hitFromEvent(e); });
$('#cueball').addEventListener('pointerup', () => { cueDrag = false; });
$('#cueball').addEventListener('pointercancel', () => { cueDrag = false; });

/* ---------- toque e arraste na mesa ---------- */
function hitAt(sx, sy) {
  const w = toW(sx, sy), hr = Math.max(R * 1.4, 18 / V.s);
  let best = null, bd = 1e9;
  const test = (o, kind) => { const d = Math.hypot(o.x - w.x, o.y - w.y); if (d < hr && d < bd) { bd = d; best = { kind, obj: o }; } };
  S.balls.forEach(b => b.on && test(b, 'ball')); test(S.cue, 'cue');
  return best;
}
function pocketAt(sx, sy) {
  const w = toW(sx, sy), hr = Math.max(PR + 1, 22 / V.s);
  let best = null, bd = 1e9;
  POCKETS.forEach((p, i) => { const d = Math.hypot(p.cx - w.x, p.cy - w.y); if (d < hr && d < bd) { bd = d; best = i; } });
  return best;
}
function moveObj(o, w) {
  let x = clamp(w.x, R, L - R), y = clamp(w.y, R, W - R);
  const others = [S.cue, ...S.balls.filter(b => b.on)].filter(q => q !== o);
  for (let it = 0; it < 4; it++) {
    for (const q of others) {
      const dx = x - q.x, dy = y - q.y, d = Math.hypot(dx, dy);
      if (d < D) { const ux = d > 1e-6 ? dx / d : 1, uy = d > 1e-6 ? dy / d : 0; x = q.x + ux * D; y = q.y + uy * D; }
    }
    x = clamp(x, R, L - R); y = clamp(y, R, W - R);
  }
  o.x = x; o.y = y;
}
function tap(g) {
  if (g.hit) {
    if (g.hit.kind === 'ball') { const id = g.hit.obj.id; sel = sel.ball === id ? { ball: null, pocket: null } : { ball: id, pocket: null }; }
    else sel = { ball: null, pocket: null };
  } else {
    const pk = pocketAt(g.start.x, g.start.y);
    if (pk != null && A.target && !(hidden() && sel.ball == null)) {
      sel = sel.ball === A.target.ball.id && sel.pocket === pk ? { ball: sel.ball, pocket: null } : { ball: A.target.ball.id, pocket: pk };
    } else sel = { ball: null, pocket: null };
  }
}
const local = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

cv.addEventListener('pointerdown', e => {
  cv.setPointerCapture(e.pointerId);
  $('#hint').hidden = true; try { localStorage.setItem('mira-hint', '1'); } catch (er) {}
  const p = local(e); ptrs.set(e.pointerId, p);
  if (ptrs.size === 1) gesture = { type: 'single', start: p, moved: false, hit: hitAt(p.x, p.y), v0: { ...V } };
  else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    gesture = { type: 'pinch', d0: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...V } };
    drag = null;
  }
});
cv.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId) || !gesture) return;
  const p = local(e); ptrs.set(e.pointerId, p);
  if (gesture.type === 'pinch') {
    if (ptrs.size < 2) return;
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const g = gesture, s = clamp(g.v0.s * d / g.d0, fitV.s, fitV.s * 6), ratio = s / g.v0.s;
    zoomTo(s, mid.x - (g.mid0.x - g.v0.ox) * ratio, mid.y - (g.mid0.y - g.v0.oy) * ratio);
    return;
  }
  const g = gesture, dx = p.x - g.start.x, dy = p.y - g.start.y;
  if (!g.moved && Math.hypot(dx, dy) > 7) g.moved = true;
  if (!g.moved) return;
  if (g.hit) { drag = { obj: g.hit.obj }; moveObj(g.hit.obj, toW(p.x, p.y)); refresh(); }
  else if (zoomed) { V = { ...V, ox: g.v0.ox + dx, oy: g.v0.oy + dy }; render(); }
});
function endPtr(e) {
  if (!ptrs.delete(e.pointerId)) return;
  const g = gesture;
  if (!g) return;
  if (g.type === 'pinch') { if (ptrs.size < 2) { gesture = null; drag = null; render(); } return; }
  gesture = null; drag = null;
  if (!g.moved && e.type === 'pointerup') tap(g); else save();
  refresh();
}
cv.addEventListener('pointerup', endPtr);
cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const p = local(e), k = Math.exp(-e.deltaY * 0.0016), s = clamp(V.s * k, fitV.s, fitV.s * 6), ratio = s / V.s;
  zoomTo(s, p.x - (p.x - V.ox) * ratio, p.y - (p.y - V.oy) * ratio);
}, { passive: false });

/* ---------- ponte com a leitura por foto ---------- */
window.Mira = {
  dims: () => ({ L, W, R }),
  // cue: {x,y} ou null; list: [{id,x,y}] das bolas vistas. Quem não aparece sai da mesa
  apply(cue, list) {
    if (S.train) return;
    if (cue) { S.cue.x = clamp(cue.x, R, L - R); S.cue.y = clamp(cue.y, R, W - R); }
    S.balls.forEach(b => { b.on = false; });
    for (const it of list) { const b = S.balls.find(q => q.id === it.id); if (b) { b.on = true; b.x = clamp(it.x, R, L - R); b.y = clamp(it.y, R, W - R); } }
    for (const b of S.balls) if (b.on) moveObj(b, { x: b.x, y: b.y });
    sel = { ball: null, pocket: null }; undo = []; save(); refresh();
  }
};
// só para o autoteste (selftest.js)
window.__mira = { S, evalShot, bestForBall, cueFinish, analyze, setDims, rack, mirrorPt, forceInfo, POCKETS: () => POCKETS, dims: () => ({ L, W, R, D }), refresh };

/* ---------- início ---------- */
setDims('g');
if (!load()) { rack(); }
try { if (localStorage.getItem('mira-hint')) $('#hint').hidden = true; } catch (e) {}
new ResizeObserver(resize).observe($('#stage'));
resize();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(render);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
if (location.hash === '#selftest') { const s = document.createElement('script'); s.src = 'selftest.js'; document.body.appendChild(s); }
})();
