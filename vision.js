/* Leitura da mesa por foto (experimental). Sem bibliotecas: endireita a foto pelos 4 cantos do pano,
   acha manchas diferentes do pano e trata cada uma como uma bola. Funciona melhor com foto de cima e luz uniforme. */
(() => {
'use strict';
const Vision = {};

/* ---------- matemática ---------- */
function solve(M, y) {
  const n = y.length;
  for (let i = 0; i < n; i++) M[i].push(y[i]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c]; if (Math.abs(d) < 1e-12) return null;
    for (let k = c; k <= n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c]; if (!f) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map(r => r[n]);
}
// leva pontos da mesa (u,v em cm) para pontos da foto (x,y)
Vision.homography = (dst, src) => {
  const M = [], y = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dst[i], [x, yy] = src[i];
    M.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); y.push(x);
    M.push([0, 0, 0, u, v, 1, -u * yy, -v * yy]); y.push(yy);
  }
  return solve(M, y);
};

// ordem horária na imagem (y para baixo), a partir do canto mais ao alto e à esquerda
Vision.sortClockwise = pts => {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return pts.slice().sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
};

// Endireita a foto: devolve uma imagem Lc*ppc por Wc*ppc em que 1 cm = ppc pixels. O lado maior do pano vira o comprimento
Vision.rectify = (img, quad, Lc, Wc, ppc) => {
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const s = d(quad[0], quad[1]) >= d(quad[1], quad[2]) ? 0 : 1;
  const src = [0, 1, 2, 3].map(k => { const p = quad[(s + k) % 4]; return [p.x, p.y]; });
  const h = Vision.homography([[0, 0], [Lc, 0], [Lc, Wc], [0, Wc]], src);
  if (!h) return null;
  const RW = Math.round(Lc * ppc), RH = Math.round(Wc * ppc), out = new Uint8ClampedArray(RW * RH * 4);
  const { data, width: iw, height: ih } = img;
  for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
    const u = (i + 0.5) / ppc, v = (j + 0.5) / ppc, den = h[6] * u + h[7] * v + 1;
    const x = Math.min(Math.max((h[0] * u + h[1] * v + h[2]) / den, 0), iw - 1.001), y = Math.min(Math.max((h[3] * u + h[4] * v + h[5]) / den, 0), ih - 1.001);
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, o = (j * RW + i) * 4;
    for (let c = 0; c < 3; c++) {
      const a = data[(y0 * iw + x0) * 4 + c], b = data[(y0 * iw + x0 + 1) * 4 + c], e = data[((y0 + 1) * iw + x0) * 4 + c], f = data[((y0 + 1) * iw + x0 + 1) * 4 + c];
      out[o + c] = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + e * (1 - fx) * fy + f * fx * fy;
    }
    out[o + 3] = 255;
  }
  return { data: out, w: RW, h: RH };
};

function hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, mx ? d / mx : 0, mx];
}

function kmeans(pts, k) {
  const c = [pts[0]];
  while (c.length < k) {
    let best = pts[0], bd = -1;
    for (const p of pts) { let d = Infinity; for (const q of c) d = Math.min(d, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2); if (d > bd) { bd = d; best = p; } }
    c.push(best);
  }
  for (let it = 0; it < 12; it++) {
    const sx = c.map(() => 0), sy = c.map(() => 0), sn = c.map(() => 0);
    for (const p of pts) {
      let bi = 0, bd = Infinity;
      c.forEach((q, i) => { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (d < bd) { bd = d; bi = i; } });
      sx[bi] += p[0]; sy[bi] += p[1]; sn[bi]++;
    }
    c.forEach((q, i) => { if (sn[i]) c[i] = [sx[i] / sn[i], sy[i] / sn[i]]; });
  }
  return c;
}

