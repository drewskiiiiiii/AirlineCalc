// Known-case tests for the calculation engine. Run: node test/engine.test.js
const assert = require('assert');
const E = require('../src/engine.js');
const { AIRLINES } = require('../src/airlines.js');
const { defaultProfile } = require('../src/defaults.js');

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const near = (a, b, tol = 1, msg) => assert(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);
const flat = () => { const p = defaultProfile(); p.military.payRaise = 0; p.military.longevityGrowth = 0; p.military.basePay = 10000; p.military.yos = 12; p.personal.age = 34; return p; };
const sim = (p, sc) => E.simulate(p, sc, AIRLINES, { startYear: 2026 });

t('BRS 20 YOS: 2.0% x 20 x High-3 $10,000 = $4,000/mo, payable at separation age', () => {
  const p = flat(); const s = sim(p, { path: 'ad', sepYOS: 20, airline: null });
  near(s.pension.monthlyAtStart, 4000, 0.01); assert.equal(s.pension.startAge, 42);
});
t('High-3 20 YOS: 2.5% x 20 = 50% -> $5,000/mo', () => {
  const p = flat(); p.military.retirementSystem = 'HIGH3'; near(sim(p, { path: 'ad', sepYOS: 20 }).pension.monthlyAtStart, 5000, 0.01);
});
t('High-3 25 YOS: 62.5% -> $6,250/mo', () => {
  const p = flat(); p.military.retirementSystem = 'HIGH3'; near(sim(p, { path: 'ad', sepYOS: 25 }).pension.monthlyAtStart, 6250, 0.01);
});
t('Separating at 16.5 YOS (no Guard): no pension', () => {
  const s = sim(flat(), { path: 'separate', sepYOS: 16.5, airline: 'DL' });
  assert.equal(s.pension.eligible, false); assert(s.rows.every(r => r.pension === 0));
});
t('Reserve: 12 AD yrs + 8 Guard yrs @60 pts = 4800 pts -> 13.33 yrs x 2.5% x High-3, starts age 60', () => {
  const p = flat(); p.military.retirementSystem = 'HIGH3';
  const s = sim(p, { path: 'guard', sepYOS: 12, guardEndYOS: 20, guardPointsPerYear: 60, airline: 'DL' });
  assert.equal(s.pension.points, 4800); near(s.pension.monthlyAtStart, 10000 * 2.5 * (4800 / 360) / 100, 0.01); assert.equal(s.pension.startAge, 60);
  assert(s.rows.filter(r => r.age < 60).every(r => r.pension === 0), 'no pension in gray area');
});
t('Reserve with < 20 good years: not eligible', () => {
  assert.equal(sim(flat(), { path: 'guard', sepYOS: 12, guardEndYOS: 18, airline: 'DL' }).pension.eligible, false);
});
t('BRS TSP: 5% employee -> 1% auto + 4% match; 2% employee -> 1% + 2%', () => {
  const p = flat(); p.military.tspPct = 5;
  let r = sim(p, { path: 'ad', sepYOS: 20 }).rows[0]; near(r.govContrib, 120000 * 0.05, 0.01); near(r.empContrib, 6000, 0.01);
  p.military.tspPct = 2; r = sim(p, { path: 'ad', sepYOS: 20 }).rows[0]; near(r.govContrib, 120000 * 0.03, 0.01);
});
t('High-3 legacy: no government TSP contributions', () => {
  const p = flat(); p.military.retirementSystem = 'HIGH3'; assert.equal(sim(p, { path: 'ad', sepYOS: 20 }).rows[0].govContrib, 0);
});
t('402(g): employee deferral capped at $24,500 in 2026 (age < 50)', () => {
  const p = flat(); p.military.yos = 20; p.military.sepYOS = 20; p.airline.employeePct = 50;
  const r = sim(p, { path: 'separate', sepYOS: 20, airline: 'DL' }).rows[0]; assert.equal(r.empContrib, 24500);
});
t('402(g) shared across TSP and airline 401(k) in the transition year', () => {
  const p = flat(); p.military.tspPct = 100; p.airline.employeePct = 50;
  const r = sim(p, { path: 'separate', sepYOS: 12.5, airline: 'DL' }).rows[0];
  assert(r.empContrib <= 24500 + 0.01, 'total deferrals ' + r.empContrib);
});
t('415(c): employee + employer capped at $72,000; excess spills to cash balance, not double counted', () => {
  const p = flat(); p.military.yos = 20; p.airline.employeePct = 50; p.airline.profitScenario = 'conservative';
  const db = JSON.parse(JSON.stringify(AIRLINES)); const dl = db.find(a => a.id === 'DL');
  dl.pay.table['737'].fo = Array(12).fill(300); dl.pay.cbaRaisePct = 0; dl.pay.firstYearHours = 1;
  const s = E.simulate(p, { path: 'separate', sepYOS: 20, airline: 'DL', creditHours: 1000 }, db, { startYear: 2026 });
  const r = s.rows[0]; // pay 300,000; NEC 18% = 54,000; emp 24,500
  near(r.airPay, 300000, 0.01); assert.equal(r.empContrib, 24500); near(r.spill, 24500 + 54000 - 72000, 0.01);
  near(r.employerContrib, 54000, 0.01, 'employer total (plan + spill) equals NEC once');
});
t('Employer contributions use the 401(a)(17) compensation limit', () => {
  const p = flat(); p.military.yos = 20; p.airline.profitScenario = 'conservative';
  const db = JSON.parse(JSON.stringify(AIRLINES)); const dl = db.find(a => a.id === 'DL');
  dl.pay.table['737'].fo = Array(12).fill(500); dl.pay.cbaRaisePct = 0; dl.pay.firstYearHours = 1;
  const r = E.simulate(p, { path: 'separate', sepYOS: 20, airline: 'DL', creditHours: 1000, employeePct: 0 }, db, { startYear: 2026 }).rows[0];
  near(r.employerContrib, 360000 * 0.18, 0.01);
});
t('Profit sharing conservative = 0 (never assumed guaranteed)', () => {
  const p = flat(); p.airline.profitScenario = 'conservative';
  assert(sim(p, { path: 'separate', sepYOS: 14, airline: 'DL' }).rows.every(r => r.profitSharing === 0));
});
t('Captain upgrade happens after upgradeYears of airline service', () => {
  const s = sim(flat(), { path: 'separate', sepYOS: 14, airline: 'UA', upgradeYears: 5 });
  const air = s.rows.filter(r => r.airPay > 0); assert.equal(air[4].seat, 'First Officer'); assert.equal(air[5].seat, 'Captain');
});
t('New hire is paid first-year rate, not top of scale', () => {
  const s = sim(flat(), { path: 'separate', sepYOS: 14, airline: 'AA' });
  const r = s.rows.find(r => r.airPay > 0); near(r.hourly, 113 * Math.pow(1.04, r.year - 2026), 0.01); // yr-1 rate plus CBA raises to entry year
});
t('Social Security claim factors: 62 -> 70%, 67 -> 100%, 70 -> 124%', () => {
  near(E.ssClaimFactor(62), 0.70, 1e-9); near(E.ssClaimFactor(67), 1, 1e-9); near(E.ssClaimFactor(70), 1.24, 1e-9);
});
t('Federal tax MFJ 2026 on $100,000 ordinary = $7,640', () => near(E.federalTax(100000, 0, 'mfj', 2026, 2.5, 15), 7640, 0.01));
t('Social Security taxable: low income 0, high income 85%', () => { assert.equal(E.ssTaxable(30000, 0, 'mfj'), 0); near(E.ssTaxable(40000, 200000, 'mfj'), 34000, 0.01); });
t('Compounding: $100k at 7% with no contributions -> $107,000 after one year', () => {
  const p = flat(); p.military.tspTrad = 100000; p.military.tspRoth = 0; p.military.tspPct = 0; p.military.retirementSystem = 'HIGH3'; p.accounts = [];
  near(sim(p, { path: 'ad', sepYOS: 20 }).rows[0].total, 107000, 0.01);
});
t('Changing one assumption flows through: higher return -> larger portfolio, income and score', () => {
  const p = flat(); const a = sim(p, { path: 'separate', sepYOS: 14, airline: 'DL' }); p.assumptions.moderate = 9;
  const b = sim(p, { path: 'separate', sepYOS: 14, airline: 'DL' });
  assert(b.summary.portfolioAtRetire > a.summary.portfolioAtRetire); assert(b.summary.retireIncome.total > a.summary.retireIncome.total);
});
t('IRS limits index with inflation', () => { assert.equal(E.irsLimits(2026, 2.5).deferral, 24500); assert(E.irsLimits(2036, 2.5).deferral > 24500); });
t('Crossover age found and Monte Carlo runs', () => {
  const p = flat(); const a = sim(p, { path: 'ad', sepYOS: 20 }), b = sim(p, { path: 'separate', sepYOS: 14, airline: 'DL' });
  const x = E.crossover(a, b); assert(x === null || (x >= 34 && x <= 95));
  const mc = E.monteCarlo(p, { path: 'separate', sepYOS: 14, airline: 'DL' }, AIRLINES, { runs: 50 });
  assert(mc.retire.p10 <= mc.retire.p50 && mc.retire.p50 <= mc.retire.p90);
});
console.log(`\n${n} tests passed`);
