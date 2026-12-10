/* Airline benefits database. Independent of the calculator: the app copies this into
 * IndexedDB on first run, the user edits it there, and "Restore defaults" / JSON import
 * replace it. Every number has a status: "published" (stated by a source below),
 * "secondary" (stated by a planning firm / news source, not the CBA itself) or
 * "estimate" (app placeholder - VERIFY before relying on it).
 * Researched 2026-12-10. Nothing here is a guaranteed benefit. */
(function (root) {
  // 2026 hourly rates by longevity year 1-12. Delta and United rates are identical under
  // their 2023 contracts (rotatepilot.com transcription of the PWA/UPA, checked 2026-12-10).
  const NB = { fo: [125.52, 192.22, 224.85, 230.32, 235.86, 241.75, 248.51, 254.25, 256.97, 260.44, 262.83, 265.19], ca: [356.46, 359.23, 362.07, 365.00, 367.95, 370.84, 373.73, 376.65, 379.59, 382.47, 385.40, 388.27] };
  const NB9 = { fo: [125.52, 193.02, 225.86, 231.32, 236.88, 242.91, 249.70, 255.47, 258.21, 261.73, 264.13, 266.58], ca: [358.02, 360.83, 363.66, 366.61, 369.59, 372.56, 375.48, 378.42, 381.43, 384.27, 387.28, 390.30] };
  const B757 = { fo: [125.52, 198.62, 232.42, 238.10, 243.92, 250.02, 256.92, 262.94, 265.60, 270.01, 273.34, 276.56], ca: [368.14, 371.26, 374.27, 377.31, 380.51, 383.48, 386.33, 389.52, 392.29, 396.50, 400.77, 404.92] };
  const WB = { fo: [125.52, 239.41, 280.15, 286.94, 293.79, 301.24, 309.61, 316.72, 320.17, 324.52, 327.42, 330.44], ca: [443.85, 447.45, 451.12, 454.76, 458.40, 462.00, 465.64, 469.22, 472.87, 476.47, 480.09, 483.74] };
  const r2 = v => +v.toFixed(2);
  // American: published 2024 rates raised 4%/yr to 2026 (estimate; lands on the DL/UA 2026 rates).
  const aa = t => ({ fo: t.fo.map(v => r2(v * 1.0816)), ca: t.ca.map(v => r2(v * 1.0816)) });
  // Where no table is published, scale the Delta narrowbody curve to the known yr-1 FO and 12-yr CA rates.
  // shortcut: borrowed curve shape, replace with the airline's own table when it is published.
  function fleet(fo1, ca12) {
    const fo12 = ca12 * NB.fo[11] / NB.ca[11];
    return { fo: NB.fo.map(v => r2(fo1 + (fo12 - fo1) * (v - NB.fo[0]) / (NB.fo[11] - NB.fo[0]))), ca: NB.ca.map(v => r2(ca12 * v / NB.ca[11])) };
  }

  const AS_NB = { fo: [129.71, 192.43, 222.51, 231.28, 240.23, 246.98, 253.49, 259.21, 261.68, 265.72, 267.90, 270.14], ca: [360.08, 362.87, 365.65, 368.45, 371.24, 374.03, 376.82, 379.61, 382.40, 385.20, 387.98, 390.77] };

  const AIRLINE_DB_VERSION = '2026-12-10b';

  const AIRLINES = [
    {
      id: 'DL', name: 'Delta Air Lines', union: 'ALPA', color: '#5b8def',
      program: 'Defined contribution (non-elective "Direct Contribution") 401(k): 17% of eligible earnings in 2024-2025, 18% from 2026. Amounts above the IRS 415(c) limit go to a market-based cash balance plan (MBCBP). Profit sharing is a separate, variable cash payment.',
      sources: [
        { label: 'Mercer Advisors - Delta pilot 401(k) & 2026 limits (updated 2026-06-12)', url: 'https://www.merceradvisors.com/faq/how-does-the-delta-pilot-401k-match-work-and-what-are-the-2026-contribution-limits/' },
        { label: 'AeroCorner - best airlines for pilots 2026 (profit sharing 2025: ~8.9%)', url: 'https://aerocorner.com/blog/best-airlines-for-pilots/' },
        { label: 'Delta news - pilots ratify PWA (2023)', url: 'https://news.delta.com/delta-pilots-ratify-new-working-agreement' }
      ],
      effectiveDate: '2026-01-01', lastVerified: '2026-12-10', contractStatus: 'Amendable 2026 (2023 PWA)',
      retirement: {
        nonElective: [{ fromYear: 2024, pct: 17 }, { fromYear: 2026, pct: 18 }], nonElectiveStatus: 'secondary',
        matchRatePct: 0, matchCapPct: 0, cashBalancePct: 0, additionalPct: 0,
        eligibleIncludesProfitSharing: true, eligibleStatus: 'estimate',
        spill: 'cashBalance', spillNote: 'Excess over 415(c) credited to the MBCBP (company-funded, notional account).',
        vestingYears: 0, vestingStatus: 'estimate', profitSharingToRetirementPct: 0
      },
      profitSharing: {
        formula: '10% of the first $2.5B of adjusted pre-tax profit + 20% above $2.5B, paid in cash as a % of eligible earnings.',
        paidAs: 'cash', status: 'secondary',
        conservative: 0, historical: 10, optimistic: 16,
        note: 'Paid ~8.9% of eligible earnings for 2025 (AeroCorner). Historical/optimistic values are app assumptions, not published figures.'
      },
      pay: {
        status: 'secondary', cbaRaisePct: 4, firstYearHours: 0.85,
        note: '2026 PWA rates per rotatepilot.com (checked 2026-12-10): 737/A320 = 737-800 row, 757/767 = 757/767-300 row, 777/787 = widebody row. Verify against the current PWA.',
        table: { '737': NB, 'A320': NB, '757/767': B757, '777/787': WB }
      },
      defaults: { creditHours: 950, upgradeYears: 8 },
      notes: [
        'Verify whether the DC applies to profit-sharing payments under the current PWA (app default: yes).',
        'Delta also offers an NQDC plan and after-tax (mega backdoor Roth) contributions - not modeled.'
      ]
    },
    {
      id: 'UA', name: 'United Airlines', union: 'ALPA', color: '#7aa6ff',
      program: 'Non-elective company contribution (NEC) to the 401(k): 17% in 2024, 18% from 2026, with retirement contributions also made on profit sharing. Spill above 415(c) to a market-based cash balance plan once implemented (previously HRA/RHA or cash).',
      sources: [
        { label: 'Creative Planning - UPA 2023 contract summary', url: 'https://creativeplanning.com/financial-insights/upa-2023-contract/' },
        { label: 'ALPA - United pilots approve new contract (2023-09-29)', url: 'https://alpa.org/news-and-events/news-room/2023-09-29-united-airlines-pilots-approve-new-contract' },
        { label: 'AeroCorner 2026 - FO yr1 $125.52, 777/787 CA12 $483.74', url: 'https://aerocorner.com/blog/best-airlines-for-pilots/' }
      ],
      effectiveDate: '2026-01-01', lastVerified: '2026-12-10', contractStatus: '2023 UPA (4-year)',
      retirement: {
        nonElective: [{ fromYear: 2024, pct: 17 }, { fromYear: 2026, pct: 18 }], nonElectiveStatus: 'secondary',
        matchRatePct: 0, matchCapPct: 0, cashBalancePct: 0, additionalPct: 0,
        eligibleIncludesProfitSharing: true, eligibleStatus: 'secondary',
        spill: 'cashBalance', spillNote: 'MBCBP status after 2025 not confirmed - switch to "cash" if spill is paid out.',
        vestingYears: 0, vestingStatus: 'estimate', profitSharingToRetirementPct: 0
      },
      profitSharing: {
        formula: 'Contractual formula on pre-tax profit (see UPA). Booked $704M for 2025.', paidAs: 'cash', status: 'secondary',
        conservative: 0, historical: 5, optimistic: 10,
        note: 'Percent-of-pay values are app assumptions, not published figures.'
      },
      pay: {
        status: 'secondary/estimate', cbaRaisePct: 4, firstYearHours: 0.85,
        note: 'January 2026 UPA rates per rotatepilot.com (checked 2026-12-10): 737/A320 = 737-800/A320 row, 757/767 = 757/767/A321neo row, 777/787 = widebody row.',
        table: { '737': NB, 'A320': NB, '757/767': B757, '777/787': WB }
      },
      defaults: { creditHours: 950, upgradeYears: 8 },
      notes: ['Confirm current MBCBP implementation and the eligible-earnings definition with UPA retirement committee materials.']
    },
    {
      id: 'AA', name: 'American Airlines', union: 'APA', color: '#9ab8ff',
      program: 'Company contribution to the pilot 401(k), 18% from May 2026 (per Aviation A2Z; primary APA source not retrieved). Profit sharing is a separate, small and variable cash payment.',
      sources: [
        { label: 'Aviation A2Z - American Airlines pilot salary 2026 (18% from May 2026; 737 CA12 $402.01, FO12 $266.58, WB CA12 ~$465.13)', url: 'https://aviationa2z.com/index.php/2026/08/23/american-airlines-pilot-salary-2026/' },
        { label: 'AeroCorner 2026 - profit sharing ~0.3% of pay for 2025', url: 'https://aerocorner.com/blog/best-airlines-for-pilots/' },
        { label: 'American Airlines 401(k) site', url: 'https://my.aa.com/401k/' }
      ],
      effectiveDate: '2026-05-01', lastVerified: '2026-12-10', contractStatus: '2023 APA agreement',
      retirement: {
        nonElective: [{ fromYear: 2024, pct: 17 }, { fromYear: 2026, pct: 18 }], nonElectiveStatus: 'secondary',
        matchRatePct: 0, matchCapPct: 0, cashBalancePct: 0, additionalPct: 0,
        eligibleIncludesProfitSharing: false, eligibleStatus: 'estimate',
        spill: 'cash', spillNote: 'Spill treatment not verified - app assumes excess over 415(c) is paid as taxable cash.',
        vestingYears: 0, vestingStatus: 'estimate', profitSharingToRetirementPct: 0
      },
      profitSharing: {
        formula: 'Company-wide plan on pre-tax income (see APA agreement).', paidAs: 'cash', status: 'secondary',
        conservative: 0, historical: 2, optimistic: 5,
        note: '~0.3% of eligible pay for 2025. Percent values are app assumptions.'
      },
      pay: {
        status: 'secondary/estimate', cbaRaisePct: 4, firstYearHours: 0.85,
        note: 'ESTIMATE: published 1 Jan 2024 rates (rotatepilot.com) raised 4%/yr to 2026; no 2026 table found. 757/767 uses the A321neo/MAX 10 row, as the contract does.',
        table: { '737': aa({ fo: [116.05, 178.45, 208.82, 213.87, 219.01, 224.58, 230.87, 236.20, 238.73, 241.98, 244.20, 246.47], ca: [331.01, 333.61, 336.23, 338.95, 341.71, 344.44, 347.16, 349.87, 352.65, 355.28, 358.06, 360.85] }),
          'A320': aa({ fo: [116.05, 178.45, 208.82, 213.87, 219.01, 224.58, 230.87, 236.20, 238.73, 241.98, 244.20, 246.47], ca: [331.01, 333.61, 336.23, 338.95, 341.71, 344.44, 347.16, 349.87, 352.65, 355.28, 358.06, 360.85] }),
          '757/767': aa({ fo: [116.05, 183.63, 214.89, 220.13, 225.52, 231.16, 237.53, 243.10, 245.56, 249.64, 252.71, 255.69], ca: [340.36, 343.25, 346.03, 348.84, 351.81, 354.55, 357.17, 360.13, 362.69, 366.59, 370.54, 374.36] }),
          '777/787': aa({ fo: [116.05, 221.35, 259.02, 265.29, 271.63, 278.51, 286.26, 292.82, 296.02, 300.04, 302.72, 305.50], ca: [410.37, 413.70, 417.09, 420.44, 423.82, 427.14, 430.51, 433.83, 437.19, 440.53, 443.87, 447.24] }) }
      },
      defaults: { creditHours: 950, upgradeYears: 8 },
      notes: ['Pre-May-2026 rate (17%) is an assumption. Verify eligible-earnings definition and spill handling with APA.']
    },
    {
      id: 'WN', name: 'Southwest Airlines', union: 'SWAPA', color: '#4bb3a8',
      program: '401(k) non-elective contribution (17% in 2024 rising to 18% in 2026) plus a market-based cash balance plan (MBCBP) contribution of 1% of eligible pay below 401(a)(17), rising to 2% in 2026. NEC above 415(c) spills to the MBCBP; beyond that to deferred comp or cash.',
      sources: [
        { label: 'Creative Planning - 2024 contract considerations for Southwest pilots', url: 'https://creativeplanning.com/insights/financial-planning/contract-2020-southwest-financial-considerations/' },
        { label: 'AeroCorner 2026 - 18% + 2% cash balance; FO yr1 $125.90, CA12 $343.14', url: 'https://aerocorner.com/blog/best-airlines-for-pilots/' }
      ],
      effectiveDate: '2026-01-01', lastVerified: '2026-12-10', contractStatus: '2024 SWAPA agreement',
      retirement: {
        nonElective: [{ fromYear: 2024, pct: 17 }, { fromYear: 2026, pct: 18 }], nonElectiveStatus: 'secondary',
        matchRatePct: 0, matchCapPct: 0, cashBalancePct: 2, additionalPct: 0,
        eligibleIncludesProfitSharing: false, eligibleStatus: 'estimate',
        spill: 'cashBalance', spillNote: 'NEC spill above 415(c) goes to the MBCBP.',
        vestingYears: 0, vestingStatus: 'estimate', profitSharingToRetirementPct: 0
      },
      profitSharing: {
        formula: 'Company profit-sharing plan; follows the same spill rules as NEC.', paidAs: 'cash/retirement - verify', status: 'secondary',
        conservative: 0, historical: 3, optimistic: 8,
        note: 'Percent values are app assumptions. Set "% of profit sharing deposited to retirement" if your plan deposits it.'
      },
      pay: {
        status: 'secondary/estimate', cbaRaisePct: 4, firstYearHours: 0.85,
        note: 'Trip-for-pay rates expressed per hour: FO yr-1 $125.90, CA12 $343.14 (2026). Single-fleet 737 operator. Years 2-11 follow the Delta curve shape (estimate).',
        table: { '737': fleet(125.90, 343.14) }
      },
      defaults: { creditHours: 1000, upgradeYears: 6 },
      notes: ['Southwest pay is trip-for-pay; credit hours default higher. Verify the 401(k) and MBCBP percentages with SWAPA.']
    },
    {
      id: 'AS', name: 'Alaska Airlines', union: 'ALPA', color: '#6fd3c4',
      program: 'UNVERIFIED. Pilots hired after 2009 participate in a 401(k) program instead of the closed defined-benefit pension (2009 release). The current company contribution % was not found in a public source. A joint Alaska/Hawaiian CBA reached a tentative agreement on 2026-11-10; ratification vote Dec 1-22, 2026; terms not public.',
      sources: [
        { label: 'ALPA - Alaska/Hawaiian MECs approve TA (2026-11-10)', url: 'https://www.alpa.org/press-room/2026/11/after-more-than-600-days-of-negotiations-alahal' },
        { label: 'Alaska news - 2009 contract: DB pension closed to new hires', url: 'https://news.alaskaair.com/newsroom/alaska-airlines-pilots-approve-new-four-year-contract' },
        { label: 'AeroCorner 2026 - FO yr1 $129.71', url: 'https://aerocorner.com/blog/best-airlines-for-pilots/' }
      ],
      effectiveDate: 'pending JCBA', lastVerified: '2026-12-10', contractStatus: 'JCBA tentative agreement - ratification vote through 2026-12-22',
      retirement: {
        nonElective: [{ fromYear: 2024, pct: 0 }], nonElectiveStatus: 'unverified',
        matchRatePct: 0, matchCapPct: 0, cashBalancePct: 0, additionalPct: 0,
        eligibleIncludesProfitSharing: false, eligibleStatus: 'estimate',
        spill: 'cash', spillNote: 'Not verified.',
        vestingYears: 0, vestingStatus: 'estimate', profitSharingToRetirementPct: 0
      },
      profitSharing: {
        formula: 'Not verified.', paidAs: 'cash', status: 'estimate',
        conservative: 0, historical: 4, optimistic: 8, note: 'App assumptions only.'
      },
      pay: {
        status: 'estimate', cbaRaisePct: 4, firstYearHours: 0.85,
        note: '737/A320: 1 Sep 2026 rates per rotatepilot.com (4% step; a market-rate adjustment could be higher). 777/787 is an estimate pending the JCBA.',
        table: { '737': AS_NB, 'A320': AS_NB, '777/787': fleet(129.71, 450) }
      },
      defaults: { creditHours: 950, upgradeYears: 7 },
      notes: ['Employer contribution is set to 0% until you enter the verified JCBA value. Alaska results are flagged "needs input" in comparisons.']
    }
  ];

  const AIRCRAFT = ['737', 'A320', '757/767', '777/787'];
  const api = { AIRLINES, AIRCRAFT, AIRLINE_DB_VERSION };
  if (typeof module !== 'undefined') module.exports = api; else root.AirlineDB = api;
})(this);
