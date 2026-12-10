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
t('Reserve: 12 AD yrs x 365 + 8 Guard yrs x 60 = 4860 pts -> 13.5 yrs x 2.5% x High-3, starts age 60', () => {
  const p = flat(); p.military.retirementSystem = 'HIGH3';
  const s = sim(p, { path: 'guard', sepYOS: 12, guardEndYOS: 20, guardPointsPerYear: 60, airline: 'DL' });
  assert.equal(s.pension.points, 4860); near(s.pension.monthlyAtStart, 10000 * 2.5 * (4860 / 360) / 100, 0.01); assert.equal(s.pension.startAge, 60);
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
  const s = sim(flat(), { path: 'separate', sepYOS: 14, airline: 'DL' });
  const r = s.rows.find(r => r.airPay > 0); near(r.hourly, 125.52 * Math.pow(1.04, r.year - 2026), 0.01); // yr-1 rate plus CBA raises to entry year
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
t('Guard pay: 75 points -> 60 paid days (15 membership points unpaid) x 1/30 monthly base', () => {
  const r = sim(flat(), { path: 'guard', sepYOS: 12, guardEndYOS: 20, guardPointsPerYear: 75, airline: null }).rows[1];
  near(r.guardPay, 60 * 10000 / 30, 0.01);
});
t('FICA 2026: $200,000 wages MFJ = 6.2% x 184,500 + 1.45% x 200,000 = $14,339', () => {
  const p = flat(); p.military.yos = 20; p.airline.profitScenario = 'conservative'; p.accounts = [];
  const db = JSON.parse(JSON.stringify(AIRLINES)); const dl = db.find(a => a.id === 'DL');
  dl.pay.table['737'].fo = Array(12).fill(200); dl.pay.cbaRaisePct = 0; dl.pay.firstYearHours = 1;
  const r = E.simulate(p, { path: 'separate', sepYOS: 20, airline: 'DL', creditHours: 1000 }, db, { startYear: 2026 }).rows[0];
  near(r.fica, 0.062 * 184500 + 0.0145 * 200000, 0.01);
});
t('401(a)(17) is not prorated in a partial airline year', () => {
  const p = flat(); p.airline.profitScenario = 'conservative';
  const db = JSON.parse(JSON.stringify(AIRLINES)); const dl = db.find(a => a.id === 'DL');
  dl.pay.table['737'].fo = Array(12).fill(500); dl.pay.cbaRaisePct = 0; dl.pay.firstYearHours = 1;
  const r = E.simulate(p, { path: 'separate', sepYOS: 12.5, airline: 'DL', creditHours: 1000, employeePct: 0 }, db, { startYear: 2026 }).rows[0];
  near(r.airPay, 250000, 0.01); near(r.employerContrib, 250000 * 0.18, 0.01);
});
t('SECURE 2.0: catch-up goes to Roth when prior-year airline wages > $150,000', () => {
  const p = flat(); p.personal.age = 52; p.airline.employeePct = 50; p.airline.rothShare = 0; p.airline.profitScenario = 'conservative'; p.accounts = [];
  const s = sim(p, { path: 'separate', sepYOS: 12, airline: 'DL', retireAge: 60 });
  const r2 = s.rows[2], r1 = s.rows[1]; // year 2: prior-year pay > 150k
  assert(r1.airPay > 150000); assert(r2.balances.airRoth > 0, 'catch-up landed in Roth');
});
t('IRA contribution capped at $7,500 + $1,100 catch-up at 50+ (2026)', () => {
  const p = flat(); p.personal.age = 50; p.accounts = [{ type: 'roth_ira', balance: 0, monthly: 2000 }]; p.military.tspTrad = 0; p.military.tspRoth = 0; p.military.tspPct = 0; p.military.retirementSystem = 'HIGH3';
  near(sim(p, { path: 'ad', sepYOS: 20 }).rows[0].personalContrib, 8600, 0.01);
});

// ---- TSP statement parser ----
const { parseTspStatement } = require('../src/tsp-import.js');
const SAMPLE = `Thrift Savings Plan
Quarterly Statement for Uniformed Services
Statement period 07/01/2026 - 09/30/2026
Balances by source Traditional Roth Total
Your contributions 61,250.10 48,102.55 109,352.65
Agency automatic (1%) contributions 12,410.22 0.00 12,410.22
Agency matching contributions 36,880.40 0.00 36,880.40
Total 110,540.72 48,102.55 158,643.27
Your investments
G Fund $7,932.16 5.0%
C Fund $111,050.29 70.0%
S Fund $23,796.49 15.0%
I Fund $15,864.33 10.0%
Your contribution elections
Traditional 3% of basic pay
Roth 2% of basic pay`;
t('TSP statement: balances, allocation, elections, date', () => {
  const r = parseTspStatement(SAMPLE);
  near(r.tspTrad, 110540.72, 0.001); near(r.tspRoth, 48102.55, 0.001); near(r.total, 158643.27, 0.001);
  assert.equal(r.allocation, 'G Fund 5% / C Fund 70% / S Fund 15% / I Fund 10%');
  assert.equal(r.tspPct, 5); assert.equal(r.tspRothShare, 40); assert.equal(r.asOf, '09/30/2026');
});
t('TSP statement: labeled balances and L fund dollars -> allocation from dollars', () => {
  const r = parseTspStatement('Traditional balance: $80,000.00\nRoth balance: $20,000.00\nL 2050 $60,000.00\nC Fund $40,000.00\nContribution rate 6% of basic pay');
  assert.equal(r.tspTrad, 80000); assert.equal(r.tspRoth, 20000); assert.equal(r.allocation, 'C Fund 40% / L 2050 60%'); assert.equal(r.tspPct, 6);
});
t('TSP statement: total only -> all Traditional, with a note', () => {
  const r = parseTspStatement('Account balance $12,345.67'); assert.equal(r.tspTrad, 12345.67); assert.equal(r.tspRoth, 0); assert(r.notes.length);
});
t('VA under 50%: retired pay waived dollar-for-dollar (no CRDP); VA itself tax-free', () => {
  const p = flat(); p.military.vaMonthly = 1000; p.military.vaRating = 40;
  const r = sim(p, { path: 'ad', sepYOS: 20 }).rows.find(x => x.age === 43);
  near(r.va, 12000 * Math.pow(1.025, 9), 0.01); near(r.vaOffset, r.va, 0.01);
  const q = flat(); const g = sim(q, { path: 'ad', sepYOS: 20 }).rows.find(x => x.age === 43);
  near(r.pension + r.va, g.pension, 0.01, 'total cash unchanged'); assert(r.tax < g.tax, 'less tax');
});
t('VA at 50%+: concurrent receipt, pension not reduced', () => {
  const p = flat(); p.military.vaMonthly = 2000; p.military.vaRating = 70;
  const r = sim(p, { path: 'ad', sepYOS: 20 }).rows.find(x => x.age === 43);
  assert.equal(r.vaOffset, 0); near(r.pension, sim(flat(), { path: 'ad', sepYOS: 20 }).rows.find(x => x.age === 43).pension, 0.01);
});
t('Aviation bonus paid only for contract years while on active duty', () => {
  const p = flat(); p.military.bonusAnnual = 35000; p.military.bonusYears = 4;
  const rows = sim(p, { path: 'separate', sepYOS: 14, airline: 'DL' }).rows;
  assert.equal(rows[0].bonus, 35000); assert.equal(rows[1].bonus, 35000); assert.equal(rows[2].bonus, 0);
});
t('Airline savings %: invested into taxable brokerage', () => {
  const p = flat(); p.airline.savePct = 10;
  const r = sim(p, { path: 'separate', sepYOS: 12, airline: 'DL' }).rows[0]; near(r.airSave, r.airPay * 0.1, 0.01);
});
console.log(`${n} tests passed (incl. parser)`);
t('Delta 2026 737 FO table: yr 2 = $192.22/hr, yr 12 = $265.19/hr (PWA)', () => {
  const dl = AIRLINES.find(a => a.id === 'DL');
  near(E.hourlyRate(dl, '737', 'fo', 1, 2026), 192.22, 0.001); near(E.hourlyRate(dl, '737', 'fo', 11, 2026), 265.19, 0.001);
});
