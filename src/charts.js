/* Minimal SVG charts: line (with optional band and markers), stacked area, stacked/grouped bars. Hover crosshair + tooltip. */
(function (root) {
  const NS = 'http://www.w3.org/2000/svg';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function niceMax(v) { if (v <= 0) return 1; const e = Math.pow(10, Math.floor(Math.log10(v))); const m = v / e; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * e; }

  /* opts: {x:[...], series:[{name,color,values:[...], dash, area}], stacked, type:'line'|'bar', yFmt, xFmt, markers:[{x,label,color}], band:{lo:[],hi:[],color}, height} */
  function chart(el, opts) {
    const W = el.clientWidth || 600, H = opts.height || 260, m = { l: 64, r: 16, t: 14, b: 28 };
    const xs = opts.x, n = xs.length, yFmt = opts.yFmt || (v => v), xFmt = opts.xFmt || (v => v);
    const S = opts.series.filter(s => !s.hidden);
    const stackTop = i => S.reduce((a, s) => a + Math.max(0, s.values[i] || 0), 0);
    let hi = -Infinity, lo = Infinity;
    for (let i = 0; i < n; i++) {
      if (opts.stacked) { hi = Math.max(hi, stackTop(i)); lo = Math.min(lo, 0); }
      else for (const s of S) { const v = s.values[i]; if (v != null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }
      if (opts.band) { hi = Math.max(hi, opts.band.hi[i]); lo = Math.min(lo, opts.band.lo[i]); }
    }
    if (!isFinite(hi)) { hi = 1; lo = 0; }
    lo = Math.min(lo, 0);
    const stepV = niceMax((hi - lo) / 4 || 1);
    hi = Math.ceil(hi / stepV) * stepV; lo = Math.floor(lo / stepV) * stepV; if (hi === lo) hi = lo + stepV;
    const ticks = Math.round((hi - lo) / stepV);
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const bar = opts.type === 'bar';
    const bw = iw / n;
    const X = i => m.l + (bar ? bw * (i + 0.5) : (n === 1 ? iw / 2 : iw * i / (n - 1)));
    const Y = v => m.t + ih * (1 - (v - lo) / (hi - lo));
    let g = '';
    for (let k = 0; k <= ticks; k++) {
      const v = lo + stepV * k, y = Y(v);
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" class="grid"/><text x="${m.l - 8}" y="${y + 4}" class="ax" text-anchor="end">${esc(yFmt(v))}</text>`;
    }
    const step = Math.max(1, Math.ceil(n / Math.floor(iw / 48)));
    for (let i = 0; i < n; i += step) g += `<text x="${X(i)}" y="${H - 8}" class="ax" text-anchor="middle">${esc(xFmt(xs[i]))}</text>`;
    if (opts.band) {
      const top = xs.map((_, i) => `${X(i)},${Y(opts.band.hi[i])}`).join(' ');
      const bot = xs.map((_, i) => `${X(i)},${Y(opts.band.lo[i])}`).reverse().join(' ');
      g += `<polygon points="${top} ${bot}" fill="${opts.band.color}" opacity="0.16"/>`;
    }
    for (const mk of opts.markers || []) {
      const i = xs.indexOf(mk.x); if (i < 0) continue;
      g += `<line x1="${X(i)}" x2="${X(i)}" y1="${m.t}" y2="${m.t + ih}" class="mark" stroke="${mk.color || '#5b6470'}"/><text x="${X(i) + 4}" y="${m.t + 10}" class="mk">${esc(mk.label)}</text>`;
    }
    if (bar) {
      const acc = new Array(n).fill(0), group = S.length, gw = bw * 0.72;
      S.forEach((s, j) => s.values.forEach((v, i) => {
        if (!v) return;
        if (opts.stacked) { const y0 = Y(acc[i]), y1 = Y(acc[i] + v); acc[i] += v; g += `<rect x="${X(i) - gw / 2}" y="${y1}" width="${gw}" height="${Math.max(0, y0 - y1)}" fill="${s.color}"/>`; }
        else { const w = gw / group, x = X(i) - gw / 2 + j * w; g += `<rect x="${x}" y="${Math.min(Y(v), Y(0))}" width="${w - 1}" height="${Math.abs(Y(0) - Y(v))}" fill="${s.color}"/>`; }
      }));
    } else if (opts.stacked) {
      const acc = new Array(n).fill(0);
      for (const s of S) {
        const base = acc.slice();
        s.values.forEach((v, i) => acc[i] += Math.max(0, v || 0));
        const top = xs.map((_, i) => `${X(i)},${Y(acc[i])}`).join(' ');
        const bot = xs.map((_, i) => `${X(i)},${Y(base[i])}`).reverse().join(' ');
        g += `<polygon points="${top} ${bot}" fill="${s.color}" opacity="0.85"/>`;
      }
    } else {
      for (const s of S) {
        const pts = s.values.map((v, i) => v == null ? null : `${X(i)},${Y(v)}`).filter(Boolean).join(' ');
        g += `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="${s.width || 1.75}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}/>`;
      }
    }
    if (lo < 0) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}" class="zero"/>`;
    g += `<line class="cross" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" visibility="hidden"/>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc(opts.label || 'chart')}">${g}<rect class="hit" x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent"/></svg><div class="tip" hidden></div>` +
      (opts.legend === false ? '' : `<div class="legend">${S.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`);
    const svg = el.querySelector('svg'), tip = el.querySelector('.tip'), cross = el.querySelector('.cross');
    el.querySelector('.hit').addEventListener('mousemove', e => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width;
      const i = Math.max(0, Math.min(n - 1, bar ? Math.floor((px - m.l) / bw) : Math.round((px - m.l) / iw * (n - 1))));
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.innerHTML = `<b>${esc(opts.tipX ? opts.tipX(xs[i], i) : xFmt(xs[i]))}</b>` + S.map(s => `<div><i style="background:${s.color}"></i>${esc(s.name)}<span>${esc(yFmt(s.values[i] || 0, true))}</span></div>`).join('') +
        (opts.band ? `<div class="muted">P10 ${esc(yFmt(opts.band.lo[i], true))} / P90 ${esc(yFmt(opts.band.hi[i], true))}</div>` : '');
      const left = X(i) * r.width / W; tip.style.left = (left > r.width * 0.6 ? left - tip.offsetWidth - 12 : left + 12) + 'px'; tip.style.top = '8px';
    });
    el.querySelector('.hit').addEventListener('mouseleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
  }
  root.Charts = { chart };
})(this);
