(function () {
  'use strict';

  const TYPES = 20;
  const STEP = [0, 0.5, 1, -0.5, -1];
  const SYM = { '1': '++', '0.5': '+', '0': '·', '-0.5': '-', '-1': '--' };
  const TAU = Math.PI * 2;
  const $ = (id) => document.getElementById(id);

  // 参数：改完立即生效（粒子大小只影响绘制）
  const PARAMS = [
    { key: 'count', label: '粒子数量', min: 60, max: 2400, step: 20, value: 320, fmt: (v) => String(v) },
    { key: 'rMax', label: '作用半径', min: 30, max: 120, step: 1, value: 66, fmt: (v) => v + ' px' },
    { key: 'k', label: '力度', min: 50, max: 800, step: 10, value: 300, fmt: (v) => String(v) },
    { key: 'core', label: '软核半径', min: 4, max: 30, step: 1, value: 12, fmt: (v) => v + ' px' },
    { key: 'coreK', label: '核排斥', min: 100, max: 2500, step: 50, value: 900, fmt: (v) => String(v) },
    { key: 'drag', label: '阻尼（越小越黏）', min: 0.30, max: 0.95, step: 0.01, value: 0.70, fmt: (v) => (+v).toFixed(2) },
    { key: 'vmax', label: '速度上限', min: 50, max: 500, step: 10, value: 230, fmt: (v) => v + ' px/s' },
    { key: 'size', label: '粒子大小', min: 1, max: 4, step: 0.1, value: 1.8, fmt: (v) => (+v).toFixed(1) + ' px' },
  ];
  const P = {};
  for (const p of PARAMS) P[p.key] = p.value;

  const pal = [];
  for (let i = 0; i < TYPES; i++) {
    pal.push('hsl(' + ((210 + i * 360 / TYPES) % 360).toFixed(1) + ' 70% 64%)');
  }

  let ex = null;
  let n = 0;
  let sel = 0;
  let boundary = 0;
  let paused = false;
  let W = 0, H = 0, dpr = 1;
  let memBuf = null;
  let xv, yv, vxv, vyv, types, tv, prevX, prevY, hasPrev;

  const c = $('c');
  const ctx = c.getContext('2d');
  const pointer = { x: 0, y: 0, down: false };

  let last = 0, fpsN = 0, fpsT = 0;
  let toastTimer = 0;

  function seed() {
    return ((Date.now() & 0x7fffffff) ^ ((Math.random() * 0x7fffffff) | 0)) >>> 0 || 1;
  }
  function fmt(v) { return SYM[String(v)] || '·'; }
  function tint(v) {
    const a = Math.abs(v);
    if (v > 0) return 'rgba(110,168,255,' + (0.10 + 0.13 * a).toFixed(3) + ')';
    if (v < 0) return 'rgba(240,181,90,' + (0.10 + 0.13 * a).toFixed(3) + ')';
    return 'transparent';
  }
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 1300);
  }

  function refreshViews() {
    if (!ex) return;
    const b = ex.memory.buffer;
    if (b === memBuf) return;
    memBuf = b;
    const cap = ex.pl_capacity();
    xv = new Float32Array(b, ex.pl_x_ptr(), cap);
    yv = new Float32Array(b, ex.pl_y_ptr(), cap);
    vxv = new Float32Array(b, ex.pl_vx_ptr(), cap);
    vyv = new Float32Array(b, ex.pl_vy_ptr(), cap);
    types = new Uint8Array(b, ex.pl_types_ptr(), cap);
    tv = new Float32Array(b, ex.pl_table_ptr(), TYPES * TYPES);
    prevX = new Float32Array(cap);
    prevY = new Float32Array(cap);
    hasPrev = new Uint8Array(cap);
  }

  // ---------- 画布 ----------
  function fitCanvas() {
    const r = c.getBoundingClientRect();
    const cw = r.width, ch = r.height;
    if (cw < 2 || ch < 2) return;
    const oldW = W, oldH = H;
    W = cw; H = ch;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.max(1, Math.round(W * dpr));
    c.height = Math.max(1, Math.round(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!ex) return;
    refreshViews();
    if (n > 0) {
      if (oldW > 0 && oldH > 0 && (oldW !== W || oldH !== H)) {
        const sx = W / oldW, sy = H / oldH;
        for (let i = 0; i < n; i++) { xv[i] *= sx; yv[i] *= sy; }
      } else if (oldW <= 0 || oldH <= 0) {
        ex.pl_randomize_positions(seed());
      }
    }
    ex.pl_set_bounds(W, H);
    hasPrev.fill(0);
    draw();
  }

  function draw() {
    if (W <= 0 || H <= 0) return;
    ctx.clearRect(0, 0, W, H);
    const rad = P.size;
    const lw = Math.max(0.8, rad * 0.9);

    // 先画拖尾（同色合并成一条路径）
    for (let t = 0; t < TYPES; t++) {
      ctx.strokeStyle = pal[t];
      ctx.lineWidth = lw;
      ctx.globalAlpha = 0.26;
      ctx.beginPath();
      let any = false;
      for (let i = 0; i < n; i++) {
        if (types[i] !== t || !hasPrev[i]) continue;
        const x = xv[i], y = yv[i], px = prevX[i], py = prevY[i];
        if (Math.abs(x - px) < W * 0.25 && Math.abs(y - py) < H * 0.25) {
          ctx.moveTo(px, py); ctx.lineTo(x, y); any = true;
        }
      }
      if (any) ctx.stroke();
    }

    // 再画粒子
    for (let t = 0; t < TYPES; t++) {
      ctx.fillStyle = pal[t];
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        if (types[i] !== t) continue;
        const x = xv[i], y = yv[i];
        ctx.moveTo(x + rad, y);
        ctx.arc(x, y, rad, 0, TAU);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (let i = 0; i < n; i++) { prevX[i] = xv[i]; prevY[i] = yv[i]; hasPrev[i] = 1; }
  }

  function local(e) {
    const r = c.getBoundingClientRect();
    pointer.x = (e.clientX - r.left) * (W / (r.width || 1));
    pointer.y = (e.clientY - r.top) * (H / (r.height || 1));
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!ex) return;
    if (!fpsT) fpsT = ts;
    if (!last) last = ts;
    if (!paused) {
      const dt = Math.min(Math.max((ts - last) / 1000, 0), 0.033);
      last = ts;
      ex.pl_step(dt, pointer.x, pointer.y, pointer.down ? 1 : 0);
      draw();
    } else {
      last = ts;
    }
    fpsN++;
    if (ts - fpsT >= 500) {
      const fps = fpsN * 1000 / (ts - fpsT);
      $('hudFps').textContent = fps >= 30 ? String(Math.round(fps)) : fps.toFixed(1);
      fpsT = ts; fpsN = 0;
    }
  }

  // ---------- 力表 ----------
  const strip = $('strip');
  const grid = $('grid');
  const chips = [];
  const cells = [];
  const tplBtns = Array.from(document.querySelectorAll('#templates button'));

  function clearTpl() { for (const b of tplBtns) b.classList.remove('on'); }

  function buildTableUI() {
    for (let i = 0; i < TYPES; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = String(i + 1);
      b.style.background = pal[i];
      b.style.color = '#10141c';
      b.setAttribute('aria-label', '第' + (i + 1) + '类');
      b.addEventListener('click', () => { sel = i; paintTableUI(); });
      chips.push(b);
      strip.appendChild(b);
    }
    for (let j = 0; j < TYPES; j++) {
      const b = document.createElement('button');
      b.type = 'button';
      const dot = document.createElement('span'); dot.className = 'td';
      const num = document.createElement('span'); num.className = 'tn'; num.textContent = String(j + 1);
      const sym = document.createElement('span'); sym.className = 'sym';
      b.append(dot, num, sym);
      b.addEventListener('click', () => {
        const idx = sel * TYPES + j;
        const cur = tv[idx];
        const k = STEP.findIndex((v) => Math.abs(v - cur) < 0.01);
        tv[idx] = STEP[(k + 1) % STEP.length];
        clearTpl();
        paintTableUI();
      });
      cells.push({ b, dot, sym });
      grid.appendChild(b);
    }
  }

  function paintTableUI() {
    if (!ex) return;
    for (let i = 0; i < TYPES; i++) {
      const b = chips[i];
      b.classList.toggle('on', i === sel);
      b.setAttribute('aria-pressed', i === sel ? 'true' : 'false');
    }
    for (let j = 0; j < TYPES; j++) {
      const v = tv[sel * TYPES + j];
      const cell = cells[j];
      const col = v > 0 ? '#8fb8ff' : v < 0 ? '#f0b25a' : '#7d879c';
      cell.sym.textContent = fmt(v);
      cell.b.style.color = col;
      cell.b.style.background = tint(v);
      cell.dot.style.background = pal[j];
      cell.b.setAttribute('aria-label',
        '第' + (sel + 1) + '类对第' + (j + 1) + '类：' + (v > 0 ? '吸引' : v < 0 ? '排斥' : '无力'));
    }
    $('rowcap').textContent = '第 ' + (sel + 1) + ' 类 · 把力施加给 20 种粒子';
  }

  // ---------- 参数 ----------
  function applyParams() {
    if (!ex) return;
    ex.pl_set_params(P.rMax, P.k, P.core, P.coreK, P.drag, P.vmax, boundary);
  }

  function setCount(v) {
    if (!ex) return;
    const want = Math.max(60, Math.min(2400, Math.round(v / 20) * 20));
    P.count = want;
    ex.pl_set_count(want, seed());
    n = ex.pl_get_count();
    hasPrev.fill(0);
    $('hudCount').textContent = String(n);
  }

  function buildSliders() {
    const wrap = $('sliders');
    for (const p of PARAMS) {
      const lab = document.createElement('label');
      lab.className = 'slide';
      const row = document.createElement('div');
      row.className = 'srow';
      const nm = document.createElement('span');
      nm.className = 'sname';
      nm.textContent = p.label;
      const val = document.createElement('span');
      val.className = 'sval';
      val.textContent = p.fmt(P[p.key]);
      row.append(nm, val);
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = p.min; inp.max = p.max; inp.step = p.step; inp.value = P[p.key];
      inp.setAttribute('aria-label', p.label);
      inp.addEventListener('input', () => {
        P[p.key] = parseFloat(inp.value);
        val.textContent = p.fmt(P[p.key]);
        if (p.key === 'count') setCount(P.count);
        else if (p.key === 'size') { /* 只在绘制时读取 */ }
        else applyParams();
      });
      p._el = inp;
      p._val = val;
      lab.append(row, inp);
      wrap.appendChild(lab);
    }
  }

  const bBtns = Array.from(document.querySelectorAll('#boundary button'));
  function paintBoundary() {
    for (const x of bBtns) x.classList.toggle('on', Number(x.dataset.b) === boundary);
  }

  function buildControls() {
    for (const b of tplBtns) {
      b.addEventListener('click', () => {
        if (!ex) return;
        ex.pl_set_template(Number(b.dataset.tpl));
        clearTpl();
        b.classList.add('on');
        paintTableUI();
        toast('已换力表 · 粒子位置不变');
      });
    }
    $('randPos').addEventListener('click', () => {
      if (!ex) return;
      ex.pl_randomize_positions(seed());
      hasPrev.fill(0);
      toast('粒子分布已重随机 · 力表不变');
    });
    $('randTable').addEventListener('click', () => {
      if (!ex) return;
      ex.pl_randomize_table(seed());
      clearTpl();
      paintTableUI();
      toast('力表已重随机 · 粒子位置不变');
    });
    const tabBtns = Array.from(document.querySelectorAll('.tabs button'));
    for (const b of tabBtns) {
      b.addEventListener('click', () => {
        for (const x of tabBtns) {
          const on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-selected', on ? 'true' : 'false');
        }
        for (const s of document.querySelectorAll('.tab')) {
          s.classList.toggle('on', s.id === 'tab-' + b.dataset.tab);
        }
      });
    }
    for (const x of bBtns) {
      x.addEventListener('click', () => {
        boundary = Number(x.dataset.b);
        paintBoundary();
        applyParams();
      });
    }
    $('resetParams').addEventListener('click', () => {
      for (const p of PARAMS) {
        P[p.key] = p.value;
        if (p._el) { p._el.value = String(p.value); p._val.textContent = p.fmt(p.value); }
      }
      boundary = 0;
      paintBoundary();
      setCount(P.count);
      applyParams();
      toast('参数已恢复默认');
    });

    c.addEventListener('pointerdown', (e) => {
      if (c.setPointerCapture) c.setPointerCapture(e.pointerId);
      local(e);
      pointer.down = true;
    });
    c.addEventListener('pointermove', (e) => { if (pointer.down) local(e); });
    function endPointer() { pointer.down = false; }
    c.addEventListener('pointerup', endPointer);
    c.addEventListener('pointercancel', endPointer);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---------- 启动 ----------
  async function boot() {
    const b64 = window.WASM_B64;
    if (!b64) throw new Error('缺少 wasm.js');
    const raw = atob(b64);
    const bin = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
    const res = await WebAssembly.instantiate(bin, {});
    ex = res.instance.exports;
    refreshViews();

    buildTableUI();
    buildSliders();
    buildControls();

    fitCanvas();
    ex.pl_set_params(P.rMax, P.k, P.core, P.coreK, P.drag, P.vmax, boundary);
    ex.pl_set_count(P.count, seed());
    n = ex.pl_get_count();
    $('hudCount').textContent = String(n);
    hasPrev.fill(0);
    ex.pl_randomize_table(seed());
    paintBoundary();
    paintTableUI();

    if (window.ResizeObserver) new ResizeObserver(() => fitCanvas()).observe(c);
    window.addEventListener('resize', fitCanvas);

    window.__pl = {
      ready: () => !!ex,
      count: () => n,
      table: () => Array.from(tv.subarray(0, TYPES * TYPES)),
      pos: () => Array.from(xv.subarray(0, n)),
      params: () => Object.assign({}, P, { boundary }),
      pause: (v) => { paused = !!v; last = 0; },
    };

    requestAnimationFrame(frame);
  }

  boot().catch((err) => {
    window.__plError = String(err && err.message ? err.message : err);
    const hint = $('hint');
    if (hint) hint.textContent = '加载失败：' + window.__plError;
  });
})();