// Cor da bola: olha o anel entre 55% e 92% do raio, que não pega o disco branco do número
function ballStats(data, w, h, cx, cy, r) {
  const r0 = 0.55 * r, r1 = 0.92 * r;
  let nA = 0, white = 0, dark = 0, sat = 0, cs = 0, sn = 0, vs = 0, nd = 0, R_ = 0, G_ = 0, B_ = 0;
  for (let y = Math.max(0, Math.floor(cy - r1)); y <= Math.min(h - 1, Math.ceil(cy + r1)); y++)
    for (let x = Math.max(0, Math.floor(cx - r1)); x <= Math.min(w - 1, Math.ceil(cx + r1)); x++) {
      const d = Math.hypot(x - cx, y - cy), i = (y * w + x) * 4;
      if (d <= 0.7 * r) { nd++; R_ += data[i]; G_ += data[i + 1]; B_ += data[i + 2]; }
      if (d < r0 || d > r1) continue;
      nA++;
      const [hh, s, v] = hsv(data[i], data[i + 1], data[i + 2]);
      if (s < 0.25 && v > 0.65) white++;
      else if (v < 0.3) dark++;
      else if (s >= 0.4 && v >= 0.25) { sat++; cs += Math.cos(hh * Math.PI / 180) * s; sn += Math.sin(hh * Math.PI / 180) * s; vs += v; }
    }
  nA = nA || 1; nd = nd || 1;
  return { white: white / nA, dark: dark / nA, sat: sat / nA, hue: sat ? (Math.atan2(sn, cs) * 180 / Math.PI + 360) % 360 : 0, val: sat ? vs / sat : 0, rgb: [R_ / nd | 0, G_ / nd | 0, B_ / nd | 0] };
}

/* ---------- detecção ---------- */
// rect: imagem endireitada. thr: distância de cor (0 a 441) a partir da qual o pixel deixa de ser pano. R: raio da bola em cm
Vision.detect = (rect, Lc, Wc, ppc, R, thr) => {
  const { data, w, h } = rect, n = w * h;
  const med = c => {
    const hist = new Uint32Array(256); let tot = 0;
    for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { hist[data[(y * w + x) * 4 + c]]++; tot++; }
    let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= tot / 2) return v; }
    return 0;
  };
  const cloth = [med(0), med(1), med(2)];
  const mask = new Uint8Array(n), m = Math.round(1.2 * ppc), thr2 = thr * thr;
  for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) {
    const i = (y * w + x) * 4, dr = data[i] - cloth[0], dg = data[i + 1] - cloth[1], db = data[i + 2] - cloth[2];
    if (dr * dr + dg * dg + db * db > thr2) mask[y * w + x] = 1;
  }
  const A0 = Math.PI * (R * ppc) ** 2, seen = new Uint8Array(n), stack = new Int32Array(n), balls = [];
  for (let s0 = 0; s0 < n; s0++) {
    if (!mask[s0] || seen[s0]) continue;
    let sp = 0; stack[sp++] = s0; seen[s0] = 1;
    const px = []; let x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (sp) {
      const p = stack[--sp]; px.push(p);
      const x = p % w, y = (p / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
      if (y < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
    }
    const area = px.length;
    if (area < 0.45 * A0 || area > 4.6 * A0) continue;
    const k = area <= 1.7 * A0 ? 1 : Math.round(area / A0);
    if (k > 4) continue;
    let centers;
    if (k === 1) {
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1, asp = bw / bh;
      if (asp < 0.6 || asp > 1.7 || area / (bw * bh) < 0.55) continue;      // não é redondo: mão, taco ou sombra
      let sx = 0, sy = 0; for (const p of px) { sx += p % w; sy += (p / w) | 0; }
      centers = [[sx / area, sy / area]];
    } else centers = kmeans(px.map(p => [p % w, (p / w) | 0]), k);
    for (const [cx, cy] of centers) {
      const st = ballStats(data, w, h, cx, cy, R * ppc);
      balls.push({ x: (cx + 0.5) / ppc, y: (cy + 0.5) / ppc, px: cx, py: cy, ...st });
    }
  }
  return { balls, cloth };
};

/* ---------- palpite de número ---------- */
const BASE = { yellow: 1, blue: 2, red: 3, purple: 4, orange: 5, green: 6, maroon: 7, black: 8 };
function family(b) {
  if (b.dark > 0.5) return 'black';
  if (b.sat < 0.15) return null;
  const h = b.hue;
  if (h < 12 || h >= 345) return b.val < 0.55 ? 'maroon' : 'red';
  if (h < 40) return b.val < 0.5 ? 'maroon' : 'orange';
  if (h < 70) return 'yellow';
  if (h < 175) return 'green';
  if (h < 255) return 'blue';
  return 'purple';
}
// Marca a branca (anel quase todo claro) e chuta o número das outras pela cor: lisa = 2..8, listrada = 10..15 (e 9 é a amarela listrada)
Vision.assign = balls => {
  let ci = -1, bw = 0.75;
  balls.forEach((b, i) => { b.cue = false; if (b.white >= bw) { bw = b.white; ci = i; } });
  if (ci >= 0) balls[ci].cue = true;
  const used = new Set();
  balls.forEach(b => {
    b.id = null; if (b.cue) return;
    const fam = family(b); if (!fam) return;
    const base = BASE[fam], stripe = b.white >= 0.2 || fam === 'yellow';
    const id = (stripe ? [base + 8, base] : [base, base + 8]).find(v => v >= 2 && v <= 15 && !used.has(v));
    if (id) { b.id = id; used.add(id); }
  });
  balls.forEach(b => {
    if (b.cue || b.id) return;
    for (let v = 2; v <= 15; v++) if (!used.has(v)) { b.id = v; used.add(v); break; }
  });
  return balls;
};

window.Vision = Vision;

/* ---------- tela ---------- */
const $ = s => document.querySelector(s);
let st = null;

function esc(t) { return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function close() { $('#psheet').hidden = true; st = null; }

function start(file) {
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    const sc = Math.min(1, 1600 / Math.max(img.width, img.height)), w = Math.round(img.width * sc), h = Math.round(img.height * sc);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h);
    st = { canvas: c, data: x.getImageData(0, 0, w, h), w, h, pts: [], thr: 70 };
    $('#sheet').hidden = true; $('#psheet').hidden = false; stepCorners();
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    $('#sheet').hidden = true; $('#psheet').hidden = false;
    $('#pcard').innerHTML = '<h2>Foto da mesa</h2><p class="note">Não consegui abrir essa imagem. Tente outra foto (JPG ou PNG).</p><button class="btn wide" id="p-cancel">Fechar</button>';
    $('#p-cancel').onclick = close;
  };
  img.src = url;
}

