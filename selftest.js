/* Autoteste da geometria e da leitura por foto. Abra index.html#selftest (ou rode com servir.ps1) e veja o resultado no fim da página.
   No Edge sem janela:  msedge --headless --disable-gpu --virtual-time-budget=8000 --dump-dom "file:///E:/Repositorio/Sinuca/index.html#selftest"  */
(() => {
'use strict';
const M = window.__mira, out = [];
let pass = 0, fail = 0;
const ok = (name, cond, info) => { if (cond) { pass++; out.push('PASS ' + name); } else { fail++; out.push('FAIL ' + name + (info !== undefined ? ' -> ' + JSON.stringify(info) : '')); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const { S } = M, { L, W, R, D } = M.dims(), PK = M.POCKETS();

function setup(cue, balls) {
  S.cue.x = cue[0]; S.cue.y = cue[1];
  S.balls.forEach(b => { b.on = false; });
  balls.forEach(([id, x, y]) => { const b = S.balls.find(q => q.id === id); b.on = true; b.x = x; b.y = y; });
}
const others = (b) => S.balls.filter(o => o.on && o !== b);

try {
  /* 1. tacada direta com corte de 45 graus na caçapa do canto (0,0) */
  setup([100, 33.677], [[3, 30, 30]]);
  let b = S.balls.find(q => q.id === 3), r = M.evalShot(S.cue, b, 0, others(b), null, null);
  ok('direta: válida', r.valid, r);
  ok('direta: bola fantasma em (33.68, 33.68)', r.valid && near(r.g.x, 33.677, 0.05) && near(r.g.y, 33.677, 0.05), r.g);
  ok('direta: corte de 45°', r.valid && near(r.theta, 45, 0.3), r.theta);
  ok('direta: entra de frente na caçapa', r.valid && r.phi < 0.5, r.phi);

  /* 2. tacada reta na diagonal */
  setup([80, 80], [[3, 30, 30]]);
  b = S.balls.find(q => q.id === 3); r = M.evalShot(S.cue, b, 0, others(b), null, null);
  ok('reta: corte ~0°', r.valid && r.theta < 0.5, r.theta);

  /* 3. bola no caminho bloqueia */
  setup([80, 80], [[3, 30, 30], [5, 55, 55]]);
  b = S.balls.find(q => q.id === 3); r = M.evalShot(S.cue, b, 0, others(b), null, null);
  ok('bloqueio detectado', r.valid && r.blocked && r.blockers[0].id === 5, r.blockers);

  /* 4. tabela da bola alvo: ângulo de entrada igual ao de saída */
  setup([36, 110], [[3, 40, 60]]);
  b = S.balls.find(q => q.id === 3); r = M.evalShot(S.cue, b, 5, others(b), 0, null);
  ok('tabela: válida', r.valid, r);
  if (r.valid) {
    const bp = r.bounce, aim = { x: PK[5].ax, y: PK[5].ay };
    ok('tabela: bate na linha da borracha (y=R)', near(bp.y, R, 1e-9), bp);
    const s1 = (b.y - bp.y) / (bp.x - b.x), s2 = (aim.y - bp.y) / (aim.x - bp.x);
    ok('tabela: ângulo de entrada = ângulo de saída', near(s1, s2, 1e-6), [s1, s2]);
  }

  /* 5. tabela da branca */
  setup([40, 100], [[3, 150, 60]]);
  b = S.balls.find(q => q.id === 3); r = M.evalShot(S.cue, b, 2, others(b), null, 1);
  ok('tabela da branca: válida', r.valid, r);
  if (r.valid) {
    const bp = r.cueBounce;
    ok('tabela da branca: bate na linha y=W-R', near(bp.y, W - R, 1e-9), bp);
    const s1 = (bp.y - S.cue.y) / (bp.x - S.cue.x), s2 = (bp.y - r.g.y) / (r.g.x - bp.x);
    ok('tabela da branca: ângulo de entrada = de saída', near(s1, s2, 1e-6), [s1, s2]);
    ok('tabela da branca: caminho maior que o direto', r.d1 > Math.hypot(r.g.x - S.cue.x, r.g.y - S.cue.y), r.d1);
  }

  /* 6. posição da branca depois da tacada */
  setup([80, 80], [[3, 30, 30]]);
  b = S.balls.find(q => q.id === 3); r = M.evalShot(S.cue, b, 0, others(b), null, null);
  const fc = M.cueFinish(r, b, { x: 0, y: 0 }), fs = M.cueFinish(r, b, { x: 0, y: -0.5 }), fd = M.cueFinish(r, b, { x: 0, y: 0.5 });
  ok('branca: tacada reta sem efeito para onde bateu', Math.hypot(fc.x - r.g.x, fc.y - r.g.y) < 1, fc);
  const along = p => (p.x - r.g.x) * (b.x - r.g.x) + (p.y - r.g.y) * (b.y - r.g.y);
  ok('branca: seguida anda para frente', along(fs) > 0 && Math.hypot(fs.x - r.g.x, fs.y - r.g.y) > 5, fs);
  ok('branca: puxada volta', along(fd) < 0 && Math.hypot(fd.x - r.g.x, fd.y - r.g.y) > 5, fd);

  /* 7. efeito lateral muda a saída da lateral */
  setup([100, 33.677], [[3, 30, 30]]);
  b = S.balls.find(q => q.id === 3); r = M.evalShot(S.cue, b, 0, others(b), null, null);
  S.force = 'forte';
  const e0 = M.cueFinish(r, b, { x: 0, y: 0 }), eR = M.cueFinish(r, b, { x: 0.5, y: 0 }), eL = M.cueFinish(r, b, { x: -0.5, y: 0 });
  S.force = 'auto';
  ok('lateral: rebate na lateral com força forte', e0.rail === true, e0);
  ok('lateral: efeito direito e esquerdo terminam em lugares diferentes', Math.hypot(eR.x - eL.x, eR.y - eL.y) > 1, [eR, eL]);

  /* 8. todas as bolas do rack têm alguma tacada ou motivo */
  M.rack(); S.parity = [null, null]; S.mode = 'pi'; S.shotMode = 'auto';
  let any = 0; S.balls.forEach(q => { const x = M.bestForBall(q, null); if (x.shot) any++; });
  ok('rack: alguma bola tem tacada', any > 0, any);
  M.refresh();
  ok('painel escreve a sugestão', document.querySelector('#info .t').textContent.length > 3, document.querySelector('#info').textContent);
  ok('bola branca desenhada no painel', document.querySelector('#cueball svg') !== null);
} catch (e) { fail++; out.push('FAIL exceção na geometria: ' + e.message + ' ' + (e.stack || '').split('\n')[1]); }

/* ---------- modo treino e aplicar foto ---------- */
try {
  const $ = s => document.querySelector(s), snap = () => JSON.stringify(S.balls.map(b => [b.id, b.on, b.x, b.y]));
  M.rack(); S.mode = 'pi'; S.parity = [null, null]; M.refresh();
  const before = snap();
  $('#btn-set').click(); $('[data-act="train-on"]').click();
  ok('treino: entrou', S.train === true && $('#b-fell').textContent === 'Mostrar mira', $('#b-fell').textContent);
  ok('treino: painel não entrega a resposta', $('#info .t').textContent === 'Treino de mira', $('#info .t').textContent);
  ok('treino: sorteou de 5 a 8 bolas', S.balls.filter(b => b.on).length >= 5 && S.balls.filter(b => b.on).length <= 8, S.balls.filter(b => b.on).length);
  $('#b-fell').click();
  ok('treino: mostrar mira', S.reveal === true && /Esconder/.test($('#b-fell').textContent) && $('#info .t').textContent !== 'Treino de mira', $('#info .t').textContent);
  $('#b-pass').click();
  ok('treino: nova jogada esconde de novo', S.reveal === false && S.train === true);
  $('#b-reset').click();
  ok('treino: sair restaura a partida', S.train === false && snap() === before);
  window.Mira.apply({ x: 50, y: 60 }, [{ id: 5, x: 100, y: 60 }, { id: 6, x: 140, y: 70 }]);
  ok('foto: aplicar coloca só as bolas lidas', S.balls.filter(b => b.on).length === 2 && S.cue.x === 50 && S.cue.y === 60, S.balls.filter(b => b.on).length);
  S.hit = { x: 0.3, y: -0.3 }; M.refresh();
  ok('efeito manual aparece no desenho', /à direita/.test(document.querySelector('#cueball small').textContent), document.querySelector('#cueball small') && document.querySelector('#cueball small').textContent);
  S.hit = null; M.rack(); M.refresh();
} catch (e) { fail++; out.push('FAIL exceção no treino: ' + e.message + ' ' + (e.stack || '').split('\n')[1]); }

/* ---------- leitura por foto ---------- */
try {
  const V = window.Vision, ppcPhoto = 600 / L;
  const mk = (w, h, x0, y0, tw, th, rot) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.fillStyle = '#4a3020'; g.fillRect(0, 0, w, h); g.fillStyle = '#1d7a52'; g.fillRect(x0, y0, tw, th);
    return { c, g };
  };
  const truth = [['cue', 60, 63], ['red', 200, 40], ['blue', 150, 90], ['black', 180, 60], ['stripe', 100, 100]];
  const col = { cue: '#f4f1e8', red: '#d83030', blue: '#2150d6', black: '#1a1a1a' };
  const { c, g } = mk(700, 400, 50, 50, 600, 300);
  const P = (x, y) => [50 + x * ppcPhoto, 50 + y * ppcPhoto], rr = R * ppcPhoto;
  for (const [k, x, y] of truth) {
    const [px, py] = P(x, y);
    g.beginPath(); g.arc(px, py, rr, 0, 7); g.fillStyle = k === 'stripe' ? '#f4f1e8' : col[k]; g.fill();
    if (k === 'stripe') { g.save(); g.beginPath(); g.arc(px, py, rr, 0, 7); g.clip(); g.fillStyle = '#f0c020'; g.fillRect(px - rr, py - rr * 0.5, 2 * rr, rr); g.restore(); }
  }
  const img = g.getImageData(0, 0, 700, 400);
  // cantos fora de ordem de propósito
  const quad = V.sortClockwise([{ x: 650, y: 350 }, { x: 50, y: 50 }, { x: 50, y: 350 }, { x: 650, y: 50 }]);
  const rect = V.rectify(img, quad, L, W, 2);
  ok('foto: endireitou', !!rect && rect.w === Math.round(L * 2), rect && [rect.w, rect.h]);
  const res = V.detect(rect, L, W, 2, R, 70);
  ok('foto: achou 5 bolas', res.balls.length === 5, res.balls.length);
  const found = truth.map(([k, x, y]) => res.balls.some(b => Math.hypot(b.x - x, b.y - y) < 2.0));
  ok('foto: posições dentro de 2 cm', found.every(Boolean), found);
  V.assign(res.balls);
  const at = (x, y) => res.balls.find(b => Math.hypot(b.x - x, b.y - y) < 2.5) || {};
  ok('foto: branca reconhecida', at(60, 63).cue === true);
  ok('foto: vermelha = 3', at(200, 40).id === 3, at(200, 40).id);
  ok('foto: azul = 2', at(150, 90).id === 2, at(150, 90).id);
  ok('foto: preta = 8', at(180, 60).id === 8, at(180, 60).id);
  ok('foto: amarela listrada = 9', at(100, 100).id === 9, at(100, 100).id);

  // mesa fotografada na vertical: o lado maior do pano continua virando o comprimento
  const v = mk(400, 700, 50, 50, 300, 600), vg = v.g;
  const pv = (x, y) => [50 + y * (300 / W), 50 + x * (600 / L)];     // gira 90°
  for (const [k, x, y] of truth) {
    const [px, py] = pv(x, y);
    vg.beginPath(); vg.arc(px, py, rr, 0, 7); vg.fillStyle = k === 'stripe' ? '#f0c020' : col[k]; vg.fill();
  }
  const rect2 = V.rectify(vg.getImageData(0, 0, 400, 700), V.sortClockwise([{ x: 50, y: 50 }, { x: 350, y: 50 }, { x: 350, y: 650 }, { x: 50, y: 650 }]), L, W, 2);
  const res2 = V.detect(rect2, L, W, 2, R, 70);
  ok('foto na vertical: achou 5 bolas', res2.balls.length === 5, res2.balls.length);
} catch (e) { fail++; out.push('FAIL exceção na foto: ' + e.message + ' ' + (e.stack || '').split('\n')[1]); }

out.push(`SELFTEST DONE pass=${pass} fail=${fail}`);
const pre = document.createElement('pre'); pre.id = 'selftest'; pre.textContent = out.join('\n');
pre.style.cssText = 'position:fixed;inset:0;z-index:99;background:#000;color:#0f0;padding:12px;font:12px monospace;overflow:auto;white-space:pre-wrap';
document.body.appendChild(pre);
})();
