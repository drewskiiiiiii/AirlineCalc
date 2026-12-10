/* Calculation engine. Pure functions, no DOM. Runs in the browser (window.Engine) and in Node (tests).
 *
 * METHODOLOGY
 * - Annual time step, one row per age from the current age to 95.
 * - Growth: end = start*(1+r) + contributions*(1+r/2)  (contributions arrive evenly through the year).
 * - All amounts are NOMINAL. "Today's dollars" = nominal / (1+inflation)^(years from now).
 * - IRS limits start from 2026 values and are indexed by the inflation assumption, rounded down like the IRS does.
 * - Partial years are supported (e.g. separating at 16.5 YOS splits that year between military and airline).
 * - Taxes are estimates: federal brackets (2026, indexed), flat state rate, flat long-term capital gains rate,
 *   standard Social Security provisional-income rules. No AMT, credits, NIIT, RMDs or early-withdrawal penalties.
 */
(function (root) {
  // 2026 values: IRS Notice 2025-67 / IR-2025-111; SSA 2026 wage base; Rev. Proc. 2025-32 brackets (incl. OBBBA).
  const IRS_2026 = { deferral: 24500, catchup50: 8000, catchup6063: 11250, annualAdditions: 72000, compLimit: 360000, ira: 7500, iraCatchup: 1100, rothCatchupWage: 150000, ssWageBase: 184500 };
  const FED_2026 = {
    mfj: { std: 32200, br: [[24800, .10], [100800, .12], [211400, .22], [403550, .24], [512450, .32], [768700, .35], [Infinity, .37]] },
    single: { std: 16100, br: [[12400, .10], [50400, .12], [105700, .22], [201775, .24], [256225, .32], [640600, .35], [Infinity, .37]] }
  };
  const BASE_YEAR = 2026;
  const RETURN_PRESETS = { conservative: 5, moderate: 7, aggressive: 9 };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const idx = (pct, years) => Math.pow(1 + pct / 100, Math.max(0, years));

  function irsLimits(year, indexPct) {
    const f = idx(indexPct, year - BASE_YEAR);
    const r = (v, step) => Math.floor(v * f / step) * step;
    return { deferral: r(IRS_2026.deferral, 500), catchup50: r(IRS_2026.catchup50, 500), catchup6063: r(IRS_2026.catchup6063, 500),
      annualAdditions: r(IRS_2026.annualAdditions, 1000), compLimit: r(IRS_2026.compLimit, 5000), ira: r(IRS_2026.ira, 500),
      iraCatchup: r(IRS_2026.iraCatchup, 100), rothCatchupWage: r(IRS_2026.rothCatchupWage, 1000), ssWageBase: r(IRS_2026.ssWageBase, 300) };
  }
  function catchUp(age, lim) { return age >= 60 && age <= 63 ? lim.catchup6063 : age >= 50 ? lim.catchup50 : 0; }

  function bracketTax(income, br) {
    let tax = 0, prev = 0;
    for (const [top, rate] of br) { if (income <= prev) break; tax += (Math.min(income, top) - prev) * rate; prev = top; }
    return tax;
  }
  /* Federal tax on ordinary income + long-term gains (gains taxed at flat ltcgRate). */
  function federalTax(ordinary, ltcg, filing, year, inflPct, ltcgRate) {
    const t = FED_2026[filing] || FED_2026.mfj, f = idx(inflPct, year - BASE_YEAR);
    const taxable = Math.max(0, ordinary - t.std * f);
    return bracketTax(taxable, t.br.map(([top, r]) => [top * f, r])) + Math.max(0, ltcg) * ltcgRate / 100;
  }
  /* Employee FICA: 6.2% Social Security up to the wage base + 1.45% Medicare + 0.9% additional Medicare (thresholds not indexed). */
  function ficaTax(wages, filing, lim) {
    return 0.062 * Math.min(wages, lim.ssWageBase) + 0.0145 * wages + 0.009 * Math.max(0, wages - (filing === 'single' ? 200000 : 250000));
  }
  function marginalRate(ordinary, filing, year, inflPct) {
    const t = FED_2026[filing] || FED_2026.mfj, f = idx(inflPct, year - BASE_YEAR);
    const x = ordinary - t.std * f; if (x <= 0) return 0;
    for (const [top, r] of t.br) if (x <= top * f) return r;
    return .37;
  }
  /* Taxable portion of Social Security (thresholds are fixed by law, not indexed). */
  function ssTaxable(ss, otherIncome, filing) {
    const [b1, b2] = filing === 'single' ? [25000, 34000] : [32000, 44000];
    const prov = otherIncome + ss / 2;
    if (prov <= b1) return 0;
    if (prov <= b2) return Math.min(0.5 * ss, 0.5 * (prov - b1));
    return Math.min(0.85 * ss, 0.85 * (prov - b2) + Math.min(0.5 * ss, 0.5 * (b2 - b1)));
  }
  /* Benefit multiplier vs. full retirement age 67. */
  function ssClaimFactor(age) {
    if (age >= 67) return 1 + 0.08 * Math.min(age - 67, 3);
    const m = (67 - Math.max(62, age)) * 12;
    return 1 - Math.min(m, 36) * (5 / 9 / 100) - Math.max(0, m - 36) * (5 / 12 / 100);
  }

  /* Military retired pay. Returns {type, monthlyAtStart (nominal), startAge, multiplierPct, high3Monthly, eligible, note} */
  function militaryPension(p, sc, basePayAt) {
    const m = p.military, sys = m.retirementSystem;
    const multFor = s => (s === 'BRS' ? 2.0 : 2.5);
    const ageAtYos = y => p.personal.age + (y - m.yos);
    const sepYOS = sc.sepYOS;
    const avgLast36 = yosEnd => (basePayAt(yosEnd - 0.5) + basePayAt(yosEnd - 1.5) + basePayAt(yosEnd - 2.5)) / 3;

    if (sys === 'CUSTOM' || sc.path === 'custom') {
      const amt = Number(sc.customPensionMonthly ?? m.customPensionMonthly) || 0;
      const start = Number(sc.customPensionStartAge ?? m.customPensionStartAge) || 60;
      const yearsOut = start - p.personal.age;
      return { type: 'custom', eligible: amt > 0, monthlyAtStart: amt * idx(p.assumptions.inflation, yearsOut), startAge: start,
        note: 'User-entered estimate (today\'s dollars, inflated to start).' };
    }
    if ((sc.path === 'ad' || sc.path === 'agr') && sepYOS >= 20) {
      const mult = multFor(sys), yrs = sepYOS;
      const basis = sys === 'FINAL' ? basePayAt(sepYOS - 0.5) : avgLast36(sepYOS);
      const pct = Math.min(mult * yrs, 100);
      return { type: sc.path === 'agr' ? 'agr' : 'active', eligible: true, multiplierPct: pct, high3Monthly: basis,
        monthlyAtStart: basis * pct / 100, startAge: ageAtYos(sepYOS), yearsCredited: yrs,
        note: `${mult}% x ${yrs.toFixed(1)} yrs x ${sys === 'FINAL' ? 'final' : 'High-3'} base pay; payable immediately on retirement.` };
    }
    if (sc.path === 'guard') {
      const guardYears = Math.max(0, sc.guardEndYOS - sepYOS);
      const goodYears = sepYOS + guardYears;
      const points = sepYOS * 365 + guardYears * sc.guardPointsPerYear; // 10 USC 12733: 1 point per active-duty day
      const eqYears = points / 360;
      const startAge = 60 - (sc.guardEarlyCreditYears || 0);
      if (goodYears < 20) return { type: 'reserve', eligible: false, monthlyAtStart: 0, startAge, points, goodYears,
        note: `Only ${goodYears.toFixed(1)} qualifying years - 20 required for reserve retirement.` };
      // High-3 at commencement: pay at final grade/YOS, updated by annual pay-table raises until pay starts.
      const lastAge = ageAtYos(goodYears);
      const basis = avgLast36(goodYears) * idx(m.payRaise, startAge - lastAge);
      const mult = multFor(sys), pct = mult * eqYears;
      return { type: 'reserve', eligible: true, multiplierPct: pct, high3Monthly: basis, monthlyAtStart: basis * pct / 100,
        startAge, points, goodYears, yearsCredited: eqYears,
        note: `${mult}% x ${points.toFixed(0)} points / 360 (${eqYears.toFixed(2)} equiv. yrs) x High-3; payable at age ${startAge} (gray area until then). Gray-area longevity raises are not modeled, so this may understate.` };
    }
    return { type: 'none', eligible: false, monthlyAtStart: 0, startAge: null,
      note: `Separating at ${sepYOS} YOS: no active-duty pension (20 years required). TSP balance is kept.` };
  }

  /* Resolve a scenario against the profile -> concrete settings. */
  function resolve(p, sc) {
    const a = p.airline, m = p.military;
    const r = {
      ...sc,
      sepYOS: Number(sc.sepYOS ?? m.sepYOS),
      airline: sc.airline === undefined ? a.primary : sc.airline,
      aircraft: sc.aircraft || a.aircraft,
      upgradeYears: Number(sc.upgradeYears ?? a.upgradeYears),
      airlineRetireAge: Number(sc.airlineRetireAge ?? a.retireAge),
      retireAge: Number(sc.retireAge ?? p.personal.retireAge),
      entryDelay: Number(sc.entryDelay ?? a.entryDelay ?? 0),
      creditHours: Number(sc.creditHours ?? a.creditHours),
      employeePct: Number(sc.employeePct ?? a.employeePct),
      profitScenario: sc.profitScenario || a.profitScenario,
      customProfitPct: Number(sc.customProfitPct ?? a.customProfitPct ?? 0),
      returnScenario: sc.returnScenario || p.assumptions.returnScenario,
      customReturn: Number(sc.customReturn ?? p.assumptions.customReturn ?? 7),
      guardPointsPerYear: Number(sc.guardPointsPerYear ?? m.guardPointsPerYear ?? 75),
      guardEndYOS: Number(sc.guardEndYOS ?? m.guardEndYOS ?? 22),
      guardEarlyCreditYears: Number(sc.guardEarlyCreditYears ?? 0),
      inflation: Number(sc.inflation ?? p.assumptions.inflation)
    };
    if (r.path === 'ad' || r.path === 'agr') r.airline = sc.airline || null;
    r.returnPct = r.returnScenario === 'custom' ? r.customReturn : (p.assumptions[r.returnScenario] ?? RETURN_PRESETS[r.returnScenario]);
    return r;
  }

  function airlinePct(rows, year) {
    let pct = 0; for (const s of (rows || []).slice().sort((x, y) => x.fromYear - y.fromYear)) if (year >= s.fromYear) pct = s.pct;
    return pct;
  }
  function profitPct(al, sc) {
    if (sc.profitScenario === 'custom') return sc.customProfitPct;
    return Number(al.profitSharing[sc.profitScenario] ?? 0);
  }
  function hourlyRate(al, aircraft, seat, longevity, year) {
    const t = al.pay.table[aircraft] || al.pay.table['737'] || Object.values(al.pay.table)[0];
    return t[seat][clamp(longevity, 0, 11)] * idx(al.pay.cbaRaisePct, year - BASE_YEAR);
  }

  const ACCT = ['tspTrad', 'tspRoth', 'rothIra', 'tradIra', 'taxable', 'airTrad', 'airRoth', 'cashBalance', 'otherTrad', 'otherRoth', 'cash'];
  const ACCT_LABEL = { tspTrad: 'TSP (Traditional)', tspRoth: 'TSP (Roth)', rothIra: 'Roth IRA', tradIra: 'Traditional IRA', taxable: 'Taxable brokerage',
    airTrad: 'Airline 401(k) (Trad)', airRoth: 'Airline 401(k) (Roth)', cashBalance: 'Airline cash balance / MBCBP', otherTrad: 'Other (pre-tax)', otherRoth: 'Other (Roth)', cash: 'Cash savings' };
  const TAX_KIND = { tspTrad: 'trad', tradIra: 'trad', airTrad: 'trad', cashBalance: 'trad', otherTrad: 'trad', tspRoth: 'roth', rothIra: 'roth', airRoth: 'roth', otherRoth: 'roth', taxable: 'taxable', cash: 'cash' };
  const TYPE_TO_ACCT = { roth_ira: 'rothIra', trad_ira: 'tradIra', taxable: 'taxable', other_trad: 'otherTrad', other_roth: 'otherRoth', cash: 'cash' };

  /* Main projection. opts.returns: optional array of per-year return % (Monte Carlo). */
  function simulate(p, scIn, db, opts = {}) {
    const sc = resolve(p, scIn);
    const A = p.assumptions, M = p.military, P = p.personal;
    const infl = sc.inflation, filing = P.marital === 'married' ? 'mfj' : 'single';
    const age0 = P.age, year0 = opts.startYear || new Date().getFullYear();
    const al = sc.airline ? db.find(x => x.id === sc.airline) : null;
    const sepAge = age0 + (sc.sepYOS - M.yos);
    const airStart = sepAge + sc.entryDelay;
    const airEnd = Math.min(sc.airlineRetireAge, sc.retireAge);
    const growth = (M.payRaise || 0) + (M.longevityGrowth || 0);
    const basePayAt = yos => M.basePay * idx(growth, yos - M.yos); // monthly base pay at a given YOS
    const pension = militaryPension(p, sc, basePayAt);

    const bal = Object.fromEntries(ACCT.map(k => [k, 0]));
    bal.tspTrad = +M.tspTrad || 0; bal.tspRoth = +M.tspRoth || 0;
    const acctRet = {}, monthly = {}, cgrow = {};
    for (const ac of p.accounts || []) {
      const k = TYPE_TO_ACCT[ac.type] || 'taxable';
      bal[k] += +ac.balance || 0;
      monthly[k] = (monthly[k] || 0) + (+ac.monthly || 0);
      cgrow[k] = +ac.contribGrowth || 0;
      if (ac.returnPct !== '' && ac.returnPct != null && !isNaN(+ac.returnPct)) acctRet[k] = +ac.returnPct;
    }
    if (acctRet.cash == null) acctRet.cash = A.cashReturn ?? 3;
    let taxableBasis = bal.taxable;
    const rows = [];
    rows.initialTotal = ACCT.reduce((s, k) => s + bal[k], 0);
    let cumGross = 0, cumNet = 0, cumPension = 0, retireWithdrawal = null, depletedAge = null, employerUnvested = 0, airService = 0;
    let pensionPay = 0, prevAirPay = 0;

    for (let age = age0; age <= 95; age++) {
      const t = age - age0, year = year0 + t, lim = irsLimits(year, A.limitIndexing ?? infl);
      const yos = M.yos + t;
      const R = opts.returns ? opts.returns[t] : (sc.returnPct);
      const retired = age >= sc.retireAge;
      const row = { age, year, yos: null, milBase: 0, bonus: 0, va: 0, vaOffset: 0, perDiem: 0, airSave: 0, phase: [], seat: null, milPay: 0, milAllow: 0, cp: 0, guardPay: 0, airPay: 0, profitSharing: 0, spillCash: 0,
        empContrib: 0, govContrib: 0, employerContrib: 0, psToRetire: 0, personalContrib: 0, growth: 0, pension: 0, ss: 0, withdrawal: 0, tax: 0 };
      const add = (k, v, kind) => { bal[k] += v; if (kind) row[kind] += v; };
      const contrib = {}; // account -> contributions this year (for mid-year growth)
      const put = (k, v) => { contrib[k] = (contrib[k] || 0) + v; };
      let tspDeferral = 0, tradDeferrals = 0;

      // --- Military active duty (fraction of year before separation) ---
      const milFrac = clamp(sc.sepYOS - yos, 0, 1);
      if (milFrac > 0 && !retired) {
        row.phase.push(sc.path === 'agr' && yos >= (M.agrStartYOS ?? M.yos) ? 'AGR' : 'Active duty'); row.yos = yos;
        const base = basePayAt(yos + 0.5) * 12 * milFrac;
        row.milBase = base; // FICA applies to basic pay only
        row.milPay = base + (M.specialPayMonthly || 0) * 12 * milFrac * idx(M.payRaise, t);
        row.milAllow = (M.allowancesMonthly || 0) * 12 * milFrac * idx(M.payRaise, t);
        const emp = Math.min(base * (M.tspPct || 0) / 100, lim.deferral + catchUp(age, lim));
        tspDeferral = emp;
        const rothShare = (M.tspRothShare || 0) / 100;
        put('tspRoth', emp * rothShare); put('tspTrad', emp * (1 - rothShare)); tradDeferrals += emp * (1 - rothShare);
        row.empContrib += emp;
        if (M.retirementSystem === 'BRS') {
          const auto = base * 0.01;
          const e = M.tspPct || 0;
          const match = (yos >= 2 && yos < 26) ? base * (Math.min(e, 3) + 0.5 * clamp(e - 3, 0, 2)) / 100 : 0;
          put('tspTrad', auto + match); row.govContrib += auto + match;
          if (M.cp && M.cp.enabled && Math.floor(yos) === Math.floor(M.cp.atYOS) && sc.sepYOS >= M.cp.atYOS + (M.cp.commitYears || 3)) {
            row.cp = basePayAt(yos) * (M.cp.multiple || 0);
          }
        }
        if (M.bonusAnnual > 0 && t < (M.bonusYears || 0)) { // aviation bonus (AvB) contract, paid only while on active duty
          row.bonus = M.bonusAnnual * milFrac;
        }
      }
      // --- Guard / Reserve participation ---
      if (sc.path === 'guard' && yos >= sc.sepYOS && yos < sc.guardEndYOS && !retired) {
        const f = clamp(sc.guardEndYOS - yos, 0, 1) * clamp(yos + 1 - sc.sepYOS, 0, 1);
        row.phase.push('Guard/Reserve');
        // A drill/AT point pays roughly one day of base pay. shortcut: no reserve TSP contributions modeled.
        row.guardPay = Math.max(0, sc.guardPointsPerYear - 15) * f * basePayAt(Math.min(yos, sc.guardEndYOS)) / 30; // 15 membership points are unpaid
      }
      // --- Airline ---
      const airFrac = al ? clamp(Math.min(airEnd, age + 1) - Math.max(airStart, age), 0, 1) : 0;
      if (airFrac > 0) {
        row.phase.push(al.id);
        const seat = airService >= sc.upgradeYears ? 'ca' : 'fo';
        row.seat = seat === 'ca' ? 'Captain' : 'First Officer';
        const longevity = Math.floor(airService);
        const hours = sc.creditHours * (airService < 1 ? (al.pay.firstYearHours ?? 1) : 1);
        row.airPay = hourlyRate(al, sc.aircraft, seat, longevity, year) * hours * airFrac;
        row.hourly = hourlyRate(al, sc.aircraft, seat, longevity, year);
        row.payYear = Math.min(longevity, 11) + 1; row.creditHrs = hours * airFrac;
        row.perDiem = (p.airline.perDiemAnnual || 0) * idx(infl, t) * airFrac; // non-taxable under an accountable plan; not plan compensation
        row.airSave = row.airPay * (p.airline.savePct || 0) / 100; // extra saving into the taxable brokerage beyond the 401(k)
        if (row.airSave > 0) { put('taxable', row.airSave); taxableBasis += row.airSave; row.personalContrib += row.airSave; }
        const ps = row.airPay * profitPct(al, sc) / 100;
        const rr = al.retirement;
        const psRet = ps * (rr.profitSharingToRetirementPct || 0) / 100;
        row.profitSharing = ps - psRet;
        const elig = Math.min(row.airPay + (rr.eligibleIncludesProfitSharing ? ps : 0), lim.compLimit); // 401(a)(17) is an annual cap, not prorated
        const nec = elig * airlinePct(rr.nonElective, year) / 100;
        const match = elig * Math.min(sc.employeePct, rr.matchCapPct || 0) * (rr.matchRatePct || 0) / 10000;
        const extra = elig * (rr.additionalPct || 0) / 100;
        const cb = elig * (rr.cashBalancePct || 0) / 100;
        const cu = catchUp(age, lim);
        const room = Math.max(0, lim.deferral + cu - tspDeferral);
        const emp = Math.min(row.airPay * sc.employeePct / 100, room);
        const empBase = Math.min(emp, Math.max(0, lim.deferral - tspDeferral)); // catch-up is outside 415(c)
        const employer = nec + match + extra + psRet;
        const roomAA = Math.max(0, lim.annualAdditions - empBase);
        const toPlan = Math.min(employer, roomAA), spill = employer - toPlan;
        const rs = (p.airline.rothShare || 0) / 100;
        // SECURE 2.0: catch-ups must be Roth if last year's FICA wages from this employer exceeded the threshold
        const catchupAmt = emp - empBase, rothCU = prevAirPay > lim.rothCatchupWage ? catchupAmt : catchupAmt * rs;
        const empRoth = empBase * rs + rothCU, empTrad = emp - empRoth;
        put('airRoth', empRoth); put('airTrad', empTrad + toPlan); tradDeferrals += empTrad;
        put('cashBalance', cb + (rr.spill === 'cashBalance' ? spill : 0));
        if (rr.spill !== 'cashBalance') row.spillCash = spill;
        row.empContrib += emp; row.employerContrib += toPlan + cb + (rr.spill === 'cashBalance' ? spill : 0) - psRet; row.psToRetire = psRet;
        row.limitHit = spill > 0; row.spill = spill;
        employerUnvested += toPlan + cb;
        airService += airFrac;
        if (rr.vestingYears && airService >= rr.vestingYears) employerUnvested = 0;
      } else if (al && age >= airEnd && employerUnvested > 0 && (al.retirement.vestingYears || 0) > airService) {
        bal.airTrad = Math.max(0, bal.airTrad - employerUnvested); employerUnvested = 0; // forfeiture
      }
      if (!row.phase.length) row.phase.push(retired ? 'Retired' : pension.eligible && age >= pension.startAge ? 'Mil. retired' : age >= sepAge ? 'Separated' : 'Active duty');

      // --- Personal savings (until retirement) ---
      if (!retired) for (const k of Object.keys(monthly)) {
        let c = monthly[k] * 12 * idx(cgrow[k] || 0, t);
        if (k === 'rothIra' || k === 'tradIra') c = Math.min(c, lim.ira + (age >= 50 ? lim.iraCatchup : 0)); // backdoor Roth assumed for high earners
        put(k, c); row.personalContrib += c; if (k === 'tradIra' || k === 'otherTrad') tradDeferrals += 0; // assume non-deductible at pilot incomes
        if (k === 'taxable') taxableBasis += c;
      }

      // --- Pension & Social Security ---
      if (pension.eligible && age >= pension.startAge) {
        pensionPay = pensionPay ? pensionPay * (1 + (A.colaPct ?? infl) / 100) : pension.monthlyAtStart * 12;
        row.pension = pensionPay * (age === Math.floor(pension.startAge) ? 1 - (pension.startAge % 1) : 1);
      }
      // VA disability: tax-free, COLA'd, from separation. Below a 50% rating there is no concurrent receipt (CRDP),
      // so retired pay is waived dollar-for-dollar for the VA amount.
      if (M.vaMonthly > 0 && age + 1 > sepAge) {
        row.va = M.vaMonthly * 12 * idx(infl, t) * clamp(age + 1 - sepAge, 0, 1);
        if ((+M.vaRating || 0) < 50 && row.pension > 0) { row.vaOffset = Math.min(row.pension, row.va); row.pension -= row.vaOffset; }
      }
      if (age >= P.ssClaimAge) row.ss = (P.ssBenefitMonthly || 0) * 12 * ssClaimFactor(P.ssClaimAge) * idx(infl, t);

      // --- Taxes on working-year income ---
      const earnedOrd = row.milPay + row.cp + row.bonus + row.guardPay + row.airPay + row.profitSharing + row.spillCash - tradDeferrals;
      const stateBase = earnedOrd + (A.statePensionExempt ? 0 : row.pension);

      // --- Retirement withdrawals ---
      const invest = () => ACCT.reduce((s, k) => s + bal[k], 0);
      if (retired) {
        const tot = invest();
        const wr = A.withdrawalRate / 100;
        let w;
        if (A.withdrawalStrategy === 'percent') w = tot * wr;
        else if (A.withdrawalStrategy === 'needs') {
          const need = P.spending * idx(infl, t);
          w = Math.max(0, need - (row.pension + row.ss) * 0.85 - row.va) / 0.85;
        } else {
          if (retireWithdrawal == null) retireWithdrawal = tot * wr; else retireWithdrawal *= 1 + infl / 100;
          w = retireWithdrawal;
        }
        w = Math.min(w, tot);
        let tradW = 0, gainW = 0;
        if (tot > 0) for (const k of ACCT) {
          const take = w * bal[k] / tot;
          if (TAX_KIND[k] === 'trad') tradW += take;
          if (k === 'taxable' && bal.taxable > 0) { const gf = Math.max(0, 1 - taxableBasis / bal.taxable); gainW += take * gf; taxableBasis -= take * (1 - gf); }
          bal[k] -= take;
        }
        row.withdrawal = w; row.tradWithdrawal = tradW;
        if (tot > 0 && invest() < 1 && depletedAge == null) depletedAge = age;
        const ordNoSS = earnedOrd + row.pension + tradW;
        const ssTax = ssTaxable(row.ss, ordNoSS + gainW, filing);
        row.fedTax = federalTax(ordNoSS + ssTax, gainW, filing, year, infl, A.ltcgRate);
        row.stateTax = Math.max(0, stateBase + tradW + gainW) * (P.stateTaxRate || 0) / 100;
      } else {
        const ssTax = ssTaxable(row.ss, earnedOrd + row.pension, filing);
        row.fedTax = federalTax(earnedOrd + row.pension + ssTax, 0, filing, year, infl, A.ltcgRate);
        row.stateTax = Math.max(0, stateBase) * (P.stateTaxRate || 0) / 100;
      }
      row.fica = ficaTax(row.milBase + row.guardPay + row.airPay + row.profitSharing + row.spillCash, filing, lim);
      row.tax = row.fedTax + row.stateTax + row.fica;
      prevAirPay = row.airPay + row.profitSharing; // FICA wages from the airline, used next year for the Roth catch-up rule

      // Reinvested cash flows (assumptions): share of pension while working, profit sharing, CP, spill paid as cash.
      if (!retired) {
        const mr = marginalRate(earnedOrd + row.pension, filing, year, infl) + (P.stateTaxRate || 0) / 100;
        const reinv = (row.pension * (A.pensionInvestPct || 0) + row.profitSharing * (A.profitInvestPct || 0) + (row.cp + row.bonus) * (A.cpInvestPct || 0) + row.spillCash * 100) / 100 * (1 - mr);
        if (reinv > 0) { put('taxable', reinv); taxableBasis += reinv; row.personalContrib += reinv; }
      }

      // --- Growth ---
      for (const k of ACCT) {
        const r = (acctRet[k] ?? R) / 100;
        const c = contrib[k] || 0;
        const g = bal[k] * r + c * r / 2;
        bal[k] += c + g; row.growth += g;
      }
      row.balances = { ...bal };
      row.total = invest();
      row.retirementAssets = row.total - bal.cash;
      row.gross = row.milPay + row.milAllow + row.cp + row.bonus + row.guardPay + row.airPay + row.perDiem + row.profitSharing + row.spillCash + row.pension + row.va + row.ss;
      cumGross += row.gross; cumNet += row.gross - row.tax; cumPension += row.pension;
      row.cumGross = cumGross; row.cumNet = cumNet; row.cumPension = cumPension;
      row.deflator = idx(infl, t);
      row.income = row.pension + row.va + row.ss + row.withdrawal;
      row.afterTaxIncome = retired ? row.income - row.tax : null;
      rows.push(row);
    }

    // Present value of remaining pension payments (to age 90), discounted at the scenario return.
    for (let i = rows.length - 1; i >= 0; i--) {
      const next = rows[i + 1] ? rows[i + 1].pensionPV : 0;
      rows[i].pensionPV = (rows[i].age <= 90 ? rows[i].pension : 0) + next / (1 + sc.returnPct / 100);
      rows[i].wealth = rows[i].total + rows[i].pensionPV;
    }
    return { scenario: sc, pension, rows, summary: summarize(p, sc, rows, pension, depletedAge, al) };
  }

  function summarize(p, sc, rows, pension, depletedAge, al) {
    const at = age => rows.find(r => r.age === Math.floor(age)) || rows[rows.length - 1];
    const ret = at(sc.retireAge), pre = at(sc.retireAge - 1);
    const infl = sc.inflation;
    const airRows = rows.filter(r => r.airPay > 0);
    const caRow = airRows.find(r => r.seat === 'Captain');
    const lifetimePension = rows.filter(r => r.age <= 90).reduce((s, r) => s + r.pension, 0);
    const balancesAt = {}; for (const a of [60, 65, 70, 75, 80, 85, 90]) balancesAt[a] = at(a).total;
    // Financial independence: first age where wr% of portfolio + pension >= spending (both nominal).
    let fiAge = null;
    for (const r of rows) {
      if (r.total * p.assumptions.withdrawalRate / 100 + r.pension + r.va >= p.personal.spending * r.deflator) { fiAge = r.age; break; }
    }
    const retAfterTax = ret.income - ret.tax;
    const spendNominal = p.personal.spending * ret.deflator;
    const guaranteed = ret.pension + ret.va + (ret.ss || 0);
    const score = readiness({ afterTax: retAfterTax, spend: spendNominal, guaranteed, income: ret.income, depletedAge, total: pre.total, deflator: ret.deflator });
    const sumOf = (k, pred = () => true) => rows.filter(pred).reduce((s, r) => s + (r[k] || 0), 0);
    const working = r => r.age < sc.retireAge;
    return {
      airline: al ? al.id : null, airlineName: al ? al.name : null, needsInput: al ? al.retirement.nonElectiveStatus === 'unverified' : false,
      currentPortfolio: rows.initialTotal,
      retireAge: sc.retireAge, yearsToRetire: sc.retireAge - p.personal.age,
      portfolioAtRetire: pre.total, portfolioAtRetireReal: pre.total / pre.deflator, balancesAtRetire: pre.balances,
      pensionMonthlyStart: pension.monthlyAtStart, pensionStartAge: pension.startAge, pensionType: pension.type, pensionNote: pension.note,
      lifetimePension, lifetimePensionReal: rows.filter(r => r.age <= 90).reduce((s, r) => s + r.pension / r.deflator, 0),
      tspAtSeparation: (b => b.tspTrad + b.tspRoth)(at(Math.ceil(p.personal.age + sc.sepYOS - p.military.yos) - 1).balances), // end of the year you separate in
      startingFOPay: airRows[0] ? airRows[0].hourly * sc.creditHours : 0, // annualized first-year FO pay
      firstYearAirPay: airRows[0] ? airRows[0].airPay : 0,
      captainPay: caRow ? caRow.airPay : 0, captainAge: caRow ? caRow.age : null,
      peakAirPay: airRows.reduce((m, r) => Math.max(m, r.airPay), 0),
      employerContribTotal: sumOf('employerContrib', working), profitSharingTotal: sumOf('profitSharing', working) + sumOf('psToRetire', working),
      employeeContribTotal: sumOf('empContrib', working), govContribTotal: sumOf('govContrib', working), personalContribTotal: sumOf('personalContrib', working),
      growthTotal: sumOf('growth', working),
      avgAnnualRetireContrib: airRows.length ? airRows.reduce((s, r) => s + r.empContrib + r.employerContrib + r.psToRetire, 0) / airRows.length : 0,
      retireIncome: { pension: ret.pension, va: ret.va, ss: ret.ss, withdrawal: ret.withdrawal, total: ret.income, tax: ret.tax, afterTax: retAfterTax, monthly: ret.income / 12, afterTaxMonthly: retAfterTax / 12, real: ret.income / ret.deflator, afterTaxReal: retAfterTax / ret.deflator },
      balancesAt, depletedAge, fiAge, wealthAtRetire: pre.wealth, lifetimeEarnings: at(sc.retireAge - 1).cumGross, lifetimeNet: at(sc.retireAge - 1).cumNet,
      score, spendNominal, limitHitYears: rows.filter(r => r.limitHit).length
    };
  }

  /* Retirement readiness 0-100. Weights: income coverage 50, sustainability 25, guaranteed income 15, portfolio size 10. */
  function readiness({ afterTax, spend, guaranteed, income, depletedAge, total, deflator }) {
    const cover = spend > 0 ? afterTax / spend : 1;
    const parts = {
      coverage: Math.round(50 * clamp(cover, 0, 1)),
      sustainability: depletedAge == null ? 25 : Math.round(25 * clamp((depletedAge - 70) / 25, 0, 1)),
      guaranteed: Math.round(15 * clamp(spend > 0 ? guaranteed / spend : 0, 0, 1)),
      size: Math.round(10 * clamp(total / deflator / 3e6, 0, 1))
    };
    return { value: parts.coverage + parts.sustainability + parts.guaranteed + parts.size, parts, coverage: cover };
  }

  /* First age where path B's metric >= path A's and stays there. */
  function crossover(a, b, key = 'wealth') {
    let age = null;
    for (let i = 0; i < a.rows.length; i++) {
      if (b.rows[i][key] >= a.rows[i][key]) { if (age == null) age = a.rows[i].age; } else age = null;
    }
    return age;
  }

  function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function monteCarlo(p, sc, db, { runs = 500, vol = 15, seed = 42 } = {}) {
    const base = resolve(p, sc), rand = rng(seed), n = 96 - p.personal.age;
    const atRetire = [], at90 = []; let success = 0;
    const paths = [];
    for (let i = 0; i < runs; i++) {
      const returns = Array.from({ length: n }, () => {
        const z = Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
        return base.returnPct + vol * z;
      });
      const s = simulate(p, sc, db, { returns });
      atRetire.push(s.summary.portfolioAtRetire); at90.push(s.summary.balancesAt[90]);
      if (s.summary.depletedAge == null || s.summary.depletedAge >= 90) success++;
      if (i < 400) paths.push(s.rows.map(r => r.total));
    }
    const pct = (arr, q) => { const s = arr.slice().sort((x, y) => x - y); return s[Math.floor(q * (s.length - 1))]; };
    const bands = paths[0].map((_, j) => { const col = paths.map(pth => pth[j]); return { p10: pct(col, .1), p50: pct(col, .5), p90: pct(col, .9) }; });
    return { runs, successRate: success / runs, retire: { p10: pct(atRetire, .1), p50: pct(atRetire, .5), p90: pct(atRetire, .9) }, at90: { p10: pct(at90, .1), p50: pct(at90, .5), p90: pct(at90, .9) }, bands };
  }

  function defaultScenarios(p) {
    const m = p.military, sepY = Number(m.sepYOS);
    const list = [
      { id: 'ad20', name: 'Stay active duty to 20', path: 'ad', sepYOS: Math.max(20, Math.ceil(m.yos)), airline: null, builtin: true },
      { id: 'ad20air', name: `Retire at 20, then ${p.airline.primary}`, path: 'ad', sepYOS: Math.max(20, Math.ceil(m.yos)), airline: p.airline.primary, builtin: true },
      { id: 'ad25', name: 'Stay active duty to 25', path: 'ad', sepYOS: Math.max(25, Math.ceil(m.yos)), airline: null, builtin: true }
    ];
    for (const id of p.airline.selected) list.push({ id: 'sep-' + id, name: `Separate at ${sepY} YOS -> ${id}`, path: 'separate', sepYOS: sepY, airline: id, builtin: true });
    list.push({ id: 'guard', name: `Separate -> Guard/Reserve + ${p.airline.primary}`, path: 'guard', sepYOS: sepY, airline: p.airline.primary, builtin: true });
    list.push({ id: 'agr', name: 'Transition to AGR, retire at 20', path: 'agr', sepYOS: Math.max(20, Math.ceil(m.yos)), airline: null, builtin: true });
    return list;
  }

  const api = { simulate, resolve, militaryPension, monteCarlo, crossover, defaultScenarios, irsLimits, federalTax, ssTaxable, ssClaimFactor, readiness,
    hourlyRate, airlinePct, ACCT, ACCT_LABEL, TAX_KIND, RETURN_PRESETS, IRS_2026 };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(this);
