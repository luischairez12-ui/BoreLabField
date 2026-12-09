import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPin, validPin, newPinSettings, checkPin, hasPin, lockoutMs } from '../web/js/pin.js';

test('PIN must be exactly 4 digits', () => {
  assert.ok(validPin('0427'));
  for (const bad of ['', '123', '12345', 'abcd', '12a4', null]) assert.ok(!validPin(bad), String(bad));
});

test('hash is stable, salted, and never the PIN itself', () => {
  assert.equal(hashPin('1234', 's'), hashPin('1234', 's'));
  assert.notEqual(hashPin('1234', 's'), hashPin('1234', 't'));
  assert.notEqual(hashPin('1234', 's'), hashPin('1235', 's'));
  assert.ok(!hashPin('1234', 's').includes('1234'));
});

test('checkPin accepts only the right PIN', () => {
  const st = newPinSettings('2580');
  assert.ok(hasPin(st));
  assert.ok(checkPin(st, '2580'));
  assert.ok(!checkPin(st, '0000'));
  assert.ok(!checkPin({}, '2580'));
  assert.ok(!hasPin({}));
});

test('wrong tries slow down after 5', () => {
  assert.equal(lockoutMs(4), 0);
  assert.equal(lockoutMs(5), 30000);
  assert.equal(lockoutMs(6), 60000);
  assert.equal(lockoutMs(20), 300000);
});