function stepCorners() {
  $('#pcard').innerHTML = `<h2>Foto da mesa</h2>
    <p class="note">Toque nos 4 cantos do pano, a parte verde onde as bolas rolam. Arraste um ponto para ajustar. Funciona melhor com a foto tirada de cima e a mesa inteira na imagem.</p>
    <canvas id="pc1"></canvas>
    <div class="row"><button id="p-reset">Refazer cantos</button><button id="p-go" class="btn primary" disabled>Continuar</button></div>
    <div class="row"><button id="p-cancel">Cancelar</button></div>`;
  const c = $('#pc1'); c.width = st.w; c.height = st.h;
  let dragI = -1;
  const pos = ev => { const r = c.getBoundingClientRect(); return { x: (ev.clientX - r.left) / r.width * st.w, y: (ev.clientY - r.top) / r.height * st.h, k: st.w / r.width }; };
  const draw = () => {
    const x = c.getContext('2d'); x.drawImage(st.canvas, 0, 0);
    const lw = Math.max(2, st.w / 260);
    if (st.pts.length > 1) { x.beginPath(); st.pts.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); if (st.pts.length === 4) x.closePath(); x.lineWidth = lw; x.strokeStyle = '#ffd166'; x.stroke(); }
    st.pts.forEach((p, i) => { x.beginPath(); x.arc(p.x, p.y, lw * 3.2, 0, 7); x.fillStyle = '#ffd166'; x.fill(); x.lineWidth = lw; x.strokeStyle = '#000'; x.stroke(); x.fillStyle = '#000'; x.font = `700 ${lw * 4}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(i + 1, p.x, p.y + 1); });
    $('#p-go').disabled = st.pts.length < 4;
  };
  c.addEventListener('pointerdown', ev => {
    const p = pos(ev); c.setPointerCapture(ev.pointerId);
    dragI = st.pts.findIndex(q => Math.hypot(q.x - p.x, q.y - p.y) < 28 * p.k);
    if (dragI < 0 && st.pts.length < 4) { st.pts.push({ x: p.x, y: p.y }); dragI = st.pts.length - 1; }
    draw();
  });
  c.addEventListener('pointermove', ev => { if (dragI < 0) return; const p = pos(ev); st.pts[dragI] = { x: p.x, y: p.y }; draw(); });
  c.addEventListener('pointerup', () => { dragI = -1; });
  $('#p-reset').onclick = () => { st.pts = []; draw(); };
  $('#p-cancel').onclick = close;
  $('#p-go').onclick = stepResult;
  draw();
}

function stepResult() {
  const { L, W, R } = window.Mira.dims(), ppc = 2;
  const rect = Vision.rectify(st.data, Vision.sortClockwise(st.pts), L, W, ppc);
  if (!rect) { $('#pcard').innerHTML = '<h2>Foto da mesa</h2><p class="note">Os cantos não formam uma mesa válida. Volte e marque de novo.</p><button class="btn wide" id="p-back">Voltar</button>'; $('#p-back').onclick = stepCorners; return; }
  st.rect = rect; st.dims = { L, W, R, ppc };
  showResult();
}

function showResult() {
  const { L, W, R, ppc } = st.dims;
  const res = Vision.detect(st.rect, L, W, ppc, R, st.thr);
  st.balls = Vision.assign(res.balls);
  let rows = '';
  st.balls.forEach((b, i) => {
    const cur = b.cue ? 'cue' : String(b.id);
    let opts = `<option value="ignore">Ignorar</option><option value="cue" ${cur === 'cue' ? 'selected' : ''}>Branca</option>`;
    for (let v = 2; v <= 15; v++) opts += `<option value="${v}" ${cur === String(v) ? 'selected' : ''}>Bola ${v}</option>`;
    rows += `<div class="prow"><span class="sw" style="background:rgb(${b.rgb.join(',')})"></span><span class="tx">${esc((b.x).toFixed(0))} × ${esc((b.y).toFixed(0))} cm</span><select data-i="${i}" aria-label="Número da bola ${i + 1}">${opts}</select></div>`;
  });
  $('#pcard').innerHTML = `<h2>Bolas encontradas: ${st.balls.length}</h2>
    <p class="note">Confira os números. A leitura erra com reflexo, sombra forte ou cor de bola diferente do esperado. Corrija na lista ou ajuste a sensibilidade. Aplicar troca as posições atuais da mesa.</p>
    <canvas id="pc2"></canvas>
    <label class="note" for="p-thr">Sensibilidade (menor acha mais coisas): ${st.thr}</label>
    <input type="range" id="p-thr" min="40" max="140" step="5" value="${st.thr}">
    <div class="plist" style="margin-top:10px">${rows || '<p class="note">Nenhuma bola encontrada. Aumente a sensibilidade ou marque os cantos de novo.</p>'}</div>
    <p class="note" id="p-err" style="color:#ff8f8f"></p>
    <div class="row"><button id="p-back">Voltar</button><button id="p-ok" class="btn primary">Aplicar na mesa</button></div>`;
  const c = $('#pc2'); c.width = st.rect.w; c.height = st.rect.h;
  const x = c.getContext('2d'), t = document.createElement('canvas'); t.width = st.rect.w; t.height = st.rect.h;
  t.getContext('2d').putImageData(new ImageData(st.rect.data, st.rect.w, st.rect.h), 0, 0);
  x.drawImage(t, 0, 0);
  st.balls.forEach((b, i) => {
    x.beginPath(); x.arc(b.px, b.py, R * ppc, 0, 7); x.lineWidth = 2; x.strokeStyle = b.cue ? '#ffffff' : '#ffd166'; x.stroke();
    x.fillStyle = '#000'; x.strokeStyle = '#fff'; x.lineWidth = 3; x.font = '700 14px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const tx = b.cue ? 'B' : String(b.id); x.strokeText(tx, b.px, b.py); x.fillText(tx, b.px, b.py);
  });
  $('#p-thr').onchange = e => { st.thr = +e.target.value; showResult(); };
  $('#p-back').onclick = stepCorners;
  $('#p-ok').onclick = () => {
    let cue = null, err = '';
    const list = [], used = new Set();
    document.querySelectorAll('#pcard select[data-i]').forEach(s => {
      const b = st.balls[+s.dataset.i], v = s.value;
      if (v === 'ignore') return;
      if (v === 'cue') { if (cue) err = 'Só pode haver uma bola branca.'; cue = { x: b.x, y: b.y }; return; }
      const id = +v; if (used.has(id)) err = `O número ${id} aparece mais de uma vez.`; used.add(id); list.push({ id, x: b.x, y: b.y });
    });
    if (err) { $('#p-err').textContent = err; return; }
    window.Mira.apply(cue, list); close();
  };
}

document.addEventListener('DOMContentLoaded', () => {
  $('#photo-in').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) start(f); });
});
})();
