/* Airline benefits database. Independent of the calculator: the app copies this into
 * IndexedDB on first run, the user edits it there, and "Restore defaults" / JSON import
 * replace it. Every number has a status: "published" (stated by a source below),
 * "secondary" (stated by a planning firm / news source, not the CBA itself) or
 * "estimate" (app placeholder - VERIFY before relying on it).
 * Researched 2026-12-10. Nothing here is a guaranteed benefit. */
(function (root) {
  // Pay scale shape: first-year FO rate is flat across fleets; years 2-12 interpolate
  // toward the 12-year rate. shortcut: interpolated shape, replace with the real CBA table.
  function scale(y1, y12, jump) {
    const out = [y1];
    const y2 = y1 + jump * (y12 - y1);
    for (let i = 1; i < 12; i++) out.push(+(y2 + (y12 - y2) * (i - 1) / 10).toFixed(2));
    return out;
  }
  function fleet(fo1, ca12, foRatio) {
    const fo12 = ca12 * foRatio;
    return { fo: scale(fo1, fo12, 0.72), ca: scale(ca12 * 0.93, ca12, 0) };
  }

  const AIRLINE_DB_VERSION = '2026-12-10';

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
        status: 'secondary/estimate', cbaRaisePct: 4, firstYearHours: 0.85,
        note: 'FO yr-1 ~$118/hr and widebody 12-yr CA >$465/hr (AeroCorner 2026). Narrowbody and intermediate years are estimates - replace with the current pay table.',
        table: { '737': fleet(118, 401, 0.68), 'A320': fleet(118, 401, 0.68), '757/767': fleet(118, 430, 0.68), '777/787': fleet(118, 465, 0.68) }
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
        note: 'FO yr-1 $125.52 and 777/787 CA12 $483.74 (2026, AeroCorner). Other fleets estimated.',
        table: { '737': fleet(125.52, 412, 0.68), 'A320': fleet(125.52, 412, 0.68), '757/767': fleet(125.52, 445, 0.68), '777/787': fleet(125.52, 483.74, 0.68) }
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
        note: '737 FO12 $266.58 / CA12 $402.01, WB CA12 ~$465.13 (2026, Aviation A2Z); FO yr-1 ~$113 (AeroCorner). Others estimated.',
        table: { '737': fleet(113, 402.01, 0.663), 'A320': fleet(113, 402.01, 0.663), '757/767': fleet(113, 432, 0.663), '777/787': fleet(113, 465.13, 0.663) }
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
        note: 'Trip-for-pay rates expressed per hour: FO yr-1 $125.90, CA12 $343.14 (2026). Single-fleet 737 operator; other fleets fall back to 737.',
        table: { '737': fleet(125.90, 343.14, 0.68) }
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
        note: 'FO yr-1 $129.71 (Alaska careers via AeroCorner). Captain rates are estimates pending the JCBA.',
        table: { '737': fleet(129.71, 350, 0.68), 'A320': fleet(129.71, 350, 0.68), '777/787': fleet(129.71, 400, 0.68) }
      },
      defaults: { creditHours: 950, upgradeYears: 7 },
      notes: ['Employer contribution is set to 0% until you enter the verified JCBA value. Alaska results are flagged "needs input" in comparisons.']
    }
  ];

  const AIRCRAFT = ['737', 'A320', '757/767', '777/787'];
  const api = { AIRLINES, AIRCRAFT, AIRLINE_DB_VERSION };
  if (typeof module !== 'undefined') module.exports = api; else root.AirlineDB = api;
})(this);
