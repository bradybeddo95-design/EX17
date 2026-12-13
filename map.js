/* EX17 offline hydrant & water main map. Plain canvas, no outside libraries, works offline. */
(function () {
  const HYD_CLASSES = [
    { min: 1750, c: '#2f6fe4', label: '1,750+ gpm' },
    { min: 1000, c: '#3aa335', label: '1,000&ndash;1,749 gpm' },
    { min: 500, c: '#f5a623', label: '500&ndash;999 gpm' },
    { min: 1, c: '#e3262e', label: '0&ndash;499 gpm' },
    { min: -Infinity, c: '#7a7f86', label: 'No flow test (est. from main)' }
  ];
  const hydClass = f => HYD_CLASSES.find(k => f >= k.min);
  // Estimate for hydrants with no flow test, from the main size, using the Available Fire Flow values
  const estFlow = d => !(d > 0) ? null : d < 6 ? '~500' : d <= 8 ? '1,000\u20131,750' : '1,750+';
  const MAIN_CLASSES = [
    { test: s => s >= 14, c: '#1d2833', dk: '#e6edf3', w: 4.5, label: '14"+' },
    { test: s => s >= 10, c: '#8b5a2b', dk: '#d49a5e', w: 3.6, label: '10&ndash;12"' },
    { test: s => s === 8, c: '#0f9c9c', dk: '#3fd2d2', w: 2.8, label: '8"' },
    { test: s => s === 6, c: '#9a5ad6', dk: '#c39af0', w: 2.2, label: '6"' },
    { test: s => true, c: '#9aa1a9', dk: '#6c757e', w: 1.4, label: '< 6"' }
  ];
  const mainClass = s => MAIN_CLASSES.findIndex(k => k.test(s));

  let D = null, loading = null;
  // Data files may sit in data/ or at the top level (GitHub uploads can flatten folders)
  const getJSON = name => fetch('data/' + name).then(r => r.ok ? r.json() : fetch(name).then(r2 => { if (!r2.ok) throw new Error(name); return r2.json(); })).catch(() => fetch(name).then(r2 => r2.json()));
  const LAT0 = 45.70, KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KY = 110540;

  function decodeLines(segs) { // delta-encoded 1e5 ints -> Float64Array of meters
    const out = new Float64Array(segs.length);
    let x = 0, y = 0;
    for (let i = 0; i < segs.length; i += 2) {
      x += segs[i]; y += segs[i + 1];
      out[i] = x / 1e5 * KX; out[i + 1] = -y / 1e5 * KY;
    }
    return out;
  }
  function bboxOf(a) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < a.length; i += 2) { const x = a[i], y = a[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return [x0, y0, x1, y1];
  }
  async function load() {
    if (D) return D;
    if (loading) return loading;
    loading = (async () => {
      const [w, r, reg] = await Promise.all([
        getJSON('fd6-water.json'),
        getJSON('fd6-roads.json'),
        getJSON('region.json').catch(() => null)
      ]);
      const rivers = reg ? reg.river.map(rv => { const a = new Float64Array(rv.p.length * 2); rv.p.forEach((c, i) => { a[i * 2] = c[0] * KX; a[i * 2 + 1] = -c[1] * KY; }); return { p: a, b: bboxOf(a) }; }) : [];
      const hyd = w.hyd.map(h => ({ x: h[0] / 1e6 * KX, y: -h[1] / 1e6 * KY, id: h[2], flow: h[3], st: h[4], res: h[5], pit: h[6], date: h[7], dia: h[8], purv: w.purveyors[h[9]] || '' }));
      hyd.sort((a, b) => (a.flow > 0) - (b.flow > 0)); // rated hydrants draw on top
      const mains = [];
      Object.keys(w.mains).forEach(k => {
        const size = +k, ci = mainClass(size);
        w.mains[k].forEach(s => { const p = decodeLines(s); if (p.length >= 4) mains.push({ size, ci, p, b: bboxOf(p) }); });
      });
      // Hydrants without a recorded main size: take the nearest mapped main within 25 m
      const G = 100, grid = new Map(), key = (x, y) => Math.floor(x / G) + ',' + Math.floor(y / G);
      mains.forEach(m => { for (let gx = Math.floor(m.b[0] / G); gx <= Math.floor(m.b[2] / G); gx++) for (let gy = Math.floor(m.b[1] / G); gy <= Math.floor(m.b[3] / G); gy++) { const k = gx + ',' + gy; (grid.get(k) || grid.set(k, []).get(k)).push(m); } });
      hyd.forEach(h => {
        if (h.dia > 0) return;
        let best = null, bd = 25;
        const cands = new Set(); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) (grid.get(key(h.x + dx * G, h.y + dy * G)) || []).forEach(m => cands.add(m));
        cands.forEach(m => { if (!(m.size > 0)) return; const p = m.p; for (let i = 0; i < p.length - 2; i += 2) { const ax = p[i], ay = p[i + 1], dx = p[i + 2] - ax, dy = p[i + 3] - ay; let u = ((h.x - ax) * dx + (h.y - ay) * dy) / (dx * dx + dy * dy || 1); u = Math.max(0, Math.min(1, u)); const d = Math.hypot(ax + u * dx - h.x, ay + u * dy - h.y); if (d < bd) { bd = d; best = m; } } });
        if (best) { h.dia = best.size; h.diaMap = true; }
      });
      const roads = [];
      r.roads.forEach(rd => {
        const cls = r.classes[rd[1]] || '';
        const major = /Interstate|Arterial|State Route/.test(cls) && !/Ramp/.test(cls);
        const priv = /Private|Driveway|Alley/.test(cls);
        rd[3].forEach(s => { const p = decodeLines(s); if (p.length >= 4) roads.push({ name: r.names[rd[0]] || '', major, priv, hwy: /Interstate/.test(cls) && !/Ramp/.test(cls), p, b: bboxOf(p) }); });
      });
      const bnd = new Float64Array(w.boundary.length * 2);
      w.boundary.forEach((c, i) => { bnd[i * 2] = c[0] * KX; bnd[i * 2 + 1] = -c[1] * KY; });
      const bb = w.area ? [w.area[0] * KX, -w.area[3] * KY, w.area[2] * KX, -w.area[1] * KY] : bboxOf(bnd);
      const cover = (w.cover || []).map(r => { const a = new Float64Array(r.length * 2); r.forEach((c, i) => { a[i * 2] = c[0] * KX; a[i * 2 + 1] = -c[1] * KY; }); return a; });
      if (cover.length) { const cb = cover.map(bboxOf); bb[0] = Math.min(...cb.map(b => b[0])); bb[1] = Math.min(...cb.map(b => b[1])); bb[2] = Math.max(...cb.map(b => b[2])); bb[3] = Math.max(...cb.map(b => b[3])); }
      D = { hyd, mains, roads, bnd, bb, cover, rivers, pulled: w.pulled };
      return D;
    })();
    return loading;
  }

  function fmtDate(s) { if (!s) return '\u2014'; const [y, m, d] = s.split('-'); return +m + '/' + +d + '/' + y; }
  const n0 = v => (v && v > 0 ? Math.round(v).toLocaleString() : '\u2014');

  function mount(root, opts) {
    opts = opts || {};
    root.innerHTML =
      '<div class="hm">' +
        '<canvas class="hm-c" aria-label="Map of hydrants and water mains"></canvas>' +
        '<div class="hm-load">Loading map&hellip;</div>' +
        '<div class="hm-btns">' +
          '<button class="hm-b" data-hm="in" aria-label="Zoom in">+</button>' +
          '<button class="hm-b" data-hm="out" aria-label="Zoom out">&minus;</button>' +
          '<button class="hm-b hm-loc" data-hm="loc" aria-label="Show my location"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg></button>' +
          '<button class="hm-b hm-fit" data-hm="fit" aria-label="Show whole district">All</button>' +
          '<button class="hm-b hm-key" data-hm="key" aria-label="Legend">Key</button>' +
        '</div>' +
        '<div class="hm-legend" hidden>' +
          '<div class="hm-lt">Hydrant rating</div>' + HYD_CLASSES.map(k => '<div class="hm-li"><i class="d" style="background:' + k.c + '"></i>' + k.label + '</div>').join('') +
          '<div class="hm-lt">Water main</div>' + MAIN_CLASSES.map(k => '<div class="hm-li"><i class="l" style="background:' + k.c + ';height:' + Math.max(3, k.w + 1) + 'px"></i>' + k.label + '</div>').join('') +
          '<div class="hm-lt">Boundary</div><div class="hm-li"><i class="l dash"></i>Fire District 6</div>' +
          '<div class="hm-src" data-src></div>' +
        '</div>' +
        '<div class="hm-msg" hidden></div>' +
        '<div class="hm-sheet" hidden></div>' +
      '</div>';
    const wrap = root.querySelector('.hm'), cv = root.querySelector('canvas'), ctx = cv.getContext('2d');
    const sheet = root.querySelector('.hm-sheet'), legend = root.querySelector('.hm-legend'), msgEl = root.querySelector('.hm-msg');
    let W = 0, Hh = 0, dpr = 1, raf = 0, alive = true;
    const view = opts.view || { cx: 0, cy: 0, s: 0 }; // s = px per meter
    let sel = null, me = null, watch = null, follow = false;

    function dark() { return getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase() === '#0d1013'; }
    function resize() {
      const r = wrap.getBoundingClientRect(); dpr = Math.min(window.devicePixelRatio || 1, 3);
      W = r.width; Hh = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr);
      cv.style.width = W + 'px'; cv.style.height = Hh + 'px'; draw();
    }
    function fit() {
      if (!D) return; const [x0, y0, x1, y1] = D.bb;
      view.s = Math.min(W / (x1 - x0), Hh / (y1 - y0)) * 0.94; view.cx = (x0 + x1) / 2; view.cy = (y0 + y1) / 2; clamp(); draw();
    }
    function clamp() {
      if (!D) return; const minS = Math.min(W / (D.bb[2] - D.bb[0]), Hh / (D.bb[3] - D.bb[1])) * 0.5;
      view.s = Math.max(minS, Math.min(4, view.s));
      const pad = 2000; view.cx = Math.max(D.bb[0] - pad, Math.min(D.bb[2] + pad, view.cx)); view.cy = Math.max(D.bb[1] - pad, Math.min(D.bb[3] + pad, view.cy));
    }
    const sx = x => (x - view.cx) * view.s + W / 2, sy = y => (y - view.cy) * view.s + Hh / 2;
    const wx = px => (px - W / 2) / view.s + view.cx, wy = py => (py - Hh / 2) / view.s + view.cy;
    function draw() { if (!raf) raf = requestAnimationFrame(render); }

    function strokeSet(list, color, width, dash) {
      ctx.beginPath();
      for (const f of list) { const p = f.p; ctx.moveTo(sx(p[0]), sy(p[1])); for (let i = 2; i < p.length; i += 2) ctx.lineTo(sx(p[i]), sy(p[i + 1])); }
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
    }
    function render() {
      raf = 0; if (!alive) return;
      const dk = dark();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = dk ? '#11161b' : '#f4f2ee'; ctx.fillRect(0, 0, W, Hh);
      if (!D) return;
      const vx0 = wx(-40), vx1 = wx(W + 40), vy0 = wy(-40), vy1 = wy(Hh + 40);
      const vis = f => f.b[2] >= vx0 && f.b[0] <= vx1 && f.b[3] >= vy0 && f.b[1] <= vy1;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const s = view.s;
      // Columbia River
      if (D.rivers.length) strokeSet(D.rivers.filter(vis), dk ? '#1d3a57' : '#b9d6ee', Math.max(6, Math.min(40, s * 900)));
      // Roads
      const rv = D.roads.filter(vis);
      const roadW = Math.max(1, Math.min(14, s * 9));
      const casing = dk ? '#2a323b' : '#d5d0c8', fill = dk ? '#1c232b' : '#ffffff';
      strokeSet(rv.filter(r => r.priv), casing, Math.max(0.8, roadW * 0.55));
      strokeSet(rv.filter(r => !r.priv && !r.major), casing, roadW + 1.5);
      strokeSet(rv.filter(r => r.major), dk ? '#4a3f2a' : '#e2c98f', roadW * 1.5 + 2);
      if (s > 0.12) strokeSet(rv.filter(r => !r.priv && !r.major), fill, roadW);
      if (s > 0.12) strokeSet(rv.filter(r => r.major), dk ? '#5c4f33' : '#f7e3b0', roadW * 1.5);
      // Boundary
      ctx.beginPath(); const b = D.bnd; ctx.moveTo(sx(b[0]), sy(b[1])); for (let i = 2; i < b.length; i += 2) ctx.lineTo(sx(b[i]), sy(b[i + 1]));
      ctx.strokeStyle = dk ? 'rgba(255,90,104,.7)' : 'rgba(200,16,46,.6)'; ctx.lineWidth = 2.5; ctx.setLineDash([10, 6]); ctx.stroke(); ctx.setLineDash([]);
      // Mains
      const mv = D.mains.filter(vis);
      const mScale = Math.max(0.55, Math.min(1.6, s * 1.4 + 0.45));
      for (let ci = MAIN_CLASSES.length - 1; ci >= 0; ci--) {
        const k = MAIN_CLASSES[ci]; const list = mv.filter(m => m.ci === ci); if (!list.length) continue;
        strokeSet(list, dk ? k.dk : k.c, k.w * mScale);
      }
      if (sel && sel.kind === 'main') strokeSet([sel.f], dk ? '#fff' : '#000', MAIN_CLASSES[sel.f.ci].w * mScale + 3);
      // Road labels
      if (s > 0.35) labelRoads(rv, dk);
      // Main size labels
      if (s > 0.9) labelMains(mv, dk);
      // Hydrants
      const hr = Math.max(2.2, Math.min(9, s * 9 + 1.2));
      for (const h of D.hyd) {
        const x = sx(h.x), y = sy(h.y); if (x < -20 || y < -20 || x > W + 20 || y > Hh + 20) continue;
        diamond(x, y, hr, hydClass(h.flow).c, dk);
      }
      const conId = opts.connected && opts.connected();
      if (conId) {
        const ch = D.hyd.find(h => h.id === conId);
        if (ch) { const x = sx(ch.x), y = sy(ch.y); ctx.beginPath(); ctx.arc(x, y, hr + 6, 0, Math.PI * 2); ctx.strokeStyle = '#c8102e'; ctx.lineWidth = 4; ctx.stroke();
          textHalo('CONNECTED', x, y + hr + 16, 0, '700 13px "Barlow Condensed", sans-serif', '#c8102e', dk ? '#11161b' : '#fff'); }
      }
      if (sel && sel.kind === 'hyd') { const x = sx(sel.f.x), y = sy(sel.f.y); ctx.beginPath(); ctx.arc(x, y, hr + 9, 0, Math.PI * 2); ctx.strokeStyle = dk ? '#fff' : '#000'; ctx.lineWidth = 3; ctx.stroke(); }
      if (s > 0.9) labelHyd(dk, hr);
      // Me
      if (me) {
        const x = sx(me.x), y = sy(me.y);
        if (me.acc) { ctx.beginPath(); ctx.arc(x, y, Math.max(10, me.acc * s), 0, Math.PI * 2); ctx.fillStyle = 'rgba(31,95,191,.15)'; ctx.fill(); }
        ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fillStyle = '#1f6fff'; ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      }
    }
    function diamond(x, y, r, c, dk) {
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = r > 4 ? 1.6 : 1; ctx.strokeStyle = dk ? '#000' : '#fff'; ctx.stroke();
    }
    function textHalo(t, x, y, ang, font, col, halo) {
      ctx.save(); ctx.translate(x, y); if (ang) ctx.rotate(ang);
      ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5; ctx.strokeStyle = halo; ctx.strokeText(t, 0, 0); ctx.fillStyle = col; ctx.fillText(t, 0, 0); ctx.restore();
    }
    function longestSeg(p) {
      let best = -1, bi = 0;
      for (let i = 0; i < p.length - 2; i += 2) { const d = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); if (d > best) { best = d; bi = i; } }
      return [bi, best];
    }
    function labelRoads(rv, dk) {
      const used = []; const seen = new Set();
      const sorted = rv.filter(r => r.name && !r.priv).sort((a, b) => (b.major - a.major));
      ctx.font = '600 13px Barlow, sans-serif';
      for (const r of sorted) {
        const [i, len] = longestSeg(r.p); const tw = ctx.measureText(r.name).width;
        if (len * view.s < tw + 16) continue;
        const x0 = sx(r.p[i]), y0 = sy(r.p[i + 1]), x1 = sx(r.p[i + 2]), y1 = sy(r.p[i + 3]);
        const mx = (x0 + x1) / 2, my = (y0 + y1) / 2; if (mx < 0 || my < 0 || mx > W || my > Hh) continue;
        const key = r.name + '|' + Math.round(mx / 260) + '|' + Math.round(my / 260); if (seen.has(key)) continue;
        if (used.some(u => Math.abs(u[0] - mx) < tw / 2 + 30 && Math.abs(u[1] - my) < 18)) continue;
        let a = Math.atan2(y1 - y0, x1 - x0); if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
        seen.add(key); used.push([mx, my]);
        textHalo(r.name, mx, my, a, '600 13px Barlow, sans-serif', dk ? '#c9d1d9' : '#3d4650', dk ? '#11161b' : '#ffffff');
      }
    }
    function labelMains(mv, dk) {
      const used = [];
      for (const m of mv) {
        if (m.size < 4) continue;
        const [i, len] = longestSeg(m.p); if (len * view.s < 70) continue;
        const mx = sx((m.p[i] + m.p[i + 2]) / 2), my = sy((m.p[i + 1] + m.p[i + 3]) / 2);
        if (mx < 0 || my < 0 || mx > W || my > Hh) continue;
        if (used.some(u => Math.hypot(u[0] - mx, u[1] - my) < 90)) continue; used.push([mx, my]);
        const k = MAIN_CLASSES[m.ci]; const t = m.size + '"';
        ctx.font = '700 13px "Barlow Condensed", sans-serif'; const tw = ctx.measureText(t).width + 10;
        ctx.fillStyle = dk ? k.dk : k.c; roundRect(mx - tw / 2, my - 10, tw, 20, 6); ctx.fill();
        ctx.fillStyle = m.ci === 0 && dk ? '#000' : '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, mx, my + 1);
      }
    }
    function labelHyd(dk, hr) {
      ctx.font = '700 14px "Barlow Condensed", sans-serif';
      for (const h of D.hyd) {
        if (!(h.flow > 0)) continue; const x = sx(h.x), y = sy(h.y); if (x < 0 || y < 0 || x > W || y > Hh) continue;
        textHalo(h.flow.toLocaleString(), x, y - hr - 10, 0, '700 14px "Barlow Condensed", sans-serif', dk ? '#fff' : '#111', dk ? '#11161b' : '#fff');
      }
      if (view.s < 1.6) return;
      for (const h of D.hyd) {
        if (h.flow > 0) continue; const e = estFlow(h.dia); if (!e) continue;
        const x = sx(h.x), y = sy(h.y); if (x < 0 || y < 0 || x > W || y > Hh) continue;
        textHalo('est. ' + e, x, y - hr - 10, 0, 'italic 600 13px "Barlow Condensed", sans-serif', dk ? '#9aa5b1' : '#5a6470', dk ? '#11161b' : '#fff');
      }
    }
    function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

    // Hit testing
    function pick(px, py) {
      if (!D) return null;
      const hr = Math.max(2.2, Math.min(9, view.s * 9 + 1.2)), tol = Math.max(24, hr + 14);
      let best = null, bd = tol;
      for (const h of D.hyd) { const d = Math.hypot(sx(h.x) - px, sy(h.y) - py); if (d < bd || (d === bd && h.flow > 0)) { bd = d; best = h; } }
      if (best) return { kind: 'hyd', f: best };
      let bm = null, bmd = 16; const x = wx(px), y = wy(py), t = 16 / view.s;
      for (const m of D.mains) {
        if (m.b[2] < x - t || m.b[0] > x + t || m.b[3] < y - t || m.b[1] > y + t) continue;
        const p = m.p;
        for (let i = 0; i < p.length - 2; i += 2) {
          const ax = sx(p[i]), ay = sy(p[i + 1]), bx = sx(p[i + 2]), by = sy(p[i + 3]);
          const dx = bx - ax, dy = by - ay; let u = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1); u = Math.max(0, Math.min(1, u));
          const d = Math.hypot(ax + u * dx - px, ay + u * dy - py); if (d < bmd) { bmd = d; bm = m; }
        }
      }
      return bm ? { kind: 'main', f: bm } : null;
    }
    function showSheet() {
      if (!sel) { sheet.hidden = true; return; }
      if (sel.kind === 'hyd') {
        const h = sel.f, k = hydClass(h.flow), est = h.flow > 0 ? null : estFlow(h.dia);
        sheet.innerHTML = '<button class="hm-x" data-hm="close" aria-label="Close">&times;</button>' +
          '<div class="hm-big"><i style="background:' + k.c + '"></i><div><b>' + (h.flow > 0 ? h.flow.toLocaleString() + ' <span>gpm @ 20 psi</span>' : est ? 'Est. ' + est + ' <span>gpm</span>' : 'No flow rating') + '</b><small>Hydrant ' + (h.id || '\u2014') + (h.purv ? ' &middot; ' + h.purv : '') + '</small></div></div>' +
          '<div class="hm-grid">' +
            '<div><span>Static</span><b>' + n0(h.st) + (h.st > 0 ? ' psi' : '') + '</b></div>' +
            '<div><span>Flow test date</span><b>' + fmtDate(h.date) + '</b></div>' +
          '</div>' +
          '<div class="hm-minor">' +
            '<span>Residual <b>' + n0(h.res) + (h.res > 0 ? ' psi' : '') + '</b></span>' +
            '<span>Pitot <b>' + n0(h.pit) + (h.pit > 0 ? ' psi' : '') + '</b></span>' +
            '<span>Main' + (h.diaMap ? ' (map)' : '') + ' <b>' + (h.dia > 0 ? h.dia + '"' : '\u2014') + '</b></span>' +
          '</div>' +
          (h.flow > 0 ? '' : '<p class="hm-est"><b>Estimate only.</b> ' + (est
            ? 'No flow test on record. Based on the ' + h.dia + '" water main this hydrant is on' + (h.diaMap ? ' (nearest main on the map)' : '') + '.'
            : 'No flow test on record and no mapped main nearby to estimate from.') + '</p>') +
          (opts.onConnect && h.id ? (opts.connected && opts.connected() === h.id
            ? '<div class="hm-act"><span class="hm-on">&#10003; Connected &middot; static intake ' + (h.st > 0 ? h.st : 70) + ' psi' + (h.st > 0 ? '' : ' (default)') + '</span><button class="hm-btn ghost" data-hm="disconnect">Disconnect</button><button class="hm-btn ghost po" data-hm="pumpops">Pump Ops</button></div>'
            : '<div class="hm-act"><button class="hm-btn" data-hm="connect">Connect to this hydrant</button></div>') : '');
      } else {
        const m = sel.f, k = MAIN_CLASSES[m.ci];
        sheet.innerHTML = '<button class="hm-x" data-hm="close" aria-label="Close">&times;</button>' +
          '<div class="hm-big"><i class="l" style="background:' + k.c + '"></i><div><b>' + (m.size > 0 ? m.size + '" <span>water main</span>' : 'Water main <span>size unknown</span>') + '</b></div></div>';
      }
      sheet.hidden = false;
    }
    function flash(t) { msgEl.textContent = t; msgEl.hidden = false; clearTimeout(flash.t); flash.t = setTimeout(() => { msgEl.hidden = true; }, 3500); }

    // Location
    function locate() {
      if (!navigator.geolocation) { flash('Location not available on this device'); return; }
      follow = true;
      if (watch == null) {
        watch = navigator.geolocation.watchPosition(p => {
          me = { x: p.coords.longitude * KX, y: -p.coords.latitude * KY, acc: p.coords.accuracy };
          if (follow) { view.cx = me.x; view.cy = me.y; view.s = Math.max(view.s, 1.2); follow = false; }
          draw();
        }, e => { watch = null; flash(e.code === 1 ? 'Location permission is off for this app' : 'Location not available right now'); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
      } else if (me) { view.cx = me.x; view.cy = me.y; view.s = Math.max(view.s, 1.2); draw(); }
    }

    // Gestures
    const ptrs = new Map(); let g = null, lastTap = 0, moved = false;
    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (ptrs.size === 1) { moved = false; g = { x: e.offsetX, y: e.offsetY, cx: view.cx, cy: view.cy }; }
      else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; g = { pinch: true, d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s, wx: wx((a.x + b.x) / 2), wy: wy((a.y + b.y) / 2) }; moved = true; }
    });
    cv.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId) || !g) return; ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (g.pinch && ptrs.size >= 2) {
        const [a, b] = [...ptrs.values()]; const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        view.s = g.s * Math.hypot(a.x - b.x, a.y - b.y) / g.d; clamp();
        view.cx = g.wx - (mx - W / 2) / view.s; view.cy = g.wy - (my - Hh / 2) / view.s; draw();
      } else if (!g.pinch) {
        const dx = e.offsetX - g.x, dy = e.offsetY - g.y; if (Math.abs(dx) + Math.abs(dy) > 8) moved = true;
        if (moved) { view.cx = g.cx - dx / view.s; view.cy = g.cy - dy / view.s; clamp(); draw(); }
      }
    });
    const up = e => {
      if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
      if (ptrs.size === 1 && g && g.pinch) { const p = [...ptrs.values()][0]; g = { x: p.x, y: p.y, cx: view.cx, cy: view.cy }; return; }
      if (ptrs.size) return;
      if (!moved && e.type === 'pointerup') {
        const now = Date.now();
        if (now - lastTap < 280) { zoomAt(e.offsetX, e.offsetY, 2); lastTap = 0; }
        else { lastTap = now; sel = pick(e.offsetX, e.offsetY); showSheet(); draw(); }
      }
      g = null;
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.25 : 0.8); }, { passive: false });
    function zoomAt(px, py, k) { const X = wx(px), Y = wy(py); view.s *= k; clamp(); view.cx = X - (px - W / 2) / view.s; view.cy = Y - (py - Hh / 2) / view.s; draw(); }

    root.addEventListener('click', e => {
      const b = e.target.closest('[data-hm]'); if (!b) return;
      const a = b.dataset.hm;
      if (a === 'in') zoomAt(W / 2, Hh / 2, 1.8);
      else if (a === 'out') zoomAt(W / 2, Hh / 2, 1 / 1.8);
      else if (a === 'fit') fit();
      else if (a === 'loc') locate();
      else if (a === 'key') { legend.hidden = !legend.hidden; b.setAttribute('aria-pressed', !legend.hidden); }
      else if (a === 'close') { sel = null; showSheet(); draw(); }
      else if (a === 'connect' && sel && sel.kind === 'hyd') { opts.onConnect(sel.f); flash('Static intake set to ' + (sel.f.st > 0 ? sel.f.st + ' psi' : '70 psi (no static on record)')); showSheet(); draw(); }
      else if (a === 'disconnect') { opts.onConnect(null); showSheet(); draw(); }
      else if (a === 'pumpops' && opts.goPumpOps) opts.goPumpOps();
    });

    const ro = new ResizeObserver(resize); ro.observe(wrap);
    const mo = new MutationObserver(draw); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    resize();
    load().then(() => {
      root.querySelector('.hm-load').remove();
      root.querySelector('[data-src]').textContent = 'County GIS data pulled ' + fmtDate(D.pulled) + ' \u00b7 ' + D.hyd.length.toLocaleString() + ' hydrants';
      if (!view.s) fit(); else { clamp(); draw(); }
    }).catch(() => { const l = root.querySelector('.hm-load'); if (l) l.textContent = 'Map data could not be loaded'; });

    return { destroy() { alive = false; ro.disconnect(); mo.disconnect(); if (watch != null) navigator.geolocation.clearWatch(watch); }, view };
  }

  const css = `
.hmroot { height: calc(100dvh - 96px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)); min-height: 360px; margin: -4px 0 0; }
.hm { position: relative; width: 100%; height: 100%; border-radius: 12px; overflow: hidden; border: 2px solid var(--rule); background: var(--panel-2); touch-action: none; user-select: none; -webkit-user-select: none; }
.hm-c { display: block; touch-action: none; }
.hm-load { position: absolute; inset: 0; display: grid; place-items: center; font-family: var(--f-display); font-weight: 700; font-size: 22px; color: var(--muted); }
.hm-btns { position: absolute; right: 10px; top: 10px; display: grid; gap: 8px; }
.hm-b { width: 56px; height: 56px; border-radius: 12px; border: 2px solid var(--rule); background: var(--panel); color: var(--fg); font-family: var(--f-display); font-weight: 700; font-size: 30px; line-height: 1; display: grid; place-items: center; box-shadow: 0 2px 6px rgba(0,0,0,.18); cursor: pointer; padding: 0; }
.hm-b svg { width: 28px; height: 28px; }
.hm-fit, .hm-key { font-size: 18px; letter-spacing: .04em; }
.hm-key[aria-pressed="true"] { background: var(--fg); color: var(--panel); }
.hm-legend { position: absolute; left: 10px; top: 10px; max-width: 220px; background: var(--panel); border: 2px solid var(--rule); border-radius: 12px; padding: 8px 12px 10px; box-shadow: 0 2px 8px rgba(0,0,0,.2); font-size: 14px; }
.hm-lt { font-family: var(--f-display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: 13px; color: var(--muted); margin: 6px 0 2px; }
.hm-li { display: flex; align-items: center; gap: 8px; line-height: 1.55; }
.hm-li .d { width: 11px; height: 11px; transform: rotate(45deg); flex: none; border-radius: 1px; }
.hm-li .l { width: 22px; flex: none; border-radius: 3px; }
.hm-li .l.dash { height: 0; border-top: 3px dashed var(--accent); background: none; }
.hm-src { margin-top: 8px; font-size: 12px; color: var(--muted); line-height: 1.3; }
.hm-msg { position: absolute; left: 50%; top: 14px; transform: translateX(-50%); background: var(--fg); color: var(--panel); padding: 10px 14px; border-radius: 10px; font-weight: 600; font-size: 15px; max-width: 70%; text-align: center; }
.hm-sheet { position: absolute; left: 8px; right: 8px; bottom: 8px; background: var(--panel); border: 2px solid var(--rule); border-radius: 14px; padding: 12px 14px 14px; box-shadow: 0 -2px 14px rgba(0,0,0,.25); }
.hm-x { position: absolute; right: 6px; top: 6px; width: 52px; height: 52px; border: 0; background: none; color: var(--muted); font-size: 24px; cursor: pointer; }
.hm-big { display: flex; align-items: center; gap: 12px; padding-right: 52px; }
.hm-big i { width: 22px; height: 22px; transform: rotate(45deg); border-radius: 3px; flex: none; margin: 0 4px; }
.hm-big i.l { transform: none; height: 8px; width: 30px; }
.hm-big b { display: block; font-family: var(--f-display); font-weight: 700; font-size: 34px; line-height: 1.05; }
.hm-big b span { font-family: var(--f-body); font-size: 16px; font-weight: 500; color: var(--muted); }
.hm-big small { display: block; font-size: 14px; color: var(--muted); margin-top: 2px; }
.hm-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin-top: 10px; }
.hm-grid > div { background: var(--panel-2); border-radius: 8px; padding: 6px 8px; min-width: 0; }
.hm-est { margin: 10px 0 0; padding: 8px 10px; border-radius: 8px; background: var(--warn-bg, #fff1d6); color: var(--fg); font-size: 14px; line-height: 1.35; }
.hm-est b { color: var(--warn, #a86400); }
.hm-act { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
.hm-btn { flex: 1 1 auto; min-height: 56px; padding: 0 16px; border-radius: 12px; border: 2px solid #c8102e; background: #c8102e; color: #fff; font-family: var(--f-display); font-weight: 700; font-size: 22px; letter-spacing: .02em; cursor: pointer; }
.hm-btn.ghost { flex: 0 0 auto; background: var(--panel); color: var(--fg); border-color: var(--rule); font-size: 18px; min-height: 52px; }
.hm-btn.ghost.po { background: var(--bad-bg); border-color: color-mix(in srgb, var(--accent) 45%, transparent); color: var(--accent); }
.hm-on { flex: 1 1 100%; font-weight: 700; color: #c8102e; font-size: 16px; }
.hm-grid > div.w { grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: baseline; }
.hm-grid span { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); font-weight: 600; }
.hm-grid b { font-family: var(--f-display); font-weight: 700; font-size: 26px; }
.hm-minor { display: flex; flex-wrap: wrap; gap: 2px 16px; margin-top: 8px; padding: 0 2px; font-size: 13px; color: var(--muted); }
.hm-minor b { font-weight: 600; color: var(--muted); }
`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  window.EX17Map = { mount, load, estFlow };
})();
