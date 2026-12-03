import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReceipt, guessCategory } from '../web/js/receipt.js';

test('fuel receipt', () => {
  const text = `WELCOME
SPEEDWAY 1234
LABELLE FL
11/27/2026 07:12
PUMP # 4
DIESEL 42.118 GAL
PRICE/GAL $3.899
FUEL TOTAL $164.22
SUBTOTAL 164.22
TAX 0.00
TOTAL $164.22
DEBIT 164.22`;
  const r = parseReceipt(text);
  assert.equal(r.vendor, 'SPEEDWAY 1234');
  assert.equal(r.amount, 164.22);
  assert.equal(r.date, '2026-11-27');
  assert.equal(guessCategory(text), 'Fuel');
});

test('parts receipt with total on next line and thousands', () => {
  const r = parseReceipt('Hydraulic Supply Co\n2026-11-25\nHose assy 1/2  96.40\nCoupler 1,104.10\nSubtotal 1,200.50\nTax 84.04\nAMOUNT DUE\n$1,284.54');
  assert.equal(r.amount, 1284.54);
  assert.equal(r.date, '2026-11-25');
  assert.equal(r.vendor, 'Hydraulic Supply Co');
});

test('no total word falls back to largest amount', () => {
  assert.equal(parseReceipt('Shop\n5.00\n12.50').amount, 12.5);
  assert.deepEqual(parseReceipt(''), { vendor: '', amount: null, date: '' });
});

test('skips logo file names printed on the receipt', () => {
  assert.equal(parseReceipt('ONE9 LOgo1.bmp\nONE9 Fuel Network #1182\nTOTAL 106.00').vendor, 'ONE9 Fuel Network #1182');
});
