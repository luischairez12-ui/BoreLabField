// Estimated taxes for the take-home pay on the hitch card. Pure, tested in Node.
// An estimate only: real paychecks depend on the W-4, other income, credits and deductions.
//
// 2026 figures, filing single:
//   Federal brackets and standard deduction: IRS, "IRS releases tax inflation adjustments for tax year 2026"
//   https://www.irs.gov/newsroom/irs-releases-tax-inflation-adjustments-for-tax-year-2026-including-amendments-from-the-one-big-beautiful-bill
//   Social Security wage base: SSA, https://www.ssa.gov/oact/cola/cbb.html
// Update these each January.

export const TAX_YEAR = 2026;
export const SINGLE = {
  standardDeduction: 16100,
  // [taxable income over, rate]
  brackets: [[0, 0.10], [12400, 0.12], [50400, 0.22], [105700, 0.24], [201775, 0.32], [256225, 0.35], [640600, 0.37]],
};
export const SS_RATE = 0.062, SS_WAGE_BASE = 184500, MEDICARE_RATE = 0.0145;

/** Federal income tax on a full year's wages, filing single, standard deduction. */
export function federalYearTax(yearWages, t = SINGLE) {
  const taxable = Math.max(0, yearWages - t.standardDeduction);
  let tax = 0;
  for (let i = 0; i < t.brackets.length; i++) {
    const [lo, rate] = t.brackets[i], hi = t.brackets[i + 1]?.[0] ?? Infinity;
    if (taxable > lo) tax += (Math.min(taxable, hi) - lo) * rate;
  }
  return tax;
}

/**
 * Taxes on `wages` (hourly pay only; per diem is left out because it is normally not taxed).
 * `yearWages` is what a full year at this pace comes to, so the federal rate fits the real bracket
 * (the same idea payroll uses). `statePct` is a flat state income tax percent, 0 for none.
 * Returns { federal, socialSecurity, medicare, state, total }.
 */
export function estimateTaxes(wages, yearWages, { statePct = 0 } = {}) {
  wages = Math.max(0, Number(wages) || 0); yearWages = Math.max(wages, Number(yearWages) || 0);
  const r2 = (n) => Math.round(n * 100) / 100;
  const share = yearWages ? wages / yearWages : 0;
  const federal = federalYearTax(yearWages) * share;
  const socialSecurity = Math.min(yearWages, SS_WAGE_BASE) * SS_RATE * share;
  const medicare = wages * MEDICARE_RATE;
  const state = wages * Math.max(0, Number(statePct) || 0) / 100;
  return { federal: r2(federal), socialSecurity: r2(socialSecurity), medicare: r2(medicare), state: r2(state), total: r2(federal + socialSecurity + medicare + state) };
}
