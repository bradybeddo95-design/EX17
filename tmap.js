/* EX17 tender map. Same look as the hydrant map: plain canvas, works offline. */
(function () {
  const LAT0 = 45.75, KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KY = 110540;
  const P = (lon, lat) => [lon * KX, -lat * KY];
  let D = null, loading = null;
  // Data files may sit in data/ or at the top level (GitHub uploads can flatten folders)
  const getJSON = name => fetch('data/' + name).then(r => r.ok ? r.json() : fetch(name).then(r2 => { if (!r2.ok) throw new Error(name); return r2.json(); })).catch(() => fetch(name).then(r2 => r2.json()));

  function decodeLines(segs) {
    const out = new Float64Array(segs.length); let x = 0, y = 0;
    for (let i = 0; i < segs.length; i += 2) { x += segs[i]; y += segs[i + 1]; out[i] = x / 1e5 * KX; out[i + 1] = -y / 1e5 * KY; }
    return out;
  }
  const arr = pts => { const a = new Float64Array(pts.length * 2); pts.forEach((c, i) => { const p = P(c[0], c[1]); a[i * 2] = p[0]; a[i * 2 + 1] = p[1]; }); return a; };
  function bbox(a) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]); } return [x0, y0, x1, y1]; }

  async function load() {
    if (D) return D; if (loading) return loading;
    loading = (async () => {
      const [r, s, rr] = await Promise.all([getJSON('region.json'), getJSON('fd6-roads.json').catch(() => null), getJSON('region-roads.json').catch(() => null)]);
      const major = [];
      if (rr) rr.roads.forEach(rd => { const cls = rr.classes[rd[1]] || ''; const k = /Ramp/.test(cls) ? 'R' : /Interstate/.test(cls) ? 'I' : /State Route|Primary/.test(cls) ? 'P' : 'A'; rd[3].forEach(seg => { const p = decodeLines(seg); if (p.length >= 4) major.push({ p, b: bbox(p), k, name: rr.names[rd[0]] || '', hwy: rd[2] }); }); });
      const streets = [];
      if (s) s.roads.forEach(rd => { const cls = s.classes[rd[1]] || ''; if (/Private|Driveway|Alley/.test(cls)) return; rd[3].forEach(seg => { const p = decodeLines(seg); if (p.length >= 4) streets.push({ p, b: bbox(p), major: /Arterial|State Route/.test(cls), name: s.names[rd[0]] || '' }); }); });
      D = {
        hwy: r.hwy.map(h => { const p = arr(h.p); return { n: h.n, p, b: bbox(p) }; }),
        river: r.river.map(h => { const p = arr(h.p); return { n: h.n, p, b: bbox(p) }; }),
        county: r.county.map(arr),
        towns: r.towns.map(t => ({ n: t.n, p: P(t.p[0], t.p[1]) })),
        streets, major
      };
      return D;
    })();
    return loading;
  }

  function mount(root, opts) {
    const T = opts.tenders.map(t => { const p = P(t.lon, t.lat); return Object.assign({}, t, { x: p[0], y: p[1] }); });
    root.innerHTML =
      '<div class="hm">' +
        '<canvas class="hm-c" aria-label="Map of tender locations"></canvas>' +
        '<div class="hm-btns">' +
          '<button class="hm-b" data-tm="in" aria-label="Zoom in">+</button>' +
          '<button class="hm-b" data-tm="out" aria-label="Zoom out">&minus;</button>' +
          '<button class="hm-b hm-fit" data-tm="fit" aria-label="Show all tenders">All</button>' +
        '</div>' +
        '<div class="hm-sheet" hidden></div>' +
      '</div>';
    const wrap = root.querySelector('.hm'), cv = root.querySelector('canvas'), ctx = cv.getContext('2d'), sheet = root.querySelector('.hm-sheet');
    let W = 0, Hh = 0, dpr = 1, raf = 0, alive = true, sel = null;
    const view = opts.view || { cx: 0, cy: 0, s: 0 };
    const tb = bbox(new Float64Array(T.flatMap(t => [t.x, t.y])));
    const dark = () => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase() === '#0d1013';
    const sx = x => (x - view.cx) * view.s + W / 2, sy = y => (y - view.cy) * view.s + Hh / 2;
    const wx = px => (px - W / 2) / view.s + view.cx, wy = py => (py - Hh / 2) / view.s + view.cy;
    const draw = () => { if (!raf) raf = requestAnimationFrame(render); };
    function resize() { const r = wrap.getBoundingClientRect(); dpr = Math.min(window.devicePixelRatio || 1, 3); W = r.width; Hh = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr); cv.style.width = W + 'px'; cv.style.height = Hh + 'px'; if (!view.s) fit(); else draw(); }
    function fit() { const pad = 2500; view.s = Math.min(W / (tb[2] - tb[0] + pad * 2), Hh / (tb[3] - tb[1] + pad * 2)); view.cx = (tb[0] + tb[2]) / 2; view.cy = (tb[1] + tb[3]) / 2; draw(); }
    function clamp() { const minS = Math.min(W / (tb[2] - tb[0] + 30000), Hh / (tb[3] - tb[1] + 30000)); view.s = Math.max(minS, Math.min(2, view.s)); }
    function zoomAt(px, py, k) { const X = wx(px), Y = wy(py); view.s *= k; clamp(); view.cx = X - (px - W / 2) / view.s; view.cy = Y - (py - Hh / 2) / view.s; draw(); }
    function path(p) { ctx.moveTo(sx(p[0]), sy(p[1])); for (let i = 2; i < p.length; i += 2) ctx.lineTo(sx(p[i]), sy(p[i + 1])); }
    function stroke(list, c, w, dash) { ctx.beginPath(); list.forEach(f => path(f.p || f)); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]); }
    function halo(t, x, y, font, col, hal, ang) { ctx.save(); ctx.translate(x, y); if (ang) ctx.rotate(ang); ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4; ctx.strokeStyle = hal; ctx.strokeText(t, 0, 0); ctx.fillStyle = col; ctx.fillText(t, 0, 0); ctx.restore(); }
    function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

    function render() {
      raf = 0; if (!alive) return;
      const dk = dark(), bg = dk ? '#11161b' : '#f4f2ee', s = view.s;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, Hh);
      if (!D) return;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const vx0 = wx(-40), vx1 = wx(W + 40), vy0 = wy(-40), vy1 = wy(Hh + 40);
      const vis = f => f.b[2] >= vx0 && f.b[0] <= vx1 && f.b[3] >= vy0 && f.b[1] <= vy1;
      // County line
      stroke(D.county, dk ? 'rgba(154,165,177,.45)' : 'rgba(90,100,112,.35)', 2, [8, 6]);
      // Rivers
      const rw = Math.max(6, Math.min(60, s * 900));
      stroke(D.river.filter(vis), dk ? '#1d3a57' : '#b9d6ee', rw);
      // Streets (Fire District 6 detail)
      if (s > 0.05) {
        const sv = D.streets.filter(vis), w = Math.max(0.8, Math.min(10, s * 8));
        stroke(sv.filter(r => !r.major), dk ? '#2a323b' : '#d5d0c8', w + 1.5);
        stroke(sv.filter(r => r.major), dk ? '#4a3f2a' : '#e2c98f', w * 1.4 + 2);
        if (s > 0.15) { stroke(sv.filter(r => !r.major), dk ? '#1c232b' : '#fff', w); stroke(sv.filter(r => r.major), dk ? '#5c4f33' : '#f7e3b0', w * 1.4); }
      }
      // Major roads (county) and interstates
      const hw = Math.max(3, Math.min(16, s * 14 + 2));
      if (D.major.length) {
        const mv = D.major.filter(vis), aw = Math.max(1.2, Math.min(10, s * 9)), pw = Math.max(2, Math.min(12, s * 11));
        const A = mv.filter(r => r.k === 'A'), Pp = mv.filter(r => r.k === 'P'), I = mv.filter(r => r.k === 'I' || r.k === 'R');
        stroke(A, dk ? '#2f3842' : '#cfc9bf', aw + 1.5); stroke(A, dk ? '#3a4450' : '#fff', aw);
        stroke(Pp, dk ? '#4a3f2a' : '#d9bd7c', pw + 2); stroke(Pp, dk ? '#5c4f33' : '#f7e3b0', pw);
        stroke(I, dk ? '#5b6f8c' : '#8a9bb5', hw + 2); stroke(I, dk ? '#7f93b0' : '#c9d3e3', hw);
        if (s > 0.02) labelMajor(mv.filter(r => r.k !== 'R' && r.name), dk, bg);
      } else {
        stroke(D.hwy.filter(vis), dk ? '#5b6f8c' : '#8a9bb5', hw + 2);
        stroke(D.hwy.filter(vis), dk ? '#7f93b0' : '#c9d3e3', hw);
      }
      // Keep labels clear of the tender markers
      const tpos = T.map(t => [sx(t.x), sy(t.y)]);
      const clear = (x, y, w) => tpos.every(p => Math.abs(p[0] - x) > w / 2 + 34 || Math.abs(p[1] - y) > 44);
      // Highway shields
      const seen = {};
      D.hwy.forEach(h => { if (seen[h.n] >= 2) return; const i = Math.floor(h.p.length / 4) * 2; const x = sx(h.p[i]), y = sy(h.p[i + 1]); if (x < 20 || y < 20 || x > W - 80 || y > Hh - 20 || !clear(x, y, 30)) return; seen[h.n] = (seen[h.n] || 0) + 1;
        const t = h.n.replace('I-', ''); ctx.font = '700 13px "Barlow Condensed", sans-serif'; const tw = ctx.measureText(t).width + 12;
        ctx.fillStyle = '#1f5fbf'; rrect(x - tw / 2, y - 10, tw, 20, 5); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, x, y + 1); });
      // Towns
      ctx.font = '600 15px Barlow, sans-serif';
      D.towns.forEach(t => { const x = sx(t.p[0]), y = sy(t.p[1]); if (clear(x, y, ctx.measureText(t.n).width)) halo(t.n, x, y, '600 15px Barlow, sans-serif', dk ? '#c9d1d9' : '#3d4650', bg); });
      // Tenders
      T.forEach(t => {
        const x = sx(t.x), y = sy(t.y), on = sel === t;
        const lab = 'T' + t.n; ctx.font = '700 17px "Barlow Condensed", sans-serif'; const tw = Math.max(40, ctx.measureText(lab).width + 18);
        ctx.fillStyle = 'rgba(0,0,0,.25)'; rrect(x - tw / 2 + 1, y - 15 + 2, tw, 30, 8); ctx.fill();
        ctx.fillStyle = '#c8102e'; rrect(x - tw / 2, y - 15, tw, 30, 8); ctx.fill();
        ctx.lineWidth = on ? 4 : 2; ctx.strokeStyle = on ? (dk ? '#fff' : '#111') : '#fff'; ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(lab, x, y + 1);
        halo(t.gal + ' gal', x, y + 26, '700 14px "Barlow Condensed", sans-serif', dk ? '#fff' : '#14181c', bg);
      });
    }

    function labelMajor(list, dk, bg) {
      const used = [], seen = new Set(); ctx.font = '600 13px Barlow, sans-serif';
      const tpos = T.map(t => [sx(t.x), sy(t.y)]);
      list.sort((a, b) => (a.k === 'P' ? 0 : 1) - (b.k === 'P' ? 0 : 1));
      for (const r of list) {
        let bi = 0, best = -1; for (let i = 0; i < r.p.length - 2; i += 2) { const d = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]); if (d > best) { best = d; bi = i; } }
        const tw = ctx.measureText(r.name).width; if (best * view.s < tw + 20) continue;
        const x0 = sx(r.p[bi]), y0 = sy(r.p[bi + 1]), x1 = sx(r.p[bi + 2]), y1 = sy(r.p[bi + 3]), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
        if (mx < 10 || my < 10 || mx > W - 80 || my > Hh - 10) continue;
        const key = r.name + Math.round(mx / 300) + ',' + Math.round(my / 300); if (seen.has(key)) continue;
        if (used.some(u => Math.abs(u[0] - mx) < tw / 2 + 40 && Math.abs(u[1] - my) < 20)) continue;
        if (tpos.some(p => Math.abs(p[0] - mx) < tw / 2 + 30 && Math.abs(p[1] - my) < 40)) continue;
        let a = Math.atan2(y1 - y0, x1 - x0); if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
        seen.add(key); used.push([mx, my]); halo(r.name, mx, my, '600 13px Barlow, sans-serif', dk ? '#c9d1d9' : '#3d4650', bg, a);
      }
    }
    function showSheet() {
      if (!sel) { sheet.hidden = true; return; }
      const t = sel;
      sheet.innerHTML = '<button class="hm-x" data-tm="close" aria-label="Close">&times;</button>' +
        '<div class="hm-big"><i class="tm-ic">T</i><div><b>Tender ' + t.n + '</b><small>' + t.station + '</small></div></div>' +
        '<div class="hm-grid"><div><span>Capacity</span><b>' + t.gal + ' gal</b></div><div><span>Pump</span><b>' + t.gpm + ' gpm</b></div></div>' +
        (t.note ? '<div class="hm-minor"><span>' + t.note + '</span></div>' : '') +
        '<div class="hm-minor"><span>' + t.addr + '</span></div>';
      sheet.hidden = false;
    }
    function pick(px, py) { let best = null, bd = 34; T.forEach(t => { const d = Math.hypot(sx(t.x) - px, sy(t.y) - py); if (d < bd) { bd = d; best = t; } }); return best; }

    const ptrs = new Map(); let g = null, moved = false, lastTap = 0;
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (ptrs.size === 1) { moved = false; g = { x: e.offsetX, y: e.offsetY, cx: view.cx, cy: view.cy }; }
      else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; g = { pinch: true, d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s, wx: wx((a.x + b.x) / 2), wy: wy((a.y + b.y) / 2) }; moved = true; } });
    cv.addEventListener('pointermove', e => { if (!ptrs.has(e.pointerId) || !g) return; ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (g.pinch && ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; view.s = g.s * Math.hypot(a.x - b.x, a.y - b.y) / g.d; clamp(); view.cx = g.wx - (mx - W / 2) / view.s; view.cy = g.wy - (my - Hh / 2) / view.s; draw(); }
      else if (!g.pinch) { const dx = e.offsetX - g.x, dy = e.offsetY - g.y; if (Math.abs(dx) + Math.abs(dy) > 8) moved = true; if (moved) { view.cx = g.cx - dx / view.s; view.cy = g.cy - dy / view.s; draw(); } } });
    const up = e => { if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
      if (ptrs.size === 1 && g && g.pinch) { const p = [...ptrs.values()][0]; g = { x: p.x, y: p.y, cx: view.cx, cy: view.cy }; return; }
      if (ptrs.size) return;
      if (!moved && e.type === 'pointerup') { const now = Date.now(); if (now - lastTap < 280) { zoomAt(e.offsetX, e.offsetY, 2); lastTap = 0; } else { lastTap = now; sel = pick(e.offsetX, e.offsetY); showSheet(); draw(); } }
      g = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.25 : 0.8); }, { passive: false });
    root.addEventListener('click', e => { const b = e.target.closest('[data-tm]'); if (!b) return; const a = b.dataset.tm;
      if (a === 'in') zoomAt(W / 2, Hh / 2, 1.8); else if (a === 'out') zoomAt(W / 2, Hh / 2, 1 / 1.8); else if (a === 'fit') fit(); else if (a === 'close') { sel = null; showSheet(); draw(); } });
    const ro = new ResizeObserver(resize); ro.observe(wrap);
    const mo = new MutationObserver(draw); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    resize(); load().then(draw);
    return { destroy() { alive = false; ro.disconnect(); mo.disconnect(); }, view };
  }

  const st = document.createElement('style');
  st.textContent = '.hm-big i.tm-ic { transform: none; margin: 0; } .tm-ic { width: 30px; height: 30px; border-radius: 8px; background: #c8102e; color: #fff; font-style: normal; font-family: var(--f-display); font-weight: 700; font-size: 18px; display: grid; place-items: center; flex: none; }';
  document.head.appendChild(st);
  window.EX17TenderMap = { mount, load };
})();
