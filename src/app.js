/* UI layer. Reads/writes the profile and airline DB, calls Engine for every number, draws with Charts. */
(function () {
  const E = Engine, D = Defaults, $ = s => document.querySelector(s);
  const S = { profile: null, db: null, view: 'simple', cache: new Map(), afterRender: [], wizStep: 0, airSel: 'DL', airAc: '737', mc: null, editScenario: null };
  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VIEWS = [['simple', 'Quick compare'], ['grp', 'Advanced'], ['dashboard', 'Dashboard'], ['compare', 'Airline comparison'], ['scenarios', 'Scenarios'], ['income', 'Retirement income'], ['ledger', 'Year-by-year'], ['analysis', 'What-if & analysis'],
    ['grp', 'Inputs'], ['military', 'Military retirement'], ['airlines', 'Airline database'], ['profile', 'Profile & accounts'], ['data', 'Data & methodology']];

  // ---------- formatting ----------
  const real = () => !!S.profile.assumptions.realDollars;
  const dv = (v, defl) => real() && defl ? v / defl : v;
  function money(v, full) {
    if (v == null || isNaN(v)) return '—';
    const a = Math.abs(v), s = v < 0 ? '-' : '';
    if (!full && a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
    if (!full && a >= 1e4) return `${s}$${Math.round(a / 1e3)}K`;
    return `${s}$${Math.round(a).toLocaleString()}`;
  }
  const pct = v => v == null ? '—' : `${(+v).toFixed(1)}%`;
  const ageFmt = a => a == null ? '—' : (Math.round(a * 10) / 10).toString();
  const dollarsLabel = () => real() ? "today's dollars" : 'nominal dollars';

  // ---------- profile path helpers ----------
  function getP(obj, path) { return path.split('.').reduce((o, k) => o == null ? o : o[k], obj); }
  function setP(obj, path, v) { const ks = path.split('.'); const last = ks.pop(); const o = ks.reduce((o, k) => (o[k] ??= {}), obj); o[last] = v; }

  // ---------- persistence ----------
  let saveT;
  function save() {
    S.cache.clear();
    clearTimeout(saveT);
    saveT = setTimeout(() => { Store.set('profile', S.profile); Store.set('airlines', S.db); }, 250);
  }
  function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }

  // ---------- scenarios ----------
  function allScenarios() { return [...E.defaultScenarios(S.profile), ...(S.profile.scenarios || [])]; }
  function scById(id) { return allScenarios().find(s => s.id === id); }
  function activeId() { const id = S.profile.ui?.active; return scById(id) ? id : 'sep-' + S.profile.airline.primary; }
  function run(sc) {
    const key = JSON.stringify(sc);
    if (!S.cache.has(key)) S.cache.set(key, E.simulate(S.profile, sc, S.db));
    return S.cache.get(key);
  }
  const airlineName = id => (S.db.find(a => a.id === id) || {}).name || id;

  // ---------- form fields ----------
  function field(path, label, o = {}) {
    const v = getP(S.profile, path), data = `data-p="${path}"`;
    let input;
    if (o.options) input = `<select ${data}>${o.options.map(x => { const [val, lab] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
    else if (o.type === 'b') input = `<label class="row"><input type="checkbox" ${data} data-t="b" ${v ? 'checked' : ''}> <span class="muted">${esc(o.cb || 'Yes')}</span></label>`;
    else input = `<input ${data} ${o.type === 'text' || o.type === 'date' ? `type="${o.type}"` : 'type="number" data-t="n"'} value="${esc(v)}" ${o.step ? `step="${o.step}"` : 'step="any"'} ${o.min != null ? `min="${o.min}"` : ''}>`;
    return `<label class="f"><span><em>${esc(label)}${o.suffix ? ` <span class="dim">(${esc(o.suffix)})</span>` : ''}</em></span>${input}${o.help ? `<small>${o.help}</small>` : ''}</label>`;
  }
  function dbField(i, path, label, o = {}) {
    const v = getP(S.db[i], path), data = `data-db="${i}.${path}"`;
    let input;
    if (o.options) input = `<select ${data}>${o.options.map(x => { const [val, lab] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
    else if (o.type === 'b') input = `<label class="row"><input type="checkbox" ${data} data-t="b" ${v ? 'checked' : ''}> <span class="muted">${esc(o.cb || 'Yes')}</span></label>`;
    else if (o.type === 'area') input = `<textarea ${data} rows="3">${esc(v)}</textarea>`;
    else input = `<input ${data} ${o.type === 'text' ? 'type="text"' : 'type="number" step="any" data-t="n"'} value="${esc(v)}">`;
    return `<label class="f"><span>${esc(label)}</span>${input}${o.help ? `<small>${o.help}</small>` : ''}</label>`;
  }
  document.addEventListener('change', e => {
    const el = e.target;
    let val = el.dataset.t === 'n' ? (el.value === '' ? '' : +el.value) : el.dataset.t === 'b' ? el.checked : el.value;
    if (el.tagName === 'SELECT' && el.value !== '' && !isNaN(+el.value) && (el.dataset.p ? typeof getP(S.profile, el.dataset.p) === 'number' || el.dataset.p === 'ui.whatif.val' : false)) val = +el.value;
    const rr = () => { if (!S.rendering) render(); }; // a blur caused by our own re-render must not re-render again
    if (el.dataset.p === 'airline.creditHoursMonthly') { S.profile.airline.creditHours = val * 12; save(); rr(); }
    else if (el.dataset.p === 'assumptions.customReturn' && S.view === 'simple') { S.profile.assumptions.customReturn = val; S.profile.assumptions.returnScenario = 'custom'; save(); rr(); }
    else if (el.dataset.p) { setP(S.profile, el.dataset.p, val); save(); rr(); }
    else if (el.dataset.db) { const [i, ...rest] = el.dataset.db.split('.'); setP(S.db[+i], rest.join('.'), val); save(); rr(); }
    else if (el.dataset.arr) {
      const arr = getP(S.profile, el.dataset.arr);
      const i = arr.indexOf(el.value); if (el.checked && i < 0) arr.push(el.value); if (!el.checked && i >= 0) arr.splice(i, 1);
      save(); rr();
    } else if (el.dataset.sc) { // custom scenario edit
      const sc = S.profile.scenarios.find(s => s.id === el.dataset.sc);
      const v = el.dataset.t === 'n' ? (el.value === '' ? undefined : +el.value) : el.value === '' ? undefined : el.value;
      sc[el.dataset.k] = el.dataset.k === 'airline' && v === 'none' ? null : v; save(); rr();
    }
  });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    e.preventDefault(); ACTIONS[a.dataset.act]?.(a.dataset.arg, a);
  });

  // ---------- layout ----------
  function shell() {
    document.body.innerHTML = `<div class="app"><nav class="side"><div class="brand"><b>Flight Plan to Retirement</b><span>Military → airline planner</span></div>
      ${VIEWS.map(([id, l]) => id === 'grp' ? `<div class="grp">${l}</div>` : `<a href="#${id}" data-act="go" data-arg="${id}" id="nav-${id}">${l}</a>`).join('')}
      <div class="grp">Offline · saved on this device</div></nav>
      <main><div class="top" id="top"></div><div class="view" id="view"></div></main></div><div id="wiz"></div><div id="modal"></div>`;
  }
  function topbar() {
    const a = S.profile.assumptions;
    const adv = S.view !== 'simple';
    $('#top').innerHTML = `<h1>${esc(VIEWS.find(v => v[0] === S.view)?.[1] || '')}</h1>
      ${adv ? '' : '<button class="btn sm" data-act="wizard">Guided setup</button>'}
      <label ${adv ? '' : 'hidden'}>Scenario <select data-p="ui.active">${allScenarios().map(s => `<option value="${s.id}" ${s.id === activeId() ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      <label ${adv ? '' : 'hidden'}>Returns <select data-p="assumptions.returnScenario">${[['conservative', `Conservative ${a.conservative}%`], ['moderate', `Moderate ${a.moderate}%`], ['aggressive', `Aggressive ${a.aggressive}%`], ['custom', `Custom ${a.customReturn}%`]].map(([v, l]) => `<option value="${v}" ${a.returnScenario === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label ${adv ? '' : 'hidden'}>Profit sharing <select data-p="airline.profitScenario">${[['conservative', 'Conservative'], ['historical', 'Historical avg'], ['optimistic', 'Optimistic'], ['custom', `Custom ${S.profile.airline.customProfitPct}%`]].map(([v, l]) => `<option value="${v}" ${S.profile.airline.profitScenario === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <span class="pill"><button data-act="dollars" data-arg="0" class="${real() ? '' : 'on'}">Nominal $</button><button data-act="dollars" data-arg="1" class="${real() ? 'on' : ''}">Today's $</button></span>`;
  }
  function render() { S.rendering = true; try { renderInner(); } finally { S.rendering = false; } }
  function renderInner() {
    if (!$('#view')) shell();
    S.afterRender = [];
    topbar();
    document.querySelectorAll('nav.side a').forEach(a => a.classList.toggle('on', a.dataset.arg === S.view));
    const y = window.scrollY;
    $('#view').innerHTML = (VIEW_FN[S.view] || VIEW_FN.simple)();
    S.afterRender.forEach(f => f());
    window.scrollTo(0, y);
    renderWizard(); renderTspModal();
  }
  const after = f => S.afterRender.push(f);
  function chartBox(opts, h = 260) {
    const id = 'c' + Math.random().toString(36).slice(2);
    after(() => { const el = document.getElementById(id); if (el) Charts.chart(el, { height: h, ...opts }); });
    return `<div class="chart" id="${id}"></div>`;
  }
  const C = { blue: '#5b8def', blue2: '#9ab8ff', green: '#3fae7a', green2: '#7fcfa6', teal: '#4bb3a8', amber: '#c9a24a', gray: '#6b7480', red: '#d2645c', violet: '#8f86d9' };
  const ACCT_COLOR = { tspTrad: '#3d6fd6', tspRoth: '#6f97ee', rothIra: '#3fae7a', tradIra: '#2c7e59', taxable: '#c9a24a', airTrad: '#4bb3a8', airRoth: '#7fd3c8', cashBalance: '#8f86d9', otherTrad: '#6b7480', otherRoth: '#9aa3ad', cash: '#454c55' };
  const yM = v => money(v);

  // ---------- views ----------
  function timeline(s) {
    const p = S.profile, m = s.summary, sc = s.scenario, a0 = p.personal.age, a1 = 90;
    const ev = [];
    const sepAge = p.personal.age + (sc.sepYOS - p.military.yos);
    if (sepAge > a0 && sepAge < a1) ev.push([sepAge, sc.path === 'ad' || sc.path === 'agr' ? 'Military retirement' : 'Separation']);
    const air = s.rows.find(r => r.airPay > 0); if (air) ev.push([sepAge + (sc.entryDelay || 0), `Join ${sc.airline}`]);
    if (m.captainAge) ev.push([m.captainAge, 'Captain upgrade']);
    if (s.pension.eligible && s.pension.startAge) ev.push([s.pension.startAge, 'Pension starts']);
    ev.push([p.personal.ssClaimAge, 'Social Security']);
    ev.push([sc.retireAge, 'Retirement']);
    ev.sort((x, y) => x[0] - y[0]);
    for (let i = ev.length - 1; i > 0; i--) if (Math.abs(ev[i][0] - ev[i - 1][0]) < 1.5) { ev[i - 1][1] += ' · ' + ev[i][1]; ev.splice(i, 1); } // merge near-simultaneous events
    return `<div class="timeline">${ev.map(([age, l], i) => `<div class="ev ${i % 2 ? 'alt' : ''}" style="left:${(age - a0) / (a1 - a0) * 100}%">${i % 2 ? `<b>${esc(l)}</b>${ageFmt(age)}<i></i>` : `<i></i><b>${esc(l)}</b>age ${ageFmt(age)}`}</div>`).join('')}</div>
      <div class="row muted" style="justify-content:space-between;font-size:11px"><span>Age ${a0}</span><span>Age 90</span></div>`;
  }

  function dashboard() {
    const p = S.profile, s = run(scById(activeId())), m = s.summary, rows = s.rows.filter(r => r.age <= 90);
    const pre = s.rows.find(r => r.age === m.retireAge - 1) || s.rows[0], ret = s.rows.find(r => r.age === m.retireAge) || pre;
    const ages = rows.map(r => r.age);
    const kp = [
      ['Current investment portfolio', money(m.currentPortfolio), 'all accounts incl. TSP'],
      ['Projected portfolio at retirement', money(dv(m.portfolioAtRetire, pre.deflator)), `age ${m.retireAge} · ${dollarsLabel()}`],
      ['Projected monthly pension', s.pension.eligible ? money(dv(m.pensionMonthlyStart, (s.rows.find(r => r.age === Math.floor(m.pensionStartAge)) || {}).deflator)) : '$0', s.pension.eligible ? `${s.pension.type} · starts age ${ageFmt(m.pensionStartAge)}` : 'not eligible on this path'],
      ['Projected monthly retirement income', money(dv(m.retireIncome.monthly, ret.deflator)), `${money(dv(m.retireIncome.afterTaxMonthly, ret.deflator))} after est. tax`],
      ['Years until retirement', String(m.yearsToRetire), `retire at ${m.retireAge}`],
      ['Financial independence age', m.fiAge == null ? '—' : String(m.fiAge), `${p.assumptions.withdrawalRate}% of portfolio + pension ≥ spending`]
    ];
    const compIds = ['ad20', ...p.airline.selected.map(id => 'sep-' + id), 'guard'];
    const comp = compIds.map(id => scById(id)).filter(Boolean).map(sc => ({ sc, r: run(sc) }));
    const colors = [C.gray, ...p.airline.selected.map(id => (S.db.find(a => a.id === id) || {}).color || C.blue), C.amber];
    const base = run(scById('ad20'));
    const working = s.rows.filter(r => r.age < m.retireAge);
    return `
      <div class="row muted" style="margin-bottom:10px">Scenario: <b style="color:var(--text)">${esc(scById(activeId()).name)}</b> ${m.needsInput ? '<span class="tag warn">airline data needs input</span>' : ''} <span class="dim">· ${dollarsLabel()} · ${esc(E.RETURN_PRESETS[s.scenario.returnScenario] ? s.scenario.returnScenario : 'custom')} returns ${s.scenario.returnPct}%</span></div>
      <div class="kpis">${kp.map(([l, v, sub]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`).join('')}</div>
      ${timeline(s)}
      <div class="grid2">
        <div class="panel"><h2>Portfolio growth <small>current age → 90 · investable assets</small></h2>${chartBox({ x: ages, series: [{ name: 'Investable portfolio', color: C.green, values: rows.map(r => dv(r.total, r.deflator)) }, { name: 'Portfolio + pension value', color: C.blue, dash: '4 3', values: rows.map(r => dv(r.wealth, r.deflator)) }], yFmt: yM, xFmt: a => a, tipX: a => `Age ${a}`, markers: [{ x: m.retireAge, label: 'Retire' }] })}</div>
        <div class="panel"><h2>Retirement account breakdown</h2>${chartBox({ x: ages, stacked: true, series: E.ACCT.filter(k => rows.some(r => r.balances[k] > 1)).map(k => ({ name: E.ACCT_LABEL[k], color: ACCT_COLOR[k], values: rows.map(r => dv(r.balances[k], r.deflator)) })), yFmt: yM, tipX: a => `Age ${a}` })}</div>
        <div class="panel"><h2>Career comparison <small>portfolio + pension value</small></h2>${chartBox({ x: ages, series: comp.map((c, i) => ({ name: c.sc.name, color: colors[i], values: c.r.rows.filter(r => r.age <= 90).map(r => dv(r.wealth, r.deflator)) })), yFmt: yM, tipX: a => `Age ${a}` })}</div>
        <div class="panel"><h2>Retirement income by source</h2>${chartBox({ type: 'bar', stacked: true, x: rows.filter(r => r.age >= m.retireAge).map(r => r.age), series: [
          { name: 'Military pension', color: C.blue, values: rows.filter(r => r.age >= m.retireAge).map(r => dv(r.pension, r.deflator)) },
          { name: 'VA disability', color: C.teal, values: rows.filter(r => r.age >= m.retireAge).map(r => dv(r.va, r.deflator)) },
          { name: 'Social Security', color: C.violet, values: rows.filter(r => r.age >= m.retireAge).map(r => dv(r.ss, r.deflator)) },
          { name: 'Portfolio withdrawals', color: C.green, values: rows.filter(r => r.age >= m.retireAge).map(r => dv(r.withdrawal, r.deflator)) }], yFmt: yM, tipX: a => `Age ${a}` })}</div>
        <div class="panel"><h2>Contribution breakdown <small>per working year</small></h2>${chartBox({ type: 'bar', stacked: true, x: working.map(r => r.age), series: [
          { name: 'Employee', color: C.blue, values: working.map(r => dv(r.empContrib, r.deflator)) },
          { name: 'Employer / government', color: C.teal, values: working.map(r => dv(r.employerContrib + r.govContrib, r.deflator)) },
          { name: 'Profit sharing (to retirement)', color: C.amber, values: working.map(r => dv(r.psToRetire, r.deflator)) },
          { name: 'Personal savings', color: C.violet, values: working.map(r => dv(r.personalContrib, r.deflator)) },
          { name: 'Investment returns', color: C.green, values: working.map(r => dv(Math.max(0, r.growth), r.deflator)) }], yFmt: yM, tipX: a => `Age ${a}` })}</div>
        <div class="panel"><h2>Military vs. airline <small>${esc(scById(activeId()).name)} minus "Stay active duty to 20"</small></h2>${chartBox({ x: ages, series: [
          { name: 'Difference in portfolio + pension value', color: C.green, values: rows.map((r, i) => dv(r.wealth - base.rows[i].wealth, r.deflator)) },
          { name: 'Difference in cumulative after-tax earnings', color: C.blue, dash: '4 3', values: rows.map((r, i) => dv(r.cumNet - base.rows[i].cumNet, r.deflator)) }], yFmt: yM, tipX: a => `Age ${a}` })}
          <div class="note">Positive = the selected scenario is ahead. Higher lifetime pay does not automatically mean higher retirement wealth: only what is contributed or invested compounds.</div></div>
      </div>
      ${readinessBlock(m)}`;
  }

  function readinessBlock(m) {
    const sc = m.score, parts = [['Income covers desired spending', sc.parts.coverage, 50, `After-tax income is ${(sc.coverage * 100).toFixed(0)}% of your spending goal (inflated).`],
      ['Portfolio sustainability', sc.parts.sustainability, 25, m.depletedAge ? `Portfolio depleted at age ${m.depletedAge}.` : 'Portfolio lasts past age 95 at this withdrawal plan.'],
      ['Guaranteed income share', sc.parts.guaranteed, 15, 'Pension + Social Security as a share of spending.'],
      ['Portfolio size', sc.parts.size, 10, "Investable assets at retirement vs. $3M (today's dollars)."]];
    return `<div class="panel"><h2>Retirement readiness <small>optional indicator · not a guarantee</small></h2>
      <div class="score"><div class="big ${sc.value >= 75 ? 'pos' : sc.value >= 50 ? 'amber' : 'neg'}">${sc.value}</div><div style="flex:1">${parts.map(([l, v, max, d]) => `<div style="margin-bottom:8px"><div class="row" style="justify-content:space-between"><span>${l}</span><span class="muted">${v} / ${max}</span></div><div class="bar"><i style="width:${v / max * 100}%"></i></div><small class="dim">${d}</small></div>`).join('')}</div></div></div>`;
  }

  function military() {
    const p = S.profile, mil = p.military, prim = p.airline.primary;
    const paths = [
      ['Remain on active duty to 20', { path: 'ad', sepYOS: Math.max(20, mil.yos), airline: null }],
      ['Remain on active duty to 25', { path: 'ad', sepYOS: Math.max(25, mil.yos), airline: null }],
      [`Separate at ${mil.sepYOS} YOS → airline`, { path: 'separate', sepYOS: mil.sepYOS, airline: prim }],
      [`Separate at ${mil.sepYOS} → Guard/Reserve to ${mil.guardEndYOS} YOS`, { path: 'guard', sepYOS: mil.sepYOS, airline: prim }],
      ['Transition to AGR, retire at 20', { path: 'agr', sepYOS: Math.max(20, mil.yos), airline: null }],
      ['Custom timeline / estimate', { path: 'custom', sepYOS: mil.sepYOS, airline: prim }]
    ];
    const filing = p.personal.marital === 'married' ? 'mfj' : 'single';
    const rowsHtml = paths.map(([name, sc]) => {
      const s = run(sc), pe = s.pension, startRow = pe.startAge != null ? s.rows.find(r => r.age === Math.floor(pe.startAge)) : null;
      const annual = pe.monthlyAtStart * 12;
      const tax = startRow ? E.federalTax(annual, 0, filing, startRow.year, p.assumptions.inflation, 0) + (p.assumptions.statePensionExempt ? 0 : annual * p.personal.stateTaxRate / 100) : 0;
      const d = startRow ? startRow.deflator : 1;
      const tspSep = s.summary.tspAtSeparation;
      return `<tr><td>${esc(name)}<div class="dim" style="white-space:normal;max-width:360px;font-size:11.5px">${esc(pe.note || '')}</div></td>
        <td><span class="tag ${pe.eligible ? 'ok' : 'bad'}">${pe.eligible ? { active: 'Active-duty pension', agr: 'Active (AGR) pension', reserve: 'Reserve retirement', custom: 'Custom estimate' }[pe.type] : 'No pension'}</span></td>
        <td>${pe.startAge != null && pe.eligible ? `${ageFmt(pe.startAge)} <span class="dim">(${startRow ? startRow.year : ''})</span>` : '—'}</td>
        <td>${money(dv(pe.monthlyAtStart, d))}</td><td>${money(dv(annual, d))}</td><td>${money(dv((annual - tax) / 12, d))}</td>
        <td>${money(real() ? s.summary.lifetimePensionReal : s.summary.lifetimePension)}</td><td>${money(tspSep)}</td></tr>`;
    }).join('');
    const sys = ['BRS', 'HIGH3'].map(k => { const q = clone(p); q.military.retirementSystem = k; return q; });
    const cmp = [['Active duty to 20', { path: 'ad', sepYOS: Math.max(20, mil.yos), airline: null }], ['Active duty to 25', { path: 'ad', sepYOS: Math.max(25, mil.yos), airline: null }], ['Guard/Reserve path', { path: 'guard', sepYOS: mil.sepYOS, airline: prim }], [`Separate at ${mil.sepYOS} → ${prim}`, { path: 'separate', sepYOS: mil.sepYOS, airline: prim }]]
      .map(([n, sc]) => { const [b, h] = sys.map(q => E.simulate(q, sc, S.db)); return `<tr><td>${n}</td><td>${money(b.pension.monthlyAtStart)}</td><td>${money(h.pension.monthlyAtStart)}</td><td>${money(b.summary.tspAtSeparation)}</td><td>${money(h.summary.tspAtSeparation)}</td><td>${money(dv(b.summary.wealthAtRetire, b.rows.find(r => r.age === b.summary.retireAge - 1).deflator))}</td><td>${money(dv(h.summary.wealthAtRetire, h.rows.find(r => r.age === h.summary.retireAge - 1).deflator))}</td></tr>`; }).join('');
    return `
      <div class="note b">Active-duty retired pay is payable immediately only after 20+ years of active service. Separating earlier forfeits the active-duty pension; your TSP balance is yours and keeps growing. Guard/Reserve retirement requires 20 qualifying ("good") years and normally starts at age 60 (earlier with qualifying active-duty credit after 2008). Pension amounts below are gross at the start date; COLA = ${p.assumptions.colaPct}%/yr (full CPI for BRS and High-3).</div>
      <h2>Retirement by career path <small>${dollarsLabel()}</small></h2>
      <div class="tbl-scroll"><table><thead><tr><th>Path</th><th>Benefit</th><th>Starts (age)</th><th>Monthly gross</th><th>Annual gross</th><th>Monthly after tax*</th><th>Lifetime to 90</th><th>TSP at separation</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
      <p class="dim">*Tax on the pension alone (federal brackets + state rate). While flying for an airline the pension is taxed at your higher marginal rate; the full projections account for that.</p>
      <h2>BRS vs. High-3 <small>High-3 applies only if you entered before 2018 and did not opt into BRS</small></h2>
      <table><thead><tr><th>Path</th><th>BRS pension/mo</th><th>High-3 pension/mo</th><th>BRS TSP at sep.</th><th>High-3 TSP at sep.</th><th>BRS wealth at retire</th><th>High-3 wealth at retire</th></tr></thead><tbody>${cmp}</tbody></table>
      <h2>Military inputs</h2>${tspButton()}
      <div class="fields">
        ${field('military.retirementSystem', 'Retirement system', { options: [['BRS', 'Blended Retirement System (2.0%)'], ['HIGH3', 'High-3 / Legacy (2.5%)'], ['FINAL', 'Final Pay (2.5%)'], ['CUSTOM', 'Other / custom estimate']] })}
        ${field('military.yos', 'Current years of service', { step: 0.5 })}
        ${field('military.sepYOS', 'Planned separation (YOS)', { step: 0.5, help: 'e.g. 16.5' })}
        ${field('military.basePay', 'Current monthly base pay', { suffix: '$' })}
        ${field('military.payRaise', 'Annual pay-table raise', { suffix: '%' })}
        ${field('military.longevityGrowth', 'Promotion/longevity growth', { suffix: '%/yr' })}
        ${field('military.specialPayMonthly', 'Taxable special pay (ACIP etc.)', { suffix: '$/mo' })}
        ${field('military.allowancesMonthly', 'BAH + BAS (non-taxable)', { suffix: '$/mo' })}
        ${field('military.tspPct', 'TSP contribution', { suffix: '% of base' })}
        ${field('military.tspRothShare', 'Share to Roth TSP', { suffix: '%' })}
        ${field('military.guardPointsPerYear', 'Guard/Reserve points per year', { help: '50 minimum for a good year. Typical: 15 membership + 48 drill + 15 AT = 78. Inactive-duty points max 130/yr; AT/active days add 1 each.' })}
        ${field('military.guardEndYOS', 'Guard/Reserve until total YOS')}
        ${field('military.customPensionMonthly', 'Custom pension estimate', { suffix: "$/mo, today's $" })}
        ${field('military.customPensionStartAge', 'Custom pension start age')}
${field('military.vaRating', 'VA disability rating', { options: [[0, 'None'], [10, '10%'], [20, '20%'], [30, '30%'], [40, '40%'], [50, '50%'], [60, '60%'], [70, '70%'], [80, '80%'], [90, '90%'], [100, '100%']], help: 'Under 50%, retired pay is reduced by the VA amount (no concurrent receipt)' })}
        ${field('military.vaMonthly', 'VA compensation', { suffix: "$/mo, today's $", help: 'Tax-free. From the VA rate table for your rating and dependents' })}
        ${field('military.bonusAnnual', 'Aviation bonus (AvB)', { suffix: '$/yr' })}
        ${field('military.bonusYears', 'Bonus years remaining', { help: 'Paid only while on active duty' })}
        ${field('military.cp.enabled', 'BRS Continuation Pay', { type: 'b', cb: 'Include' })}
        ${field('military.cp.multiple', 'Continuation Pay multiple', { suffix: '× monthly base', help: '2.5-13× (active duty)' })}
        ${field('military.cp.atYOS', 'Continuation Pay at YOS', { help: 'Requires a 3-yr commitment; paid only if you serve it' })}
        ${field('assumptions.colaPct', 'Pension COLA', { suffix: '%/yr' })}
      </div>`;
  }

  function airlines() {
    const i = Math.max(0, S.db.findIndex(a => a.id === S.airSel)), a = S.db[i], r = a.retirement;
    const st = v => `<span class="tag ${v === 'published' ? 'ok' : v === 'secondary' ? 'b' : v === 'unverified' ? 'bad' : 'warn'}">${esc(v)}</span>`;
    const acs = Object.keys(a.pay.table);
    if (!acs.includes(S.airAc)) S.airAc = acs[0];
    const tb = a.pay.table[S.airAc];
    const daysOld = Math.round((Date.now() - new Date(a.lastVerified)) / 864e5);
    return `<div class="split"><div class="list">${S.db.map(x => `<a href="#" data-act="airSel" data-arg="${x.id}" class="${x.id === a.id ? 'on' : ''}">${esc(x.name)}<div class="dim" style="font-size:11px">verified ${esc(x.lastVerified)} ${x.retirement.nonElectiveStatus === 'unverified' ? '· <span class="amber">needs input</span>' : ''}</div></a>`).join('')}
      <div style="padding:14px 0" class="row"><button class="btn sm" data-act="exportDb">Export database</button><label class="btn sm">Import<input type="file" accept=".json" hidden data-act-file="importDb"></label></div>
      <div class="f"><span>Optional online update (JSON URL)</span><input type="text" id="updUrl" placeholder="https://…/airlines.json" value="${esc(S.profile.ui?.updateUrl || '')}"><button class="btn sm" data-act="checkUpdate" style="margin-top:6px">Check for update</button><small>Works only when online. You review and confirm before anything is replaced.</small></div></div>
      <div>
        <h2>${esc(a.name)} <small>${esc(a.union)} · ${esc(a.contractStatus)}</small></h2>
        <div class="row muted">Effective ${esc(a.effectiveDate)} · last verified ${esc(a.lastVerified)} ${daysOld > 180 ? '<span class="tag warn">over 6 months old</span>' : ''} <button class="btn sm" data-act="markVerified">Mark verified today</button> <button class="btn sm dng" data-act="restoreAirline">Restore defaults</button></div>
        <p>${esc(a.program)}</p>
        <div class="note">${a.notes.map(esc).join('<br>')}</div>
        <h3>Sources</h3><ul>${a.sources.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join('')}</ul>
        <h2>Guaranteed employer contributions <small>contractual · paid regardless of profits</small></h2>
        <table style="max-width:420px"><thead><tr><th>From year</th><th>Non-elective %</th><th></th></tr></thead><tbody>
          ${r.nonElective.map((row, k) => `<tr><td><input type="number" data-db="${i}.retirement.nonElective.${k}.fromYear" data-t="n" value="${row.fromYear}" style="width:90px"></td><td><input type="number" step="any" data-db="${i}.retirement.nonElective.${k}.pct" data-t="n" value="${row.pct}" style="width:80px"></td><td><button class="btn sm" data-act="delNec" data-arg="${k}">Remove</button></td></tr>`).join('')}
        </tbody></table><button class="btn sm" data-act="addNec" style="margin:8px 0">Add rate change</button> ${st(r.nonElectiveStatus)}
        <div class="fields">
          ${dbField(i, 'retirement.matchRatePct', 'Employer match rate (%)', { help: 'e.g. 100 = dollar-for-dollar' })}
          ${dbField(i, 'retirement.matchCapPct', 'Match up to (% of pay)')}
          ${dbField(i, 'retirement.additionalPct', 'Additional company contribution (%)')}
          ${dbField(i, 'retirement.cashBalancePct', 'Cash balance / MBCBP contribution (%)')}
          ${dbField(i, 'retirement.eligibleIncludesProfitSharing', 'Eligible earnings include profit sharing', { type: 'b' })}
          ${dbField(i, 'retirement.spill', 'Above-415(c) amounts go to', { options: [['cashBalance', 'Cash balance plan (MBCBP)'], ['cash', 'Paid as taxable cash']] })}
          ${dbField(i, 'retirement.vestingYears', 'Vesting (years of service)')}
          ${dbField(i, 'retirement.nonElectiveStatus', 'Contribution data status', { options: ['published', 'secondary', 'estimate', 'unverified'] })}
        </div>
        <p class="dim">${esc(r.spillNote)}</p>
        <h2>Profit sharing <small>variable · never guaranteed</small> ${st(a.profitSharing.status)}</h2>
        <p class="muted">${esc(a.profitSharing.formula)} ${esc(a.profitSharing.note)}</p>
        <div class="fields">
          ${dbField(i, 'profitSharing.conservative', 'Conservative (% of pay)')}
          ${dbField(i, 'profitSharing.historical', 'Historical average (% of pay)')}
          ${dbField(i, 'profitSharing.optimistic', 'Optimistic (% of pay)')}
          ${dbField(i, 'retirement.profitSharingToRetirementPct', '% of profit sharing deposited to 401(k)', { help: 'Counted toward 415(c). Remainder is cash.' })}
        </div>
        <h2>Pay progression <small>hourly rates by longevity year · ${esc(a.pay.status)}</small></h2>
        <p class="muted">${esc(a.pay.note)}</p>
        <div class="row">${acs.map(x => `<button class="btn sm ${x === S.airAc ? 'pri' : ''}" data-act="airAc" data-arg="${x}">${x}</button>`).join('')}</div>
        <div class="tbl-scroll"><table class="pay" style="margin-top:8px"><thead><tr><th>Seat</th>${Array.from({ length: 12 }, (_, k) => `<th>Yr ${k + 1}</th>`).join('')}</tr></thead><tbody>
          ${['fo', 'ca'].map(seat => `<tr><td>${seat === 'fo' ? 'First Officer' : 'Captain'}</td>${tb[seat].map((v, k) => `<td><input type="number" step="any" data-t="n" data-db="${i}.pay.table.${S.airAc}.${seat}.${k}" value="${v}"></td>`).join('')}</tr>`).join('')}
        </tbody></table></div>
        <div class="fields" style="margin-top:12px">
          ${dbField(i, 'pay.cbaRaisePct', 'Annual pay-scale raise after 2026 (%)', { help: 'CBA raises / future contracts' })}
          ${dbField(i, 'pay.firstYearHours', 'First-year credit factor', { help: 'Training and reserve; 0.85 = 85% of normal credit' })}
          ${dbField(i, 'lastVerified', 'Last verified (YYYY-MM-DD)', { type: 'text' })}
          ${dbField(i, 'effectiveDate', 'Effective date', { type: 'text' })}
        </div>
      </div></div>`;
  }

  function compareScenario(id) {
    const c = S.profile.compare;
    return { id: 'cmp-' + id, name: airlineName(id), path: c.path, sepYOS: c.sepYOS, airline: id, retireAge: c.retireAge, airlineRetireAge: c.airlineRetireAge, upgradeYears: c.upgradeYears === '' ? undefined : c.upgradeYears, employeePct: c.employeePct, aircraft: c.aircraft };
  }
  function compareData() {
    const c = initCompare();
    const ids = c.mode === 'two' ? [c.a, c.b] : S.profile.airline.selected;
    const res = ids.map(id => ({ id, s: run(compareScenario(id)) }));
    const base = run({ id: 'cmp-ad', path: 'ad', sepYOS: Math.max(20, S.profile.military.yos), airline: null, retireAge: c.retireAge });
    return { ids, res, base };
  }
  function compareRows(res, base) {
    const r0 = s => s.rows.find(r => r.age === s.summary.retireAge - 1) || s.rows[0];
    const rr = s => s.rows.find(r => r.age === s.summary.retireAge) || r0(s);
    const yr = (s, pred) => s.rows.find(pred) || { deflator: 1 };
    return [
      ['hd', 'Compensation'],
      ['Starting FO compensation (annualized, yr 1)', s => dv(s.summary.startingFOPay, yr(s, r => r.airPay > 0).deflator)],
      ['Captain compensation (first CA year)', s => dv(s.summary.captainPay, yr(s, r => r.seat === 'Captain').deflator)],
      ['Captain upgrade age', s => s.summary.captainAge ?? '—', 'age'],
      ['Lifetime gross earnings to retirement', s => real() ? s.rows.filter(r => r.age < s.summary.retireAge).reduce((a, r) => a + r.gross / r.deflator, 0) : s.summary.lifetimeEarnings],
      ['hd', 'Retirement contributions'],
      ['Guaranteed employer contributions (career)', s => sumR(s, 'employerContrib')],
      ['Profit sharing (career, variable)', s => sumR(s, 'profitSharing') + sumR(s, 'psToRetire')],
      ['Employee 401(k)/TSP deferrals (career)', s => sumR(s, 'empContrib')],
      ['Projected annual retirement contributions (avg airline yr)', s => s.summary.avgAnnualRetireContrib],
      ['hd', 'At retirement'],
      ['Projected retirement balance', s => dv(s.summary.portfolioAtRetire, r0(s).deflator)],
      ['Projected lifetime pension income (to 90)', s => real() ? s.summary.lifetimePensionReal : s.summary.lifetimePension],
      ['Total retirement assets (portfolio + pension value)', s => dv(s.summary.wealthAtRetire, r0(s).deflator)],
      ['After-tax retirement income, first year', s => dv(s.summary.retireIncome.afterTax, rr(s).deflator)],
      ['Readiness score', s => s.summary.score.value, 'n']
    ];
    function sumR(s, k) { return s.rows.filter(r => r.age < s.summary.retireAge).reduce((a, r) => a + (real() ? r[k] / r.deflator : r[k]), 0); }
  }
  function initCompare() {
    const p = S.profile; p.compare ??= {};
    const c = p.compare;
    c.path ??= 'separate'; c.sepYOS ??= p.military.sepYOS; c.retireAge ??= p.personal.retireAge; c.airlineRetireAge ??= p.airline.retireAge; c.upgradeYears ??= ''; c.employeePct ??= p.airline.employeePct; c.mode ??= 'all'; c.a ??= 'DL'; c.b ??= 'UA'; c.aircraft ??= p.airline.aircraft;
    return c;
  }
  function compare() {
    const p = S.profile, c = initCompare();
    const { ids, res, base } = compareData();
    const rows = compareRows(res, base);
    const fmt = (v, t) => t === 'age' || t === 'n' ? v : money(v);
    const two = c.mode === 'two';
    const body = rows.map(([l, f, t]) => l === 'hd' ? `<tr class="hd"><td colspan="${ids.length + 3}">${f}</td></tr>` : `<tr><td>${l}</td>${res.map(x => `<td>${fmt(f(x.s), t)}</td>`).join('')}${two ? `<td class="${f(res[1].s) - f(res[0].s) >= 0 ? 'pos' : 'neg'}">${typeof f(res[0].s) === 'number' ? (t ? (f(res[1].s) - f(res[0].s)).toFixed(0) : money(f(res[1].s) - f(res[0].s))) : '—'}</td>` : ''}<td class="dim">${fmt(f(base), t)}</td></tr>`).join('');
    const ages = res[0].s.rows.filter(r => r.age <= 90).map(r => r.age);
    const opt = ids2 => S.db.map(a => `<option value="${a.id}" ${a.id === ids2 ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    return `
      <div class="row" style="gap:18px;align-items:flex-end;margin-bottom:6px">
        <span class="pill"><button data-act="cmpMode" data-arg="all" class="${two ? '' : 'on'}">All selected airlines</button><button data-act="cmpMode" data-arg="two" class="${two ? 'on' : ''}">Two side by side</button></span>
        ${two ? `<label class="f" style="margin:0"><span>Airline A</span><select data-p="compare.a">${opt(c.a)}</select></label><label class="f" style="margin:0"><span>Airline B</span><select data-p="compare.b">${opt(c.b)}</select></label>`
        : `<div class="row">${S.db.map(a => `<label class="row"><input type="checkbox" data-arr="airline.selected" value="${a.id}" ${p.airline.selected.includes(a.id) ? 'checked' : ''}>${esc(a.id)}</label>`).join('')}</div>`}
      </div>
      <div class="fields">
        ${field('compare.path', 'Military path', { options: [['separate', 'Separate → airline'], ['guard', 'Separate → Guard/Reserve + airline'], ['ad', 'Retire from active duty → airline']] })}
        ${field('compare.sepYOS', 'Separation / retirement YOS', { step: 0.5 })}
        ${field('compare.aircraft', 'Aircraft', { options: AirlineDB.AIRCRAFT })}
        ${field('compare.upgradeYears', 'Years to Captain', { help: 'blank = your profile value' })}
        ${field('compare.airlineRetireAge', 'Airline retirement age', { help: 'FAA mandatory age 65' })}
        ${field('compare.retireAge', 'Full retirement age')}
        ${field('compare.employeePct', 'Employee 401(k) deferral', { suffix: '% of pay' })}
        ${field('assumptions.' + (p.assumptions.returnScenario === 'custom' ? 'customReturn' : p.assumptions.returnScenario), 'Investment return (current preset)', { suffix: '%' })}
      </div>
      <h2>Projected outcomes <small>${dollarsLabel()} · profit sharing: ${esc(p.airline.profitScenario)}</small> <button class="btn sm" data-act="csv">Export CSV</button> <button class="btn sm" data-act="print">Print / PDF</button></h2>
      <div class="tbl-scroll"><table><thead><tr><th>Metric</th>${res.map(x => `<th>${esc(airlineName(x.id))}${x.s.summary.needsInput ? ' <span class="tag warn">needs input</span>' : ''}</th>`).join('')}${two ? '<th>B − A</th>' : ''}<th class="dim">Stay AD to 20</th></tr></thead><tbody>${body}</tbody></table></div>
      <p class="dim">"Stay AD to 20" assumes no civilian job after military retirement; see the "Retire at 20, then …" scenario for pension + airline.</p>
      <p class="dim">Guaranteed employer contributions are contractual percentages of eligible pay (capped by IRS limits; excess shown where it lands). Profit sharing is variable and depends on the scenario selected at the top. All values recalculate immediately when any input changes.</p>
      <div class="grid2">
        <div class="panel"><h2>Portfolio + pension value by age</h2>${chartBox({ x: ages, series: [...res.map(x => ({ name: airlineName(x.id), color: (S.db.find(a => a.id === x.id) || {}).color, values: x.s.rows.filter(r => r.age <= 90).map(r => dv(r.wealth, r.deflator)) })), { name: 'Stay AD to 20', color: C.gray, dash: '4 3', values: base.rows.filter(r => r.age <= 90).map(r => dv(r.wealth, r.deflator)) }], yFmt: yM, tipX: a => `Age ${a}` })}</div>
        <div class="panel"><h2>Guaranteed vs. variable employer money <small>career total</small></h2>${chartBox({ type: 'bar', x: res.map(x => x.id), series: [{ name: 'Guaranteed employer contributions', color: C.teal, values: res.map(x => rows[6][1](x.s)) }, { name: 'Profit sharing (variable)', color: C.amber, values: res.map(x => rows[7][1](x.s)) }], yFmt: yM })}</div>
      </div>`;
  }

  function scenarioMetrics(s) {
    const m = s.summary, pre = s.rows.find(r => r.age === m.retireAge - 1) || s.rows[0], ret = s.rows.find(r => r.age === m.retireAge) || pre;
    return { port: dv(m.portfolioAtRetire, pre.deflator), wealth: dv(m.wealthAtRetire, pre.deflator), pen: m.pensionMonthlyStart, penAge: m.pensionStartAge, inc: dv(m.retireIncome.afterTax, ret.deflator), score: m.score.value, fi: m.fiAge, life: m.lifetimeNet };
  }
  function scenarios() {
    const p = S.profile, list = allScenarios();
    p.ui ??= {}; const baseId = scById(p.ui.baseline) ? p.ui.baseline : 'ad20';
    const base = run(scById(baseId));
    const body = list.map(sc => {
      const s = run(sc), m = scenarioMetrics(s), x = E.crossover(base, s);
      return `<tr class="${sc.id === activeId() ? 'cell-sel' : ''}"><td>${esc(sc.name)} ${sc.builtin ? '' : '<span class="tag b">custom</span>'}</td><td>${esc(sc.path)}</td><td>${sc.sepYOS}</td><td>${esc(sc.airline || '—')}</td>
        <td>${s.pension.eligible ? `${money(m.pen)} @ ${ageFmt(m.penAge)}` : '—'}</td><td>${money(m.port)}</td><td>${money(m.wealth)}</td><td>${money(m.inc)}</td><td>${m.score}</td>
        <td>${sc.id === baseId ? '<span class="dim">baseline</span>' : x == null ? '<span class="dim">never</span>' : x === p.personal.age ? 'ahead now' : `age ${x}`}</td>
        <td class="noprint"><button class="btn sm" data-act="activate" data-arg="${sc.id}">View</button> <button class="btn sm" data-act="dup" data-arg="${sc.id}">Duplicate</button>${sc.builtin ? '' : ` <button class="btn sm" data-act="editSc" data-arg="${sc.id}">Edit</button> <button class="btn sm dng" data-act="delSc" data-arg="${sc.id}">Delete</button>`}</td></tr>`;
    }).join('');
    // stay longer analysis
    const prim = p.airline.primary, sep0 = p.military.sepYOS;
    const opts = [...new Set([sep0, sep0 + 1, sep0 + 2, sep0 + 3, sep0 + 4, sep0 + 5, 20].filter(y => y >= p.military.yos && y <= 25))].sort((a, b) => a - b);
    const longer = opts.map(y => ({ y, s: run({ id: 'l' + y, path: y >= 20 ? 'ad' : 'separate', sepYOS: y, airline: prim }) }));
    const l0 = scenarioMetrics(longer[0].s);
    const edit = S.editScenario && p.scenarios.find(s => s.id === S.editScenario);
    return `
      <div class="row" style="margin-bottom:8px">${field('ui.baseline', 'Crossover baseline', { options: list.map(s => [s.id, s.name]) })}<button class="btn" data-act="newSc">New custom scenario</button></div>
      <div class="tbl-scroll"><table><thead><tr><th>Scenario</th><th>Path</th><th>Sep. YOS</th><th>Airline</th><th>Pension/mo (start)</th><th>Portfolio at retire</th><th>Portfolio + pension value</th><th>After-tax income yr 1</th><th>Score</th><th>Passes baseline</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
      <p class="dim">${dollarsLabel()}. "Passes baseline" = first age from which this scenario's portfolio + pension value stays at or above the baseline's.</p>
      ${edit ? scenarioEditor(edit) : ''}
      <h2>Stay longer or leave now? <small>${esc(airlineName(prim))} · ${dollarsLabel()}</small></h2>
      <table><thead><tr><th>Leave at YOS</th><th>Age</th><th>Pension/mo</th><th>Portfolio at retire</th><th>Portfolio + pension value</th><th>After-tax income yr 1</th><th>Δ value vs. ${sep0} YOS</th><th>Δ income vs. ${sep0} YOS</th></tr></thead><tbody>
      ${longer.map(({ y, s }) => { const m = scenarioMetrics(s); return `<tr><td>${y}${y >= 20 ? ' <span class="tag ok">pension</span>' : ''}</td><td>${ageFmt(p.personal.age + y - p.military.yos)}</td><td>${s.pension.eligible ? money(m.pen) : '—'}</td><td>${money(m.port)}</td><td>${money(m.wealth)}</td><td>${money(m.inc)}</td><td class="${m.wealth - l0.wealth >= 0 ? 'pos' : 'neg'}">${money(m.wealth - l0.wealth)}</td><td class="${m.inc - l0.inc >= 0 ? 'pos' : 'neg'}">${money(m.inc - l0.inc)}</td></tr>`; }).join('')}
      </tbody></table>
      ${(() => { const pre = longer.filter(x => x.y < 20); if (pre.length < 2) return ''; const a = scenarioMetrics(pre[0].s), b = scenarioMetrics(pre[pre.length - 1].s), yrs = pre[pre.length - 1].y - pre[0].y; const per = (b.wealth - a.wealth) / yrs;
        return `<p>Each extra year before 20 changes retirement value (portfolio + pension) by about <b class="${per >= 0 ? 'pos' : 'neg'}">${money(per)}</b> per year, mostly from later airline seniority.</p>`; })()}
      <p class="dim">Each extra military year delays airline seniority by a year (later captain upgrade, fewer years at top pay) but may add pension eligibility. Seniority is assumed to start at airline entry.</p>`;
  }
  function scenarioEditor(sc) {
    const f = (k, label, o = {}) => {
      const v = sc[k] ?? '';
      const input = o.options ? `<select data-sc="${sc.id}" data-k="${k}">${o.options.map(([a, b]) => `<option value="${a}" ${String(v ?? '') === String(a) || (a === 'none' && sc[k] === null) ? 'selected' : ''}>${b}</option>`).join('')}</select>`
        : `<input type="${o.text ? 'text' : 'number'}" step="any" ${o.text ? '' : 'data-t="n"'} data-sc="${sc.id}" data-k="${k}" value="${esc(v)}" placeholder="${esc(o.ph ?? 'profile default')}">`;
      return `<label class="f"><span>${label}</span>${input}</label>`;
    };
    return `<div class="panel"><h2>Edit "${esc(sc.name)}" <button class="btn sm" data-act="closeEdit">Done</button></h2><div class="fields">
      ${f('name', 'Name', { text: true, ph: '' })}
      ${f('path', 'Military path', { options: [['separate', 'Separate'], ['ad', 'Active duty retirement'], ['guard', 'Guard/Reserve'], ['agr', 'AGR'], ['custom', 'Custom pension estimate']] })}
      ${f('sepYOS', 'Separation / retirement YOS')}
      ${f('airline', 'Airline', { options: [['none', 'None'], ...S.db.map(a => [a.id, a.name])] })}
      ${f('entryDelay', 'Years between separation and airline')}
      ${f('aircraft', 'Aircraft', { options: [['', 'Profile default'], ...AirlineDB.AIRCRAFT.map(a => [a, a])] })}
      ${f('upgradeYears', 'Years to Captain')}
      ${f('airlineRetireAge', 'Airline retirement age')}
      ${f('retireAge', 'Full retirement age')}
      ${f('employeePct', 'Employee 401(k) %')}
      ${f('profitScenario', 'Profit sharing', { options: [['', 'Profile default'], ['conservative', 'Conservative'], ['historical', 'Historical'], ['optimistic', 'Optimistic'], ['custom', 'Custom %']] })}
      ${f('customProfitPct', 'Custom profit sharing %')}
      ${f('returnScenario', 'Returns', { options: [['', 'Profile default'], ['conservative', 'Conservative'], ['moderate', 'Moderate'], ['aggressive', 'Aggressive'], ['custom', 'Custom']] })}
      ${f('customReturn', 'Custom return %')}
      ${f('guardPointsPerYear', 'Guard points / year')}
      ${f('guardEndYOS', 'Guard until YOS')}
      ${f('guardEarlyCreditYears', 'Early reserve retirement credit (yrs)')}
      ${f('customPensionMonthly', "Custom pension ($/mo, today's $)")}
      ${f('customPensionStartAge', 'Custom pension start age')}
    </div></div>`;
  }

  function income() {
    const p = S.profile, s = run(scById(activeId())), m = s.summary, ri = m.retireIncome;
    const ret = s.rows.find(r => r.age === m.retireAge) || s.rows[s.rows.length - 1];
    const d = ret.deflator;
    const tradW = ret.tradWithdrawal || 0;
    const lines = [
      ['Military pension', ri.pension, 'Guaranteed, COLA-adjusted', 'Ordinary income (federal); state varies'],
      ...(ri.va ? [['VA disability compensation', ri.va, 'Guaranteed, COLA-adjusted', 'Tax-free']] : []),
      ['Social Security', ri.ss, 'Estimate (current law)', 'Up to 85% federally taxable'],
      ['Traditional TSP / 401(k) / IRA / cash balance withdrawals', tradW, 'Estimate', 'Ordinary income'],
      ['Roth TSP / 401(k) / IRA and taxable withdrawals', ri.withdrawal - tradW, 'Estimate', 'Roth tax-free; taxable: gains at LTCG rate']
    ];
    const rows = s.rows.filter(r => r.age >= m.retireAge && r.age <= 95);
    return `
      <div class="row muted">Scenario <b style="color:var(--text)">${esc(scById(activeId()).name)}</b> · first retirement year age ${m.retireAge} (${ret.year})</div>
      <div class="kpis" style="margin-top:10px">
        <div class="kpi"><div class="l">Monthly income (gross)</div><div class="v">${money(dv(ri.monthly, d))}</div><div class="s">${dollarsLabel()}</div></div>
        <div class="kpi"><div class="l">Annual income (gross)</div><div class="v">${money(dv(ri.total, d))}</div><div class="s">${money(ri.real)} in today's $</div></div>
        <div class="kpi"><div class="l">Estimated taxes</div><div class="v">${money(dv(ri.tax, d))}</div><div class="s">${ri.total ? (ri.tax / ri.total * 100).toFixed(1) : 0}% effective</div></div>
        <div class="kpi"><div class="l">After-tax income</div><div class="v pos">${money(dv(ri.afterTax, d))}</div><div class="s">${money(dv(ri.afterTaxMonthly, d))}/mo</div></div>
        <div class="kpi"><div class="l">Spending goal</div><div class="v">${money(dv(m.spendNominal, d))}</div><div class="s">${money(p.personal.spending)} today</div></div>
        <div class="kpi"><div class="l">Portfolio sustainability</div><div class="v ${m.depletedAge ? 'neg' : 'pos'}">${m.depletedAge ? 'Depleted ' + m.depletedAge : 'Lasts 95+'}</div><div class="s">${esc(p.assumptions.withdrawalStrategy)} strategy</div></div>
      </div>
      <h2>Income sources in the first retirement year</h2>
      <table><thead><tr><th>Source</th><th>Annual</th><th>Monthly</th><th>Today's $ (annual)</th><th>Certainty</th><th>Tax treatment</th></tr></thead><tbody>
        ${lines.map(([l, v, c, t]) => `<tr><td>${l}</td><td>${money(v)}</td><td>${money(v / 12)}</td><td>${money(v / d)}</td><td><span class="tag ${c.startsWith('Guaranteed') ? 'ok' : 'warn'}">${c}</span></td><td class="l muted">${t}</td></tr>`).join('')}
        <tr><td><b>Total</b></td><td><b>${money(ri.total)}</b></td><td>${money(ri.total / 12)}</td><td>${money(ri.real)}</td><td></td><td></td></tr>
      </tbody></table>
      <div class="fields" style="margin-top:16px">
        ${field('assumptions.withdrawalStrategy', 'Withdrawal strategy', { options: [['fixed', 'Fixed % of starting balance, inflation-adjusted'], ['percent', 'Fixed % of current balance each year'], ['needs', 'Withdraw only what spending needs']] })}
        ${field('assumptions.withdrawalRate', 'Initial withdrawal rate', { suffix: '%' })}
        ${field('personal.spending', "Desired spending (today's $)")}
        ${field('personal.ssBenefitMonthly', 'Social Security at 67', { suffix: "$/mo, today's $", help: 'From your ssa.gov statement' })}
        ${field('personal.ssClaimAge', 'Social Security claim age', { options: [62, 63, 64, 65, 66, 67, 68, 69, 70] })}
        ${field('assumptions.ltcgRate', 'Capital gains tax rate', { suffix: '%' })}
        ${field('personal.stateTaxRate', 'State income tax rate', { suffix: '%' })}
        ${field('assumptions.statePensionExempt', 'State exempts military pension', { type: 'b' })}
      </div>
      <h2>Income by year <small>${dollarsLabel()}</small></h2>
      ${chartBox({ type: 'bar', stacked: true, x: rows.map(r => r.age), series: [
        { name: 'Military pension', color: C.blue, values: rows.map(r => dv(r.pension, r.deflator)) },
        { name: 'VA disability', color: C.teal, values: rows.map(r => dv(r.va, r.deflator)) },
        { name: 'Social Security', color: C.violet, values: rows.map(r => dv(r.ss, r.deflator)) },
        { name: 'Portfolio withdrawals', color: C.green, values: rows.map(r => dv(r.withdrawal, r.deflator)) }], yFmt: yM, tipX: a => `Age ${a}` })}
      <h2>Projected balance by age</h2>
      <table><thead><tr><th>Age</th>${[60, 65, 70, 75, 80, 85, 90].map(a => `<th>${a}</th>`).join('')}</tr></thead><tbody>
        <tr><td>Nominal</td>${[60, 65, 70, 75, 80, 85, 90].map(a => `<td>${money(m.balancesAt[a])}</td>`).join('')}</tr>
        <tr class="sub"><td>Today's dollars</td>${[60, 65, 70, 75, 80, 85, 90].map(a => { const r = s.rows.find(x => x.age === a); return `<td>${r ? money(r.total / r.deflator) : '—'}</td>`; }).join('')}</tr></tbody></table>
      <p class="dim">Withdrawals are taken proportionally from all accounts. Pensions and Social Security are guaranteed by law (subject to legislative change); portfolio withdrawals depend on market returns. Not modeled: RMDs, early-withdrawal penalties before 59½ (Rule of 55 / 72(t) may apply), IRMAA, survivor benefit plan premiums.</p>`;
  }

  // What-if variables: [key, label, kind, getter]
  const WHATIF = [
    ['sepYOS', 'Separate at YOS', 'sc'], ['upgradeYears', 'Years to Captain', 'sc'], ['returnPct', 'Investment return %', 'ret'], ['profitPct', 'Profit sharing % of pay', 'ps'],
    ['retireAge', 'Full retirement age', 'sc'], ['airlineRetireAge', 'Airline retirement age', 'sc'], ['employeePct', 'Employee 401(k) %', 'sc'], ['inflation', 'Inflation %', 'sc'], ['airline', 'Airline', 'sc']
  ];
  function whatIfScenario(baseSc, key, val) {
    const sc = { ...baseSc, id: 'wi' };
    const def = WHATIF.find(w => w[0] === key);
    if (def[2] !== 'sc' && (val === '' || isNaN(+val))) return sc;
    if (def[2] === 'ret') { sc.returnScenario = 'custom'; sc.customReturn = +val; }
    else if (def[2] === 'ps') { sc.profitScenario = 'custom'; sc.customProfitPct = +val; }
    else if (key === 'airline') sc.airline = S.db.some(a => a.id === val) ? val : sc.airline;
    else if (val !== '' && !isNaN(+val)) sc[key] = +val;
    if (key === 'sepYOS' && +val >= 20 && sc.path === 'separate') sc.path = 'ad';
    if (key === 'sepYOS' && +val < 20 && sc.path === 'ad' && sc.airline) sc.path = 'separate';
    return sc;
  }
  function analysis() {
    const p = S.profile; p.ui ??= {};
    const w = p.ui.whatif ??= { key: 'sepYOS', val: 20 };
    const baseSc = scById(activeId()), a = run(baseSc), b = run(whatIfScenario(baseSc, w.key, w.val));
    const ma = scenarioMetrics(a), mb = scenarioMetrics(b);
    const met = [['Portfolio at retirement', 'port'], ['Portfolio + pension value', 'wealth'], ['Pension / mo at start', 'pen'], ['After-tax income, yr 1', 'inc'], ['Lifetime after-tax earnings', 'life'], ['Readiness score', 'score', 1], ['Financial independence age', 'fi', 1]];
    const presets = [['sepYOS', 16.5, 'Separate at 16.5'], ['sepYOS', 20, 'Stay to 20'], ['upgradeYears', 5, 'Captain in 5 yrs'], ['returnPct', 9, '9% returns'], ['profitPct', 10, 'Profit sharing 10%'], ['retireAge', 55, 'Retire at 55']];
    // crossover
    if (!scById(p.ui.xA)) p.ui.xA = 'ad20';
    if (!scById(p.ui.xB)) p.ui.xB = 'sep-' + p.airline.primary;
    const xa = p.ui.xA, xb = p.ui.xB;
    const A = run(scById(xa)), B = run(scById(xb));
    const ages = A.rows.filter(r => r.age <= 90).map(r => r.age);
    const xs = { wealth: E.crossover(A, B, 'wealth'), cumNet: E.crossover(A, B, 'cumNet'), total: E.crossover(A, B, 'total') };
    const fx = v => v == null ? 'never (by 95)' : v === p.personal.age ? 'already ahead' : `age ${v}`;
    // sensitivity
    const sens = sensitivity(baseSc);
    const mc = S.mc && S.mc.key === JSON.stringify([baseSc, p]) ? S.mc.res : null;
    return `
      <h2>What-if calculator <small>change one variable · base: ${esc(baseSc.name)}</small></h2>
      <div class="row">${presets.map(([k, v, l]) => `<button class="btn sm" data-act="wiPreset" data-arg="${k}|${v}">${l}</button>`).join('')}</div>
      <div class="row" style="margin-top:10px">${field('ui.whatif.key', 'Variable', { options: WHATIF.map(x => [x[0], x[1]]) })}
        ${w.key === 'airline' ? field('ui.whatif.val', 'New value', { options: S.db.map(x => [x.id, x.name]) }) : field('ui.whatif.val', 'New value')}</div>
      <table style="max-width:820px"><thead><tr><th>Metric (${dollarsLabel()})</th><th>Base</th><th>What-if</th><th>Change</th></tr></thead><tbody>
        ${met.map(([l, k, raw]) => { const d = (mb[k] ?? 0) - (ma[k] ?? 0); return `<tr><td>${l}</td><td>${raw ? ma[k] ?? '—' : money(ma[k])}</td><td>${raw ? mb[k] ?? '—' : money(mb[k])}</td><td class="${(k === 'fi' ? -d : d) >= 0 ? 'pos' : 'neg'}">${raw ? (d > 0 ? '+' : '') + (isNaN(d) ? '—' : d) : (d >= 0 ? '+' : '') + money(d)}</td></tr>`; }).join('')}
      </tbody></table>
      <h2>Retirement crossover analysis</h2>
      <div class="row">${field('ui.xA', 'Path A', { options: allScenarios().map(s => [s.id, s.name]) })}${field('ui.xB', 'Path B', { options: allScenarios().map(s => [s.id, s.name]) })}</div>
      <table style="max-width:820px"><tbody>
        <tr><td>B's portfolio + pension value passes A</td><td>${fx(xs.wealth)}</td></tr>
        <tr><td>B's cumulative after-tax earnings pass A</td><td>${fx(xs.cumNet)}</td></tr>
        <tr><td>B's investable portfolio passes A (ignores pension)</td><td>${fx(xs.total)}</td></tr>
        <tr><td>Additional retirement assets with B at retirement</td><td>${money(scenarioMetrics(B).wealth - scenarioMetrics(A).wealth)}</td></tr>
        <tr><td>Lifetime military pension in A / B (to 90)</td><td>${money(real() ? A.summary.lifetimePensionReal : A.summary.lifetimePension)} / ${money(real() ? B.summary.lifetimePensionReal : B.summary.lifetimePension)}</td></tr>
      </tbody></table>
      <div class="grid2">
        <div class="panel"><h3>Portfolio + pension value</h3>${chartBox({ x: ages, series: [{ name: 'A: ' + scById(xa).name, color: C.gray, values: A.rows.filter(r => r.age <= 90).map(r => dv(r.wealth, r.deflator)) }, { name: 'B: ' + scById(xb).name, color: C.green, values: B.rows.filter(r => r.age <= 90).map(r => dv(r.wealth, r.deflator)) }], yFmt: yM, tipX: x => `Age ${x}`, markers: xs.wealth ? [{ x: xs.wealth, label: 'Crossover' }] : [] }, 220)}</div>
        <div class="panel"><h3>Cumulative after-tax earnings</h3>${chartBox({ x: ages, series: [{ name: 'A', color: C.gray, values: A.rows.filter(r => r.age <= 90).map(r => dv(r.cumNet, r.deflator)) }, { name: 'B', color: C.blue, values: B.rows.filter(r => r.age <= 90).map(r => dv(r.cumNet, r.deflator)) }], yFmt: yM, tipX: x => `Age ${x}` }, 220)}</div>
      </div>
      <p class="dim">Higher cumulative earnings do not equal higher retirement wealth: only money saved, contributed by an employer, or received as pension becomes retirement wealth. Pension value = present value of remaining payments to age 90, discounted at the scenario's return.</p>
      <h2>Sensitivity analysis <small>${esc(baseSc.name)} · portfolio + pension value at retirement, today's $</small></h2>
      <table style="max-width:900px"><thead><tr><th>Assumption</th><th>Low case</th><th>High case</th><th>Low result</th><th>High result</th><th style="width:30%">Range</th></tr></thead><tbody>
        ${sens.rows.map(r => `<tr><td>${r.label}</td><td>${r.lo}</td><td>${r.hi}</td><td>${money(r.vlo)}</td><td>${money(r.vhi)}</td><td><div class="bar" style="background:none"><i style="left:${(Math.min(r.vlo, r.vhi) - sens.min) / (sens.max - sens.min) * 100}%;width:${Math.max(1, Math.abs(r.vhi - r.vlo) / (sens.max - sens.min) * 100)}%;background:var(--blue)"></i></div></td></tr>`).join('')}
      </tbody></table>
      <p class="dim">Base result ${money(sens.base)}.</p>
      <h2>Monte Carlo <small>random annual returns · mean = scenario return, volatility below</small></h2>
      <div class="row">${field('assumptions.mcVol', 'Annual volatility (std. dev.)', { suffix: '%' })}<button class="btn pri" data-act="runMC">Run 500 simulations</button></div>
      ${mc ? `<table style="max-width:820px"><thead><tr><th></th><th>10th pct</th><th>Median</th><th>90th pct</th></tr></thead><tbody>
        <tr><td>Portfolio at retirement (nominal)</td><td>${money(mc.retire.p10)}</td><td>${money(mc.retire.p50)}</td><td>${money(mc.retire.p90)}</td></tr>
        <tr><td>Portfolio at 90 (nominal)</td><td>${money(mc.at90.p10)}</td><td>${money(mc.at90.p50)}</td><td>${money(mc.at90.p90)}</td></tr></tbody></table>
        <p>Probability the portfolio lasts to 90: <b class="${mc.successRate >= .85 ? 'pos' : 'amber'}">${(mc.successRate * 100).toFixed(0)}%</b></p>
        ${chartBox({ x: a.rows.map(r => r.age), series: [{ name: 'Median', color: C.green, values: mc.bands.map(b => b.p50) }], band: { lo: mc.bands.map(b => b.p10), hi: mc.bands.map(b => b.p90), color: C.green }, yFmt: yM, tipX: x => `Age ${x}` })}` : '<p class="muted">Not run yet for the current inputs.</p>'}
      ${readinessBlock(a.summary)}`;
  }
  function sensitivity(sc) {
    const p = S.profile, r = run(sc);
    const val = s => { const pre = s.rows.find(x => x.age === s.summary.retireAge - 1) || s.rows[0]; return s.summary.wealthAtRetire / pre.deflator; };
    const ret = r.scenario.returnPct, infl = r.scenario.inflation, ra = r.scenario.retireAge, up = r.scenario.upgradeYears;
    const tests = [
      ['Investment return', `${ret - 2}%`, `${ret + 2}%`, { returnScenario: 'custom', customReturn: ret - 2 }, { returnScenario: 'custom', customReturn: ret + 2 }],
      ['Airline profit sharing', 'Conservative', 'Optimistic', { profitScenario: 'conservative' }, { profitScenario: 'optimistic' }],
      ['Inflation', `${infl + 1}%`, `${infl - 1}%`, { inflation: infl + 1 }, { inflation: infl - 1 }],
      ['Retirement age', `${ra - 3}`, `${ra + 3}`, { retireAge: ra - 3 }, { retireAge: ra + 3 }],
      ['Captain upgrade', `${up + 2} yrs`, `${Math.max(1, up - 2)} yrs`, { upgradeYears: up + 2 }, { upgradeYears: Math.max(1, up - 2) }]
    ];
    const rows = tests.map(([label, lo, hi, a, b]) => ({ label, lo, hi, vlo: val(run({ ...sc, ...a, id: 'sl' })), vhi: val(run({ ...sc, ...b, id: 'sh' })) }));
    const all = rows.flatMap(x => [x.vlo, x.vhi]);
    return { rows, base: val(r), min: Math.min(...all), max: Math.max(...all) + 1 };
  }

  function profileView() {
    return `<div class="row"><button class="btn" data-act="wizard">Re-run guided assessment</button></div>${assessForms(true)}
      <h2>Investment accounts <small>separate contribution and return assumptions</small> <button class="btn sm" data-act="addAcct">Add account</button></h2>
      <div class="tbl-scroll"><table><thead><tr><th>Name</th><th>Type</th><th>Balance</th><th>Monthly contribution</th><th>Annual contribution increase %</th><th>Return % (blank = scenario)</th><th></th></tr></thead><tbody>
      ${S.profile.accounts.map((a, k) => `<tr><td><input data-p="accounts.${k}.name" type="text" value="${esc(a.name)}"></td><td><select data-p="accounts.${k}.type">${[['roth_ira', 'Roth IRA'], ['trad_ira', 'Traditional IRA'], ['taxable', 'Taxable brokerage'], ['other_trad', 'Other pre-tax (401k/403b/457)'], ['other_roth', 'Other Roth'], ['cash', 'Cash savings']].map(([v, l]) => `<option value="${v}" ${a.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td><input data-p="accounts.${k}.balance" data-t="n" type="number" value="${a.balance}"></td><td><input data-p="accounts.${k}.monthly" data-t="n" type="number" value="${a.monthly}"></td><td><input data-p="accounts.${k}.contribGrowth" data-t="n" type="number" step="any" value="${a.contribGrowth}"></td><td><input data-p="accounts.${k}.returnPct" type="number" step="any" value="${esc(a.returnPct)}"></td><td><button class="btn sm dng" data-act="delAcct" data-arg="${k}">Remove</button></td></tr>`).join('')}
      </tbody></table></div>
      <h2>Investment and cash-flow assumptions</h2>
      <div class="fields">
        ${field('assumptions.conservative', 'Conservative return', { suffix: '%' })}${field('assumptions.moderate', 'Moderate return', { suffix: '%' })}${field('assumptions.aggressive', 'Aggressive return', { suffix: '%' })}${field('assumptions.customReturn', 'Custom return', { suffix: '%' })}
        ${field('assumptions.inflation', 'Inflation', { suffix: '%' })}${field('assumptions.limitIndexing', 'IRS limit indexing', { suffix: '%/yr' })}
        ${field('assumptions.pensionInvestPct', 'Invest pension received while working', { suffix: '% after tax' })}
        ${field('assumptions.profitInvestPct', 'Invest cash profit sharing', { suffix: '% after tax' })}
        ${field('assumptions.cpInvestPct', 'Invest Continuation Pay', { suffix: '% after tax' })}
        ${field('airline.customProfitPct', 'Custom profit sharing', { suffix: '% of pay' })}
      </div>`;
  }
  function assessForms(all, step) {
    const show = k => all || step === k;
    const st = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY'];
    let h = '';
    if (show(0)) h += `<h2>A. Personal</h2><div class="fields">
      ${field('personal.age', 'Current age')}${field('personal.retireAge', 'Target retirement age')}${field('personal.state', 'State of residence', { options: st })}
      ${field('personal.stateTaxRate', 'State income tax rate', { suffix: '%', help: 'Flat estimate; 0 for TX, FL, WA, NV…' })}
      ${field('personal.marital', 'Marital status', { options: [['married', 'Married (joint)'], ['single', 'Single']] })}
      ${field('personal.ssClaimAge', 'Social Security claim age', { options: [62, 63, 64, 65, 66, 67, 68, 69, 70] })}
      ${field('personal.ssBenefitMonthly', 'Social Security at 67', { suffix: "$/mo, today's $" })}
      ${field('personal.spending', 'Desired retirement spending', { suffix: "$/yr, today's $" })}</div>`;
    if (show(1)) h += `<h2>B. Military career</h2>${tspButton()}<div class="fields">
      ${field('military.branch', 'Branch', { options: ['Air Force', 'Navy', 'Marine Corps', 'Army', 'Coast Guard', 'Space Force', 'Air National Guard', 'Air Force Reserve'] })}
      ${field('military.grade', 'Current pay grade', { options: ['O-1', 'O-2', 'O-3', 'O-4', 'O-5', 'O-6', 'W-2', 'W-3', 'W-4', 'W-5', 'Other'] })}
      ${field('military.projectedGrade', 'Projected grade at retirement', { options: ['O-3', 'O-4', 'O-5', 'O-6', 'W-4', 'W-5', 'Other'] })}
      ${field('military.yos', 'Years of service', { step: 0.5 })}${field('military.entryDate', 'Commission / entry date', { type: 'date' })}
      ${field('military.basePay', 'Monthly base pay', { suffix: '$' })}${field('military.separationDate', 'Expected separation date', { type: 'date' })}
      ${field('military.sepYOS', 'Years of service at separation', { step: 0.5 })}${field('military.retirementDate', 'Expected retirement date (if any)', { type: 'date' })}
      ${field('military.retirementSystem', 'Retirement system', { options: [['BRS', 'Blended Retirement System'], ['HIGH3', 'High-3 (Legacy)'], ['FINAL', 'Final Pay'], ['CUSTOM', 'Other / custom']] })}
      ${field('military.tspTrad', 'Traditional TSP balance', { suffix: '$' })}${field('military.tspRoth', 'Roth TSP balance', { suffix: '$' })}
      ${field('military.tspPct', 'TSP contribution', { suffix: '% of base pay' })}${field('military.tspRothShare', 'Share of TSP contribution to Roth', { suffix: '%' })}
      ${field('military.tspAllocation', 'TSP allocation', { type: 'text' })}${field('military.payRaise', 'Expected annual pay raise', { suffix: '%' })}
      ${field('military.longevityGrowth', 'Promotion/longevity growth', { suffix: '%/yr' })}
      ${field('military.vaRating', 'VA disability rating', { options: [[0, 'None'], [10, '10%'], [20, '20%'], [30, '30%'], [40, '40%'], [50, '50%'], [60, '60%'], [70, '70%'], [80, '80%'], [90, '90%'], [100, '100%']], help: 'Under 50%, retired pay is reduced by the VA amount (no concurrent receipt)' })}
        ${field('military.vaMonthly', 'VA compensation', { suffix: "$/mo, today's $", help: 'Tax-free. From the VA rate table for your rating and dependents' })}
        ${field('military.bonusAnnual', 'Aviation bonus (AvB)', { suffix: '$/yr' })}
        ${field('military.bonusYears', 'Bonus years remaining', { help: 'Paid only while on active duty' })}
      </div><p class="dim">BRS government contributions are calculated automatically: 1% automatic (vests at 2 YOS) + matching up to 4% (starting at 2 YOS). Current match: ${S.profile.military.retirementSystem === 'BRS' ? `${Math.min(S.profile.military.tspPct, 3) + 0.5 * Math.max(0, Math.min(S.profile.military.tspPct - 3, 2))}% + 1% automatic` : 'none (legacy system)'}.</p>`;
    if (show(2)) h += `<h2>C. Financial baseline</h2>${all ? '<p class="muted">Edit accounts in the table below.</p>' : `<div class="fields">${S.profile.accounts.map((a, k) => field(`accounts.${k}.balance`, `${a.name} balance`) + field(`accounts.${k}.monthly`, `${a.name} monthly contribution`)).join('')}</div><p class="dim">Add more accounts (other 401(k), traditional IRA, etc.) later under Profile & accounts.</p>`}`;
    if (show(3)) h += `<h2>D. Airline career</h2><div class="row">${S.db.map(a => `<label class="row"><input type="checkbox" data-arr="airline.selected" value="${a.id}" ${S.profile.airline.selected.includes(a.id) ? 'checked' : ''}>${esc(a.name)}</label>`).join('')}</div><div class="fields" style="margin-top:12px">
      ${field('airline.primary', 'Target airline', { options: S.db.map(a => [a.id, a.name]) })}${field('airline.aircraft', 'Expected aircraft', { options: AirlineDB.AIRCRAFT })}
      ${field('airline.entryDelay', 'Years between separation and airline start', { step: 0.25 })}
      ${field('airline.upgradeYears', 'Years to Captain upgrade')}${field('airline.retireAge', 'Airline retirement age', { help: 'FAA Part 121 limit is 65' })}
      ${field('airline.creditHours', 'Annual credit hours', { help: 'Typical 900-1,000' })}${field('airline.employeePct', 'Your 401(k) deferral', { suffix: '% of pay' })}
      ${field('airline.rothShare', 'Share of deferral to Roth', { suffix: '%' })}
      ${field('airline.savePct', 'Also invest in brokerage', { suffix: '% of airline pay', help: 'Savings beyond the 401(k)' })}
      ${field('airline.perDiemAnnual', 'Per diem', { suffix: "$/yr, today's $", help: 'Non-taxable trip expense pay' })}</div>
      <p class="dim">Airline entry age = ${ageFmt(S.profile.personal.age + S.profile.military.sepYOS - S.profile.military.yos + (+S.profile.airline.entryDelay || 0))} · expected airline service ≈ ${Math.max(0, Math.min(S.profile.airline.retireAge, S.profile.personal.retireAge) - (S.profile.personal.age + S.profile.military.sepYOS - S.profile.military.yos)).toFixed(1)} years · position at entry: First Officer.</p>`;
    return h;
  }
  const tspButton = () => `<div class="row noprint" style="margin:4px 0 10px"><label class="btn">Import TSP statement (PDF)<input type="file" accept=".pdf,application/pdf,.txt,text/plain" hidden data-tsp-file="1"></label><button class="btn" data-act="tspPaste">Paste statement text</button><span class="dim">Read on this device only. You review every value before it is saved.</span></div>`;
  const TSP_FIELDS = [['tspTrad', 'Traditional TSP balance', 'military.tspTrad', money], ['tspRoth', 'Roth TSP balance', 'military.tspRoth', money], ['allocation', 'Investment allocation', 'military.tspAllocation', v => v],
    ['tspPct', 'Contribution (% of basic pay)', 'military.tspPct', v => v + '%'], ['tspRothShare', 'Share of contribution to Roth', 'military.tspRothShare', v => v + '%']];
  async function tspRead(file) {
    try {
      const text = /\.pdf$/i.test(file.name) || file.type === 'application/pdf' ? await TspImport.pdfToText(await file.arrayBuffer()) : await file.text();
      tspShow(text, file.name);
    } catch (e) { S.tsp = { error: 'Could not read that file: ' + e.message + '. Try "Paste statement text" instead.' }; render(); }
  }
  function tspShow(text, name) {
    const r = TspImport.parseTspStatement(text);
    S.tsp = { name, r, found: TSP_FIELDS.filter(f => r[f[0]] != null) };
    render();
  }
  function renderTspModal() {
    const el = $('#modal'); if (!el) return;
    const t = S.tsp; if (!t) { el.innerHTML = ''; return; }
    let body;
    if (t.paste) body = `<p class="muted">Copy the text of your statement (or your tsp.gov account summary) and paste it here.</p><textarea id="tspText" rows="12" style="width:100%"></textarea><div class="row" style="margin-top:12px;justify-content:flex-end"><button class="btn" data-act="tspClose">Cancel</button><button class="btn pri" data-act="tspParse">Read text</button></div>`;
    else if (t.error) body = `<p class="neg">${esc(t.error)}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-act="tspClose">Close</button></div>`;
    else if (!t.found.length) body = `<p class="amber">No TSP balances were recognized in ${esc(t.name || 'that text')}. Nothing was changed.</p><p class="muted">If it is a scanned image, the text can't be read. Try copying the numbers from tsp.gov with "Paste statement text".</p><div class="row" style="justify-content:flex-end"><button class="btn" data-act="tspClose">Close</button></div>`;
    else body = `<p class="muted">Found in ${esc(t.name || 'pasted text')}${t.r.asOf ? ` · statement through ${esc(t.r.asOf)}` : ''}. Untick anything you don't want, edit any value, then save.</p>
      ${t.r.notes.map(n => `<div class="note warn">${esc(n)}</div>`).join('')}
      <table><thead><tr><th></th><th>Field</th><th>Current</th><th>From statement</th></tr></thead><tbody>
      ${t.found.map(([k, l, path, f]) => `<tr><td><input type="checkbox" data-tspon="${k}" checked></td><td class="l">${l}</td><td class="muted">${esc(f(getP(S.profile, path)))}</td><td><input data-tspv="${k}" type="${k === 'allocation' ? 'text' : 'number'}" step="any" value="${esc(t.r[k])}" style="width:${k === 'allocation' ? 280 : 140}px"></td></tr>`).join('')}
      </tbody></table>${t.r.total != null ? `<p class="dim">Total account balance on statement: ${money(t.r.total, 1)}</p>` : ''}
      <div class="row" style="margin-top:12px;justify-content:flex-end"><button class="btn" data-act="tspClose">Cancel</button><button class="btn pri" data-act="tspApply">Save to my profile</button></div>`;
    el.innerHTML = `<div class="wiz"><div class="box"><b style="font-size:16px">Import TSP statement</b><div style="margin-top:14px">${body}</div></div></div>`;
  }
  document.addEventListener('change', e => { if (e.target.dataset.tspFile && e.target.files[0]) { tspRead(e.target.files[0]); e.target.value = ''; } });

  function renderWizard() {
    const w = $('#wiz'); if (!w) return;
    if (!S.wizOpen) { w.innerHTML = ''; return; } // guided setup is optional (Profile → Re-run guided assessment)
    const names = ['Personal', 'Military career', 'Financial baseline', 'Airline career'];
    w.innerHTML = `<div class="wiz"><div class="box"><div class="row" style="justify-content:space-between"><div><b style="font-size:16px">Initial assessment</b><div class="muted">Four short steps. Answers save automatically and can be edited later.</div></div><button class="btn sm" data-act="closeWiz">Close</button></div>
      <div class="steps">${names.map((n, k) => `<span class="${k === S.wizStep ? 'on' : k < S.wizStep ? 'done' : ''}">${k + 1}. ${n}</span>`).join('')}</div>
      ${assessForms(false, S.wizStep)}
      <div class="row" style="justify-content:space-between;margin-top:18px"><button class="btn" data-act="wizBack" ${S.wizStep ? '' : 'disabled'}>Back</button>${S.wizStep < 3 ? '<button class="btn pri" data-act="wizNext">Continue</button>' : '<button class="btn pri" data-act="wizDone">Build my projections</button>'}</div></div></div>`;
  }

  function data() {
    const lim = E.irsLimits(2026, 0);
    return `
      <h2>Backup and restore</h2>
      <div class="row"><button class="btn" data-act="exportAll">Export all data (JSON)</button><label class="btn">Import data (JSON)<input type="file" accept=".json" hidden data-act-file="importAll"></label><button class="btn" data-act="csv">Export comparison (CSV)</button><button class="btn" data-act="print">Comparison report (Print / PDF)</button></div>
      <p class="dim">Storage: ${{ indexeddb: 'IndexedDB', localStorage: 'localStorage (IndexedDB unavailable)', memory: '<b class="amber">this browser blocks storage here, so data lasts only for this session. Export a backup, or open the downloaded HTML file directly.</b>' }[Store.mode()]} on this device. Nothing is sent anywhere. Imports and resets always ask before replacing saved data.</p>
      <h2>Projection history <button class="btn sm" data-act="snap">Save snapshot of current projections</button></h2>
      <table><thead><tr><th>Saved</th><th>Scenario</th><th>Portfolio at retire</th><th>Portfolio + pension</th><th>After-tax income yr 1</th><th>Score</th><th></th></tr></thead><tbody>
      ${(S.profile.snapshots || []).map((x, k) => `<tr><td>${esc(x.at.slice(0, 16).replace('T', ' '))}</td><td class="l">${esc(x.name)}</td><td>${money(x.port)}</td><td>${money(x.wealth)}</td><td>${money(x.inc)}</td><td>${x.score}</td><td><button class="btn sm dng" data-act="delSnap" data-arg="${k}">Delete</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No snapshots yet.</td></tr>'}</tbody></table>
      <h2>Reset</h2><div class="row"><button class="btn dng" data-act="resetAssumptions">Reset assumptions to defaults</button><button class="btn dng" data-act="resetAll">Erase profile and start over</button><button class="btn dng" data-act="restoreDb">Restore airline database defaults</button></div>
      <h2>Methodology</h2>
      <details open><summary>Calculation modules</summary><div class="muted"><p><b>Military retirement</b>: BRS = 2.0% × years × High-3; High-3 = 2.5% × years × High-3 (average of the final 36 months of base pay); Final Pay = 2.5% × years × final base pay. Active-duty retired pay requires 20 years and starts at retirement. Reserve/Guard: retirement points ÷ 360 = equivalent years (1 point per active-duty day, so 365 per active year; inactive-duty points are capped at 130/yr by law; the 15 annual membership points are unpaid), requires 20 good years, starts at age 60 minus any early-retirement credit. Reserve High-3 uses pay at your final grade/YOS updated by pay-table raises until pay starts. BRS TSP: 1% automatic + 100% match on the first 3% + 50% on the next 2% (match from 2 to 26 YOS). Continuation Pay: multiple × monthly base, paid at the chosen YOS if you serve the commitment.</p>
      <p><b>Airline pay</b>: hourly rate (by seat, aircraft and longevity year) × annual credit hours, with first-year credit reduced for training. Pay scales grow by the CBA raise after 2026. Seniority starts at airline entry; captain seat begins after the upgrade years.</p>
      <p><b>Airline retirement</b>: employer contributions = non-elective % + match + additional % (+ profit sharing deposited to the plan) on eligible pay capped at 401(a)(17). Employee deferrals are capped by 402(g) (+ catch-up at 50+, enhanced 60-63), shared with any TSP deferrals in the same year. Employee base deferral + employer money is capped by 415(c); the excess goes to the airline's cash balance plan or is paid as taxable cash. Each dollar is counted once. Cash balance plan contributions are separate. Profit sharing is computed separately and is zero in the conservative case.</p>
      <p><b>Growth</b>: annual compounding; contributions earn half a year of return in the year made. Taxable brokerage gains are taxed at the LTCG rate when withdrawn; Roth withdrawals are tax-free; traditional withdrawals and pensions are ordinary income; Social Security uses provisional-income rules. Working years also pay FICA (6.2% up to the Social Security wage base, $184,500 in 2026, + 1.45% Medicare + 0.9% above $250K joint / $200K single). Under SECURE 2.0, 401(k) catch-ups go to Roth once the prior year's airline wages exceed $150,000.</p>
      <p><b>Retirement income</b>: withdrawals start at the full retirement age using the selected strategy, taken proportionally from all accounts. Pension value = present value of payments through age 90 at the scenario return. Today's dollars divide by cumulative inflation.</p></div></details>
      <details><summary>2026 IRS limits used (indexed forward by the limit-indexing assumption)</summary><table style="max-width:520px"><tbody>
        <tr><td>Elective deferral 402(g)</td><td>${money(lim.deferral, 1)}</td></tr><tr><td>Catch-up age 50+</td><td>${money(lim.catchup50, 1)}</td></tr><tr><td>Catch-up age 60-63 (SECURE 2.0)</td><td>${money(lim.catchup6063, 1)}</td></tr>
        <tr><td>Annual additions 415(c)</td><td>${money(lim.annualAdditions, 1)}</td></tr><tr><td>Compensation limit 401(a)(17)</td><td>${money(lim.compLimit, 1)}</td></tr><tr><td>IRA contribution</td><td>${money(lim.ira, 1)}</td></tr></tbody></table>
        <p class="dim">Not modeled: Roth catch-up requirement for high earners, IRA income phase-outs (backdoor Roth assumed), RMDs, survivor benefit plan, VA disability, state-specific pension exemptions beyond the toggle.</p></details>
      <details><summary>Limitations</summary><p class="muted">This is a planning estimate, not financial, tax or legal advice. Airline contracts change; verify each airline's figures against the current collective bargaining agreement and plan documents. Military pay, pension formulas and Social Security can change by law.</p></details>`;
  }
  // ---------- Quick compare: one-page early exit vs. 20-year comparison ----------
  function simplePaths() {
    const p = S.profile, m = p.military, prim = p.airline.primary;
    const early = { id: 'q-early', name: `Leave at ${m.sepYOS} YOS → ${prim}`, path: p.ui.guard ? 'guard' : (m.sepYOS >= 20 ? 'ad' : 'separate'), sepYOS: m.sepYOS, airline: prim };
    const pension = { id: 'q-20', name: `Retire at 20 → ${prim}`, path: 'ad', sepYOS: Math.max(20, m.yos), airline: prim };
    return { early, pension };
  }
  function simple() {
    const p = S.profile, m = p.military, a = p.airline, ui = p.ui;
    ui.qPath ??= 'early'; ui.qChart ??= 'wealth';
    const { early, pension } = simplePaths();
    const E1 = run(early), P1 = run(pension);
    const act = ui.qPath === 'early' ? E1 : P1, oth = ui.qPath === 'early' ? P1 : E1;
    const at = (s, age) => s.rows.find(r => r.age === age) || s.rows[s.rows.length - 1];
    const air65 = Math.min(a.retireAge, 65);
    const valAt = (s, age) => { const r = at(s, age); return dv(r.wealth, r.deflator); };
    const earnTo = (s, age) => { const r = at(s, age - 1); return dv(r.cumNet, r.deflator); };
    const dEarn = earnTo(act, air65) - earnTo(oth, air65);
    const penLife = s => s.rows.filter(r => r.age <= 90).reduce((x, r) => x + dv(r.pension + r.va, r.deflator), 0);
    const ePen = E1.pension, pPen = P1.pension;
    const adv = valAt(E1, air65) - valAt(P1, air65), base = Math.max(1, valAt(P1, air65));
    const rec = adv / base > 0.05 ? ['Leaving early comes out ahead', 'blue', `About ${money(adv)} more in portfolio + pension value at ${air65}, from earlier airline seniority.`]
      : adv / base < -0.05 ? ['Staying to 20 comes out ahead', 'pos', `About ${money(-adv)} more at ${air65}, from the pension${pPen.eligible ? ` (${money(pPen.monthlyAtStart)}/mo)` : ''} and its COLA.`]
      : ['Roughly even', 'amber', `Both paths land within ${money(Math.abs(adv))} at ${air65}. Quality of life, TRICARE and commitment terms should decide.`];
    const sepAge = p.personal.age + m.sepYOS - m.yos, age20 = p.personal.age + Math.max(20, m.yos) - m.yos;
    const capE = E1.summary.captainAge, capP = P1.summary.captainAge;
    // seniority cost: one more year in uniform before leaving
    const later = run({ ...early, id: 'q-later', sepYOS: m.sepYOS + 1, path: early.path === 'separate' && m.sepYOS + 1 >= 20 ? 'ad' : early.path });
    const yearCost = valAt(E1, air65) - valAt(later, air65);
    const pensionPV = (() => { const r = P1.rows.find(x => x.age === Math.ceil(age20)); return r ? dv(r.pensionPV, r.deflator) : 0; })();
    const rows = act.rows.filter(r => r.age <= 90), ages = rows.map(r => r.age);
    const metric = { wealth: r => r.wealth, portfolio: r => r.total, cash: r => r.gross - r.tax }[ui.qChart];
    const ser = (s, name, color, on) => ({ name: name + (on ? ' (selected)' : ''), color, dash: on ? null : '5 4', width: on ? 3 : 1.25, values: s.rows.filter(r => r.age <= 90).map(r => dv(metric(r), r.deflator)) });
    const kpi = (l, v, sub, cls = '') => `<div class="card kpic"><div class="l">${l}</div><div class="v ${cls}">${v}</div><div class="s">${sub}</div></div>`;
    const ms = [
      [sepAge, 'blue', `Age ${ageFmt(sepAge)} · leave active duty at ${m.sepYOS} YOS`, ui.guard ? 'Join the Guard/Reserve and start at the airline as a First Officer.' : 'Airline seniority number assigned; First Officer pay and company 401(k) contributions start.'],
      [capE, 'amber', `Age ${capE ?? '—'} · Captain upgrade (early path)`, `Left seat after ${a.upgradeYears} years. Captain pay through age ${air65}.`],
      [age20, 'violet', `Age ${ageFmt(age20)} · 20-year retirement`, `Immediate COLA pension of ${money(dv(pPen.monthlyAtStart, at(P1, Math.floor(age20)).deflator))}/mo + TRICARE. Airline seniority starts here on this path.`],
      [ePen.eligible && ePen.type === 'reserve' ? ePen.startAge : null, 'green', `Age ${ePen.startAge} · reserve pension starts`, `${money(dv(ePen.monthlyAtStart, at(E1, ePen.startAge).deflator))}/mo from Guard/Reserve service.`],
      [air65, 'red', `Age ${air65} · FAA Part 121 retirement`, 'Airline flying ends at 65.']
    ].filter(x => x[0] != null).sort((x, y) => x[0] - y[0]);
    return `<div class="quick">
      <div class="kgrid">
        ${kpi(`After-tax earnings to ${air65} · ${ui.qPath === 'early' ? 'leave early' : 'stay to 20'}`, money(earnTo(act, air65)), `<span class="${dEarn >= 0 ? 'pos' : 'neg'}">${dEarn >= 0 ? '+' : '−'}${money(Math.abs(dEarn))}</span> vs. ${ui.qPath === 'early' ? '20-year path' : 'leaving early'}`, 'pos')}
        ${kpi(`Lifetime pension + VA (to 90) · ${ui.qPath === 'early' ? 'leave early' : 'stay to 20'}`, money(penLife(act)), act.pension.eligible ? `${money(act.pension.monthlyAtStart)}/mo pension from age ${ageFmt(act.pension.startAge)}` : 'No military pension on this path', 'blue')}
        ${kpi(`Portfolio at ${air65} · ${ui.qPath === 'early' ? 'leave early' : 'stay to 20'}`, money(dv(at(act, air65).total, at(act, air65).deflator)), 'TSP, IRAs, brokerage, airline 401(k)', 'violet')}
        ${kpi('Recommendation', rec[0], rec[2], rec[1] + ' rec')}
      </div>
      <div class="qgrid">
        <div class="col">
          <div class="card"><h3>1. You today</h3>
            <div class="g2">${field('personal.age', 'Current age')}${field('military.yos', 'Years of service', { step: 0.5 })}</div>
            <div class="seg"><button data-act="qPath" data-arg="early" class="${ui.qPath === 'early' ? 'on' : ''}">Leave early<small>at ${m.sepYOS} YOS (age ${ageFmt(sepAge)})</small></button><button data-act="qPath" data-arg="pension" class="${ui.qPath === 'pension' ? 'on' : ''}">Stay to 20<small>pension at age ${ageFmt(age20)}</small></button></div>
            ${m.sepYOS >= 20 || m.yos >= 20 ? `<div class="note warn">Your exit is set to ${m.sepYOS} YOS, so "Leave early" also earns a pension. Move the slider below 20 to see the difference.</div>` : ''}
            ${ui.qPath === 'pension' ? `<div class="slider"><span>Retire from active duty at <b>${Math.max(20, m.yos)} YOS</b> (age ${ageFmt(age20)}) with an immediate pension, then join the airline.</span></div>` : ''}
            <label class="slider" ${ui.qPath === 'pension' ? 'hidden' : ''}><span>Leave active duty at <b>${m.sepYOS} YOS</b> (age ${ageFmt(sepAge)})</span><input type="range" min="${Math.ceil(m.yos * 2) / 2}" max="24" step="0.5" value="${m.sepYOS}" data-p="military.sepYOS" data-t="n"><span class="ticks"><i>${m.yos}</i><i>20 = pension</i><i>24</i></span></label>
            <label class="row" style="margin-top:8px"><input type="checkbox" data-p="ui.guard" data-t="b" ${ui.guard ? 'checked' : ''}> Join the Guard/Reserve after leaving</label>
            ${ui.guard ? `<div class="g2" style="margin-top:8px">${field('military.guardPointsPerYear', 'Points per year')}${field('military.guardEndYOS', 'Serve until total YOS')}</div>` : ''}
          </div>
          <div class="card"><h3>2. Savings & investments</h3>
            <div class="g2">${field('military.tspTrad', 'TSP Traditional', { suffix: '$' })}${field('military.tspRoth', 'TSP Roth', { suffix: '$' })}</div>
            <p class="dim" style="margin:-4px 0 10px">Other accounts: ${money(p.accounts.reduce((x, y) => x + (+y.balance || 0), 0))} <a href="#profile" data-act="go" data-arg="profile">edit</a></p>
            ${tspButton()}
            <div class="g2">${field('assumptions.customReturn', 'Expected return', { suffix: '%/yr' })}${field('assumptions.inflation', 'Inflation', { suffix: '%/yr' })}</div>
            <div class="g3">${field('military.tspPct', 'TSP contribution', { suffix: '% of base' })}${field('airline.employeePct', 'Airline 401(k)', { suffix: '% of pay' })}${field('airline.savePct', 'Extra saved', { suffix: '% airline pay' })}</div>
          </div>
          <div class="card"><h3>3. Military pay & retirement</h3>
            <div class="g2">${field('military.retirementSystem', 'Retirement plan', { options: [['BRS', 'BRS (2.0%/yr + match)'], ['HIGH3', 'High-3 (2.5%/yr)']] })}${field('military.basePay', 'Monthly base pay', { suffix: '$' })}
            ${field('military.specialPayMonthly', 'Flight pay (ACIP)', { suffix: '$/mo' })}${field('military.allowancesMonthly', 'BAH + BAS', { suffix: '$/mo, tax-free' })}
            ${field('military.bonusAnnual', 'Aviation bonus', { suffix: '$/yr' })}${field('military.bonusYears', 'Bonus years left')}
            ${field('military.vaMonthly', 'VA disability', { suffix: '$/mo, tax-free' })}${field('military.vaRating', 'VA rating', { options: [[0, 'None'], [10, '10%'], [20, '20%'], [30, '30%'], [40, '40%'], [50, '50%'], [60, '60%'], [70, '70%'], [80, '80%'], [90, '90%'], [100, '100%']] })}</div>
          </div>
          <div class="card"><h3>4. Airline</h3>
            <div class="g2">${field('airline.primary', 'Airline', { options: S.db.map(x => [x.id, x.name]) })}${field('airline.aircraft', 'Aircraft', { options: AirlineDB.AIRCRAFT })}
            <label class="f"><span>Credit hours per month</span><input type="number" step="1" data-p="airline.creditHoursMonthly" data-t="n" value="${Math.round(a.creditHours / 12)}"></label>${field('airline.upgradeYears', 'Years to Captain')}
            ${field('airline.profitScenario', 'Profit sharing', { options: [['conservative', 'None (conservative)'], ['historical', 'Historical average'], ['optimistic', 'Optimistic']] })}${field('airline.perDiemAnnual', 'Per diem', { suffix: '$/yr' })}</div>
            <p class="dim">Company 401(k): ${(() => { const al = S.db.find(x => x.id === a.primary); const pct = E.airlinePct(al.retirement.nonElective, new Date().getFullYear()); return pct ? `${pct}% of pay${al.retirement.cashBalancePct ? ` + ${al.retirement.cashBalancePct}% cash balance` : ''}` : '<span class="amber">not verified, enter it in the airline database</span>'; })()} · <a href="#airlines" data-act="go" data-arg="airlines">rates & sources</a></p>
          </div>
        </div>
        <div class="col">
          <div class="card"><div class="row" style="justify-content:space-between"><div><h3 style="margin:0">Career wealth trajectory</h3><span class="muted">Leave at ${m.sepYOS} YOS vs. stay to 20, both then flying for ${esc(airlineName(a.primary))} · ${dollarsLabel()}</span></div>
            <span class="pill">${[['wealth', 'Total wealth'], ['portfolio', 'Invested portfolio'], ['cash', 'Annual cash']].map(([k, l]) => `<button data-act="qChart" data-arg="${k}" class="${ui.qChart === k ? 'on' : ''}">${l}</button>`).join('')}</span></div>
            ${chartBox({ x: ages, series: [ser(E1, early.name, C.blue, ui.qPath === 'early'), ser(P1, pension.name, C.green, ui.qPath !== 'early')], yFmt: yM, tipX: x => `Age ${x}`, markers: [{ x: air65, label: 'FAA 65' }] }, 300)}
            <p class="dim" style="margin:6px 0 0">${{ wealth: 'Total wealth = invested portfolio + present value of remaining pension. Gross pay is not wealth until it is saved.', portfolio: 'All investment accounts, after withdrawals in retirement.', cash: 'Pay, pension, VA and Social Security after estimated taxes, each year.' }[ui.qChart]}</p>
            <div class="strip">${[['Leave active duty', `age ${ageFmt(sepAge)}`], ['Captain upgrade', capE ? `age ${capE}` : '—'], ['Years as Captain', capE ? `${Math.max(0, air65 - capE)} (vs ${capP ? Math.max(0, air65 - capP) : 0})` : '—'], ['FAA retirement', `age ${air65}`]].map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('')}</div>
          </div>
          <div class="card"><details><summary><b>How airline pay is calculated</b> <span class="muted">· ${ui.qPath === 'early' ? 'leave early' : 'stay to 20'} path, ${esc(airlineName(a.primary))} ${esc(a.aircraft)}</span></summary>
            <p class="muted" style="margin:8px 0">Pay = hourly rate for your seat and longevity year × credit hours. First year credits ${Math.round((S.db.find(x => x.id === a.primary)?.pay.firstYearHours ?? 1) * 100)}% of normal hours (training). Partial years are prorated. Rates are the 2026 table, raised ${S.db.find(x => x.id === a.primary)?.pay.cbaRaisePct}%/yr after 2026. Amounts are nominal. <a href="#airlines" data-act="go" data-arg="airlines">See or edit the rate table</a></p>
            <div class="tbl-scroll" style="max-height:320px"><table><thead><tr><th>Year</th><th>Age</th><th>Seat</th><th>Pay yr</th><th>$/hr</th><th>Credit hrs</th><th>Airline pay</th></tr></thead><tbody>
            ${act.rows.filter(r => r.airPay > 0).map(r => `<tr><td>${r.year}</td><td>${r.age}</td><td>${r.seat === 'Captain' ? 'CA' : 'FO'}</td><td>${r.payYear}</td><td>${r.hourly.toFixed(2)}</td><td>${Math.round(r.creditHrs)}</td><td>${money(r.airPay, 1)}</td></tr>`).join('')}
            </tbody></table></div></details></div>
          <div class="card"><h3>Key milestones</h3><div class="ms">${ms.map(([, c, t, d]) => `<div><i style="background:${C[c]}"></i><b>${t}</b><p>${d}</p></div>`).join('')}</div></div>
          <div class="g2">
            <div class="card"><h3 class="blue">Cost of one more year in uniform</h3><p class="muted">Leaving at ${m.sepYOS + 1} instead of ${m.sepYOS} YOS pushes airline seniority back a year, which means one fewer year at top Captain pay before 65.</p><div class="big ${yearCost >= 0 ? 'neg' : 'pos'}">${yearCost >= 0 ? '−' : '+'}${money(Math.abs(yearCost))}</div><small class="dim">change in wealth at ${air65}</small></div>
            <div class="card"><h3 class="pos">Value of the 20-year pension</h3><p class="muted">An immediate, inflation-adjusted pension starting at ${ageFmt(age20)}, plus TRICARE (not valued here).</p><div class="big pos">${money(pensionPV)}</div><small class="dim">present value of payments to 90 at ${run(pension).scenario.returnPct}%</small></div>
          </div>
        </div>
      </div>
      <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Year-by-year: ${esc((ui.qPath === 'early' ? early : pension).name)}</h3><button class="btn sm" data-act="qCsv">Export CSV</button></div>
        <div class="tbl-scroll" style="margin-top:8px"><table class="ledger"><thead><tr>${Q_COLS.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>
        ${act.rows.filter(r => r.age <= Math.max(air65, p.personal.retireAge) + 5).map(r => `<tr>${Q_COLS.map(([, f, raw], i) => `<td${i === 1 ? ' class="l"' : ''}>${raw ? esc(f(r)) : (f(r) ? money(dv(f(r), r.deflator)) : '<span class="dim">—</span>')}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div></div>
      <p class="dim">Estimates, not guarantees. Detailed airline-by-airline comparison, income, what-if and Monte Carlo are under Advanced.</p>
    </div>`;
  }
  const Q_COLS = [['Age', r => r.age, 1], ['Status', r => r.phase.join(' + ') + (r.seat ? (r.seat === 'Captain' ? ' Captain' : ' FO') : ''), 1], ['Mil. base pay', r => r.milBase], ['Flight pay, bonus', r => r.milPay - r.milBase + r.bonus + r.cp],
    ['BAH + BAS', r => r.milAllow], ['Airline pay', r => r.airPay + r.perDiem], ['Profit sharing', r => r.profitSharing + r.psToRetire], ['Pension + VA', r => r.pension + r.va], ['Taxes', r => r.tax], ['Withdrawals', r => r.withdrawal],
    ['Your savings', r => r.empContrib + r.personalContrib], ['Employer / gov.', r => r.employerContrib + r.govContrib + r.psToRetire], ['Portfolio', r => r.total]];

  const LEDGER_COLS = [['Age', r => r.age, 1], ['Year', r => r.year, 1], ['Status', r => r.phase.join(' + ') + (r.seat ? ' ' + (r.seat === 'Captain' ? 'CA' : 'FO') : ''), 1],
    ['Mil. base pay', r => r.milBase], ['Flight pay, bonus, CP', r => r.milPay - r.milBase + r.cp + r.bonus], ['BAH + BAS (tax-free)', r => r.milAllow], ['Guard/Reserve pay', r => r.guardPay], ['Airline pay', r => r.airPay], ['Profit sharing', r => r.profitSharing + r.psToRetire], ['Per diem', r => r.perDiem],
    ['Pension', r => r.pension], ['VA', r => r.va], ['Social Security', r => r.ss], ['Taxes (incl. FICA)', r => r.tax],
    ['Your contributions', r => r.empContrib + r.personalContrib], ['Employer / gov.', r => r.employerContrib + r.govContrib + r.psToRetire], ['Investment growth', r => r.growth],
    ['Withdrawals', r => r.withdrawal], ['Portfolio (end of yr)', r => r.total], ['Cum. after-tax income', r => r.cumNet]];
  function ledger() {
    const s = run(scById(activeId()));
    return `<div class="row" style="justify-content:space-between"><span class="muted">${esc(scById(activeId()).name)} · ${dollarsLabel()} · every row is one year of the projection</span><button class="btn sm" data-act="ledgerCsv">Export CSV</button></div>
      <div class="tbl-scroll" style="margin-top:10px"><table class="ledger"><thead><tr>${LEDGER_COLS.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>
      ${s.rows.map(r => `<tr class="${r.age === s.summary.retireAge ? 'cell-sel' : ''}">${LEDGER_COLS.map(([, f, raw]) => `<td${raw === 1 && f === LEDGER_COLS[2][1] ? ' class="l"' : ''}>${raw ? esc(f(r)) : (f(r) ? money(dv(f(r), r.deflator)) : '<span class="dim">—</span>')}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>`;
  }
  const VIEW_FN = { simple, ledger, dashboard, military, airlines, compare, scenarios, income, analysis, profile: profileView, data };

  // ---------- actions ----------
  function download(name, text, type = 'application/json') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  function readFile(input, cb) { const f = input.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { try { cb(JSON.parse(r.result)); } catch (e) { alert('Not a valid JSON file: ' + e.message); } input.value = ''; }; r.readAsText(f); }
  function validDb(d) { return Array.isArray(d) && d.every(a => a.id && a.retirement && Array.isArray(a.retirement.nonElective) && a.pay && a.pay.table && a.profitSharing); }
  document.addEventListener('change', e => {
    const k = e.target.dataset.actFile; if (!k) return;
    readFile(e.target, j => {
      if (k === 'importDb') { const d = j.airlines || j; if (!validDb(d)) return alert('That file is not an airline database.'); if (confirm('Replace your airline database with the imported one? Your edits will be overwritten.')) { S.db = d; save(); render(); toast('Airline database imported'); } }
      if (k === 'importAll') { if (!j.profile || !j.profile.personal) return alert('That file is not a planner backup.'); if (confirm('Replace your saved profile, scenarios and airline data with this backup?')) { S.profile = j.profile; if (j.airlines && validDb(j.airlines)) S.db = j.airlines; save(); render(); toast('Backup restored'); } }
    });
  });
  function csv() {
    const { res, base } = compareData(), rows = compareRows(res, base);
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [['Metric', ...res.map(x => airlineName(x.id)), 'Stay AD to 20'].map(q).join(',')];
    for (const [l, f] of rows) if (l !== 'hd') lines.push([l, ...res.map(x => { const v = f(x.s); return typeof v === 'number' ? Math.round(v) : v; }), (v => typeof v === 'number' ? Math.round(v) : v)(f(base))].map(q).join(','));
    lines.push(q(`Generated ${new Date().toISOString().slice(0, 10)}; ${dollarsLabel()}; profit sharing ${S.profile.airline.profitScenario}; estimates, not guarantees`));
    download('airline-retirement-comparison.csv', lines.join('\n'), 'text/csv');
  }
  const ACTIONS = {
    go: v => { S.view = v; location.hash = v; render(); window.scrollTo(0, 0); },
    dollars: v => { S.profile.assumptions.realDollars = v === '1'; save(); render(); },
    airSel: v => { S.airSel = v; render(); }, airAc: v => { S.airAc = v; render(); },
    addNec: () => { const a = S.db.find(x => x.id === S.airSel); const last = a.retirement.nonElective.at(-1) || { fromYear: 2026, pct: 0 }; a.retirement.nonElective.push({ fromYear: last.fromYear + 1, pct: last.pct }); save(); render(); },
    delNec: k => { const a = S.db.find(x => x.id === S.airSel); a.retirement.nonElective.splice(+k, 1); save(); render(); },
    markVerified: () => { S.db.find(x => x.id === S.airSel).lastVerified = new Date().toISOString().slice(0, 10); save(); render(); },
    restoreAirline: () => { if (!confirm('Restore this airline to the built-in defaults? Your edits to it will be lost.')) return; const i = S.db.findIndex(x => x.id === S.airSel); S.db[i] = clone(AirlineDB.AIRLINES.find(x => x.id === S.airSel)); save(); render(); },
    restoreDb: () => { if (confirm('Restore ALL airlines to built-in defaults? Your edits will be lost.')) { S.db = clone(AirlineDB.AIRLINES); save(); render(); } },
    exportDb: () => download('airline-benefits-db.json', JSON.stringify({ version: AirlineDB.AIRLINE_DB_VERSION, exported: new Date().toISOString(), airlines: S.db }, null, 2)),
    checkUpdate: async () => {
      const url = $('#updUrl').value.trim(); if (!url) return alert('Enter the URL of an airline database JSON file.');
      S.profile.ui.updateUrl = url; save();
      if (!navigator.onLine) return alert('You appear to be offline. The calculator keeps working with your local data.');
      try {
        const j = await (await fetch(url, { cache: 'no-store' })).json(); const d = j.airlines || j;
        if (!validDb(d)) return alert('The file at that URL is not an airline database.');
        const diff = d.map(a => { const o = S.db.find(x => x.id === a.id); return `${a.id}: verified ${o ? o.lastVerified : 'new'} → ${a.lastVerified}`; }).join('\n');
        if (confirm(`Update found:\n${diff}\n\nReplace your local airline database? Your manual edits will be overwritten.`)) { S.db = d; save(); render(); toast('Airline database updated'); }
      } catch (e) { alert('Update failed: ' + e.message + '\nYour local data is unchanged.'); }
    },
    cmpMode: v => { S.profile.compare.mode = v; save(); render(); },
    qPath: v => { S.profile.ui.qPath = v; save(); render(); },
    qChart: v => { S.profile.ui.qChart = v; save(); render(); },
    qCsv: () => {
      const { early, pension } = simplePaths(), s = run(S.profile.ui.qPath === 'pension' ? pension : early), q = v => `"${String(v).replace(/"/g, '""')}"`;
      download('year-by-year.csv', [Q_COLS.map(c => q(c[0])).join(','), ...s.rows.map(r => Q_COLS.map(([, f, raw]) => q(raw ? f(r) : Math.round(dv(f(r), r.deflator)))).join(','))].join('\n'), 'text/csv');
    },
    ledgerCsv: () => {
      const s = run(scById(activeId())), q = v => `"${String(v).replace(/"/g, '""')}"`;
      const lines = [LEDGER_COLS.map(c => q(c[0])).join(','), ...s.rows.map(r => LEDGER_COLS.map(([, f, raw]) => q(raw ? f(r) : Math.round(dv(f(r), r.deflator)))).join(','))];
      download('year-by-year.csv', lines.join('\n'), 'text/csv');
    },
    csv, print: () => { S.view = 'compare'; render(); setTimeout(() => window.print(), 300); },
    activate: id => { S.profile.ui.active = id; save(); S.view = 'dashboard'; render(); },
    dup: id => { const sc = clone(scById(id)); sc.id = 'u' + Date.now(); sc.name = sc.name + ' (copy)'; delete sc.builtin; S.profile.scenarios.push(sc); S.editScenario = sc.id; save(); render(); },
    newSc: () => { const sc = { id: 'u' + Date.now(), name: 'My scenario', path: 'separate', sepYOS: S.profile.military.sepYOS, airline: S.profile.airline.primary }; S.profile.scenarios.push(sc); S.editScenario = sc.id; save(); render(); },
    editSc: id => { S.editScenario = id; render(); }, closeEdit: () => { S.editScenario = null; render(); },
    delSc: id => { if (!confirm('Delete this scenario?')) return; S.profile.scenarios = S.profile.scenarios.filter(s => s.id !== id); save(); render(); },
    wiPreset: v => { const [k, val] = v.split('|'); S.profile.ui.whatif = { key: k, val: +val }; save(); render(); },
    runMC: () => { const sc = scById(activeId()); S.mc = { key: JSON.stringify([sc, S.profile]), res: E.monteCarlo(S.profile, sc, S.db, { runs: 500, vol: +S.profile.assumptions.mcVol || 15 }) }; render(); },
    addAcct: () => { S.profile.accounts.push({ id: 'a' + Date.now(), name: 'New account', type: 'taxable', balance: 0, monthly: 0, contribGrowth: 0, returnPct: '' }); save(); render(); },
    delAcct: k => { if (!confirm('Remove this account?')) return; S.profile.accounts.splice(+k, 1); save(); render(); },
    exportAll: () => download(`planner-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'mil-airline-planner', exported: new Date().toISOString(), profile: S.profile, airlines: S.db }, null, 2)),
    snap: () => { const sc = scById(activeId()), m = scenarioMetrics(run(sc)); S.profile.snapshots.push({ at: new Date().toISOString(), name: sc.name + (real() ? " (today's $)" : ''), ...m }); save(); render(); toast('Snapshot saved'); },
    delSnap: k => { if (confirm('Delete this snapshot?')) { S.profile.snapshots.splice(+k, 1); save(); render(); } },
    resetAssumptions: () => { if (confirm('Reset investment, inflation and withdrawal assumptions to defaults? Your profile, balances and scenarios are kept.')) { S.profile.assumptions = D.defaultProfile().assumptions; save(); render(); } },
    resetAll: () => { if (confirm('Erase your entire saved profile and scenarios? Export a backup first if you want to keep them.') && confirm('This cannot be undone. Erase now?')) { S.profile = D.defaultProfile(); S.profile.ui = {}; S.wizStep = 0; save(); render(); } },
    wizard: () => { S.wizOpen = true; S.wizStep = 0; render(); },
    closeWiz: () => { S.wizOpen = false; render(); },
    wizBack: () => { S.wizStep = Math.max(0, S.wizStep - 1); render(); },
    wizNext: () => { S.wizStep++; render(); $('.wiz').scrollTo(0, 0); },
    tspPaste: () => { S.tsp = { paste: true }; render(); },
    tspParse: () => tspShow($('#tspText').value, ''),
    tspClose: () => { S.tsp = null; render(); },
    tspApply: () => {
      let n = 0;
      for (const [k, , path] of S.tsp.found) {
        if (!document.querySelector(`[data-tspon="${k}"]`).checked) continue;
        const v = document.querySelector(`[data-tspv="${k}"]`).value;
        setP(S.profile, path, k === 'allocation' ? v : +v); n++;
      }
      S.tsp = null; save(); render(); toast(`${n} TSP value${n === 1 ? '' : 's'} saved`);
    },
    wizDone: () => { S.profile.onboarded = true; S.profile.createdAt ??= new Date().toISOString(); S.wizOpen = false; S.profile.compare = null; S.view = 'simple'; save(); render(); toast('Profile saved on this device'); }
  };

  // ---------- boot ----------
  async function boot() {
    let p = await Store.get('profile'), db = await Store.get('airlines');
    const fresh = D.defaultProfile();
    if (p) { // fill fields added in later versions without touching saved values
      const fill = (dst, src) => { for (const k in src) { if (dst[k] === undefined) dst[k] = clone(src[k]); else if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])) fill(dst[k], src[k]); } };
      fill(p, fresh);
    }
    S.profile = p || fresh; S.profile.ui ??= {};
    S.db = validDb(db) ? db : clone(AirlineDB.AIRLINES);
    // airlines added to the built-in DB after the user's copy was saved
    for (const a of AirlineDB.AIRLINES) if (!S.db.find(x => x.id === a.id)) S.db.push(clone(a));
    if (!p) await Store.set('airlines', S.db);
    const dbv = await Store.get('airlinesVersion');
    if (db && dbv !== AirlineDB.AIRLINE_DB_VERSION) setTimeout(async () => {
      if (confirm('Updated airline pay tables are available (2026 Delta/United contract rates, corrected year-by-year steps).\n\nReplace the pay tables in your saved airline database? Your contribution rates and other edits stay as they are.')) {
        for (const a of S.db) { const b = AirlineDB.AIRLINES.find(x => x.id === a.id); if (b) a.pay = clone(b.pay); }
        S.cache.clear(); save(); render(); toast('Pay tables updated');
      }
      Store.set('airlinesVersion', AirlineDB.AIRLINE_DB_VERSION);
    }, 300);
    else Store.set('airlinesVersion', AirlineDB.AIRLINE_DB_VERSION);
    const h = location.hash.slice(1); if (VIEW_FN[h]) S.view = h;
    render();
    window.addEventListener('resize', () => { clearTimeout(S.rt); S.rt = setTimeout(render, 200); });
  }
  boot();
})();
