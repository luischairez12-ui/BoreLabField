import test from 'node:test';
import assert from 'node:assert/strict';
import { federalYearTax, estimateTaxes } from '../web/js/taxes.js';

test('2026 federal tax, single, standard deduction', () => {
  assert.equal(federalYearTax(16100), 0);
  assert.equal(federalYearTax(16100 + 12400), 1240);
  assert.equal(federalYearTax(16100 + 50400), 1240 + 4560);
  assert.ok(Math.abs(federalYearTax(16100 + 105700) - (1240 + 4560 + 55300 * 0.22)) < 0.01);
});

test('hitch taxes are the hitch share of a year at this pace', () => {
  const x = estimateTaxes(1000, 52000, { statePct: 5 });
  assert.equal(x.federal, Math.round(federalYearTax(52000) / 52 * 100) / 100);
  assert.equal(x.socialSecurity, 62); assert.equal(x.medicare, 14.5); assert.equal(x.state, 50);
  assert.equal(estimateTaxes(0, 0).total, 0);
});

test('take-home on the hitch card leaves per diem untaxed', async () => {
  const { hitchTotals } = await import('../web/js/hitch.js');
  const E = (d, s, e, l = 0) => ({ id: d, name: 'Me', crewId: 'me', start: `2026-${d}T${s}:00`, end: `2026-${d}T${e}:00`, lunchMin: l });
  const entries = [E('11-30', '07:00', '21:00'), E('12-01', '07:00', '21:00'), E('12-02', '06:30', '17:30', 30), E('12-03', '06:30', '11:30'), E('12-04', '06:30', '17:30', 30), E('12-05', '06:30', '13:30')];
  const settings = { payRate: 31, perDiem: 30, hitchOn: 17, hitchOff: 4, taxFiling: 'single', stateTaxPct: '' };
  const t = hitchTotals({ settings, timeEntries: entries, shots: [] }, '2026-11-30', '2026-12-16', { now: new Date('2026-12-05T14:00:00'), today: '2026-12-05' });
  assert.equal(t.wages, 2216.5); assert.equal(t.pay, 2396.5);
  assert.equal(t.taxes.medicare, 32.14);
  assert.ok(t.taxes.federal > 250 && t.taxes.federal < 350, String(t.taxes.federal));
  assert.equal(t.takeHome, Math.round((t.pay - t.taxes.total) * 100) / 100);
  const off = hitchTotals({ settings: { ...settings, taxFiling: '' }, timeEntries: entries, shots: [] }, '2026-11-30', '2026-12-16', { now: new Date('2026-12-05T14:00:00'), today: '2026-12-05' });
  assert.equal(off.taxes, null);
});
