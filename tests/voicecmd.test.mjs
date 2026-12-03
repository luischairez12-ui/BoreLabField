import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVoice, sayReading, wordsToNumbers } from '../web/js/voicecmd.js';

test('number words', () => {
  assert.equal(wordsToNumbers('rod twenty five'), 'rod 25');
  assert.equal(wordsToNumbers('six feet four'), '6 feet 4');
});

test('readings', () => {
  assert.deepEqual(pick(parseVoice('rod 12 four foot six')), { kind: 'reading', rod: 12, depthIn: 54, pitch: '' });
  assert.deepEqual(pick(parseVoice('48 inches')), { kind: 'reading', rod: '', depthIn: 48, pitch: '' });
  assert.deepEqual(pick(parseVoice('rod 13 5 2 pitch minus 3')), { kind: 'reading', rod: 13, depthIn: 62, pitch: -3 });
  assert.deepEqual(pick(parseVoice("Rod 7, 6'4")), { kind: 'reading', rod: 7, depthIn: 76, pitch: '' });
  assert.deepEqual(pick(parseVoice('road nine depth six feet')), { kind: 'reading', rod: 9, depthIn: 72, pitch: '' });
  assert.equal(parseVoice('6').depthIn, 72);
  const n = parseVoice('six feet note crossing gas');
  assert.equal(n.depthIn, 72); assert.equal(n.note, 'crossing gas');
});

test('commands and junk', () => {
  assert.equal(parseVoice('undo').kind, 'undo');
  assert.equal(parseVoice('scratch that').kind, 'undo');
  assert.equal(parseVoice('read back').kind, 'readback');
  assert.equal(parseVoice('how deep').kind, 'summary');
  assert.equal(parseVoice('stop').kind, 'stop');
  assert.equal(parseVoice('hey what is up').kind, 'unknown');
  assert.equal(parseVoice('').kind, 'none');
});

test('say back', () => {
  assert.equal(sayReading({ rod: 12, depthIn: 54, pitch: -2, note: '' }), 'Rod 12, 4 feet 6, pitch minus 2.');
});

function pick(r) { return { kind: r.kind, rod: r.rod, depthIn: r.depthIn, pitch: r.pitch }; }

test('sound-alikes only count as numbers next to rod or a unit', () => {
  assert.equal(wordsToNumbers('rod for'), 'rod 4');
  assert.equal(wordsToNumbers('go to the box'), 'go to the box');
  assert.equal(parseVoice('rod to for feet').depthIn, 48);
});
