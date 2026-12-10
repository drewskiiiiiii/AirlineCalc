/* Default profile. Every value is editable in onboarding / settings. Example numbers only. */
(function (root) {
  function defaultProfile() {
    return {
      schema: 1, onboarded: false, createdAt: null,
      personal: { age: 34, retireAge: 62, state: 'TX', stateTaxRate: 0, marital: 'married', ssClaimAge: 67, ssBenefitMonthly: 3200, spending: 120000 },
      military: {
        branch: 'Air Force', grade: 'O-4', yos: 12, entryDate: '2014-06-01', basePay: 10000, specialPayMonthly: 1000, allowancesMonthly: 3000,
        separationDate: '', retirementDate: '', projectedGrade: 'O-5', sepYOS: 14,
        retirementSystem: 'BRS', customPensionMonthly: 0, customPensionStartAge: 60,
        tspTrad: 90000, tspRoth: 60000, tspPct: 5, tspRothShare: 50, tspAllocation: 'C Fund 70% / S 20% / I 10%',
        payRaise: 3, longevityGrowth: 1.5,
        cp: { enabled: false, multiple: 8, atYOS: 12, commitYears: 3 },
        guardPointsPerYear: 75, guardEndYOS: 22, agrStartYOS: 14,
        bonusAnnual: 0, bonusYears: 0, vaRating: 0, vaMonthly: 0
      },
      accounts: [
        { id: 'a1', name: 'Roth IRA', type: 'roth_ira', balance: 45000, monthly: 625, contribGrowth: 0, returnPct: '' },
        { id: 'a2', name: 'Brokerage', type: 'taxable', balance: 30000, monthly: 500, contribGrowth: 3, returnPct: '' },
        { id: 'a3', name: 'Emergency fund', type: 'cash', balance: 25000, monthly: 0, contribGrowth: 0, returnPct: 3 }
      ],
      airline: {
        selected: ['DL', 'UA', 'AA', 'WN', 'AS'], primary: 'DL', aircraft: '737', upgradeYears: 8, retireAge: 65, entryDelay: 0,
        creditHours: 950, employeePct: 10, rothShare: 50, profitScenario: 'historical', customProfitPct: 8, perDiemAnnual: 0, savePct: 0
      },
      assumptions: {
        returnScenario: 'moderate', conservative: 5, moderate: 7, aggressive: 9, customReturn: 7, inflation: 2.5, colaPct: 2.5, limitIndexing: 2.5,
        withdrawalRate: 4, withdrawalStrategy: 'fixed', ltcgRate: 15, cashReturn: 3, statePensionExempt: false,
        pensionInvestPct: 50, profitInvestPct: 50, cpInvestPct: 75, realDollars: false, mcVol: 15
      },
      scenarios: [], snapshots: []
    };
  }
  const api = { defaultProfile };
  if (typeof module !== 'undefined') module.exports = api; else root.Defaults = api;
})(this);
