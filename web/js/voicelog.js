// Hands-free rod-by-rod log screen.
// In the phone app: press the headset's play/pause button (or tap the big button), hear a beep,
// say "rod 12, 4 foot 6". The phone saves it with your GPS spot and reads it back.
// In a browser it uses the browser's own speech, where there is one, for testing.

import * as store from './store.js';
import { parseVoice, sayReading } from './voicecmd.js';
import { gps, toast } from './ui.js';
import { esc, uid, nowIso, depthText } from './util.js';

const native = () => window.BoreLabVoice;
let st = null; // { shotId, el, added: [], status, ctx }

export const voiceAvailable = () => !!native() || !!(window.SpeechRecognition || window.webkitSpeechRecognition);

function shot() { return store.get().shots.find((s) => s.id === st?.shotId); }
const nextRod = (s) => (s.readings || []).reduce((m, r) => Math.max(m, Number(r.rod) || 0), 0) + 1;

function say(text) {
  if (native()) native().speak(text, 'say');
  else if (window.speechSynthesis) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(text)); }
}

function draw() {
  if (!st) return;
  const s = shot();
  if (!s) { closeVoice(); return; }
  const list = [...(s.readings || [])].sort((a, b) => (Number(b.rod) || 0) - (Number(a.rod) || 0)).slice(0, 6);
  const hm = !!store.get().settings.voiceHeadsetMic;
  const label = { off: 'Starting…', idle: 'Press your headset button<br>or tap here', ready: 'Listening…', thinking: 'Got it…', saving: 'Saving…' }[st.status] || 'Tap to talk';
  st.el.innerHTML = '<div class="voice-in"><div class="between"><div><h3>Voice log</h3><b>' + esc(s.name) + '</b></div><button class="btn ghost small" data-v="close">Done</button></div>' +
    '<button class="talk ' + esc(st.status) + '" data-v="talk" aria-label="Talk"><span class="mic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></span><span>' + label + '</span></button>' +
    '<div class="heard">' + (st.heard ? '“' + esc(st.heard) + '”' : 'Next: rod ' + nextRod(s)) + '</div>' +
    '<div class="sub">Say: <b>rod 12, 4 foot 6</b> · <b>pitch minus 2</b> · <b>note crossing gas</b> · <b>undo</b> · <b>read back</b> · <b>how deep</b> · <b>stop</b></div>' +
    '<div class="list">' + list.map((r) => '<div class="it"><span><b>Rod ' + esc(r.rod) + ' · ' + esc(depthText(r.depthIn)) + '</b><small>' + esc([r.pitch !== '' && r.pitch != null ? 'pitch ' + r.pitch + '%' : '', r.note, r.lat === '' ? 'no GPS' : ''].filter(Boolean).join(' · ')) + '</small></span></div>').join('') + '</div>' +
    (native() ? '<label class="check"><input type="checkbox" data-v="hsmic"' + (hm ? ' checked' : '') + '> Use my Bluetooth headset\'s microphone</label>' : '') +
    '<p class="sub">The screen stays on while this is open. Nothing listens until you press the button.</p></div>';
}

async function heard(alts) {
  const s = shot();
  if (!s) return;
  let cmd = { kind: 'unknown' };
  for (const a of alts) { const c = parseVoice(a); if (c.kind !== 'unknown' && c.kind !== 'none') { cmd = c; break; } }
  st.heard = alts[0] || '';
  if (cmd.kind === 'stop') { say('Voice log off.'); closeVoice(); return; }
  if (cmd.kind === 'undo') {
    const id = st.added.pop();
    if (!id) { say('Nothing to undo.'); st.status = 'idle'; draw(); return; }
    const r = (s.readings || []).find((x) => x.id === id);
    store.update((x) => { const y = x.shots.find((q) => q.id === s.id); y.readings = y.readings.filter((q) => q.id !== id); });
    say('Removed rod ' + (r?.rod ?? '') + '.'); st.status = 'idle'; draw(); st.ctx?.render?.(); return;
  }
  if (cmd.kind === 'readback') {
    const last = [...(s.readings || [])].sort((a, b) => (Number(b.rod) || 0) - (Number(a.rod) || 0))[0];
    say(last ? sayReading(last) : 'No readings yet.'); st.status = 'idle'; draw(); return;
  }
  if (cmd.kind === 'summary') {
    const rs = s.readings || [];
    const deep = rs.reduce((m, r) => (r.depthIn > (m?.depthIn ?? -1) ? r : m), null);
    say(rs.length ? rs.length + ' rods logged. Deepest ' + sayReading({ depthIn: deep.depthIn }).replace('.', '') + ' at rod ' + deep.rod + '.' : 'No readings yet.');
    st.status = 'idle'; draw(); return;
  }
  if (cmd.kind === 'reading' && cmd.depthIn == null) {
    // Only a note or a pitch: add it to the last reading.
    const id = st.added[st.added.length - 1];
    if (!id) { say('Say the depth first.'); st.status = 'idle'; draw(); return; }
    store.update((x) => { const r = x.shots.find((q) => q.id === s.id).readings.find((q) => q.id === id); if (cmd.note) r.note = [r.note, cmd.note].filter(Boolean).join('; '); if (cmd.pitch !== '') r.pitch = cmd.pitch; });
    say(cmd.note ? 'Note added.' : 'Pitch ' + cmd.pitch + ' added.'); st.status = 'idle'; draw(); st.ctx?.render?.(); return;
  }
  if (cmd.kind !== 'reading') { say('Did not catch that. Say rod number and depth.'); st.status = 'idle'; draw(); return; }
  st.status = 'saving'; draw();
  const pos = await gps({ timeout: 5000 });
  const rod = cmd.rod === '' ? nextRod(s) : cmd.rod;
  const rec = { id: uid(), at: nowIso(), lat: pos?.lat ?? '', lon: pos?.lon ?? '', accuracy: pos?.accuracy ?? null, rod, depthIn: cmd.depthIn, depthText: depthText(cmd.depthIn), pitch: cmd.pitch, note: cmd.note, voice: cmd.text };
  store.update((x) => {
    const y = x.shots.find((q) => q.id === s.id);
    y.readings = (y.readings || []).filter((q) => Number(q.rod) !== rod || !rod); // saying a rod again replaces it
    y.readings.push(rec);
    if (y.status === 'todo') { y.status = 'drilling'; y.startedAt = y.startedAt || nowIso(); }
  });
  st.added.push(rec.id);
  if (navigator.vibrate) navigator.vibrate(80);
  say(sayReading(rec) + (pos ? '' : ' No GPS.'));
  st.status = 'idle'; draw(); st.ctx?.render?.();
}

// Native callbacks
window.BoreLabVoiceNative = {
  onState(json) {
    const o = JSON.parse(json || '{}');
    if (!st) return;
    if (o.error) { toast(o.error, 6000); closeVoice(true); return; }
    if (o.active) { st.status = 'idle'; draw(); say('Voice log on. Press your button and say the rod and depth.'); }
  },
  onButton() {},
  onListening(what) { if (st) { st.status = what; draw(); } },
  onHeard(json) { const o = JSON.parse(json || '{}'); heard((o.all && o.all.length ? o.all : [o.best || '']).filter(Boolean)); },
  onError(why) {
    if (!st) return;
    st.status = 'idle'; draw();
    if (why === 'nothing') say('Did not hear anything.');
    else if (why === 'network') say('Speech needs the offline English pack. Check Google speech settings.');
    else if (why === 'permission') toast('Microphone permission is off for BoreLab Field.');
  },
  onSpoken() {},
};

let webRec = null;
function listen() {
  if (native()) { native().listen(); return; }
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) { toast('Voice logging needs the Android app, or Safari with Siri turned on.'); return; }
  webRec = new R(); webRec.lang = 'en-US'; webRec.maxAlternatives = 3;
  webRec.onstart = () => window.BoreLabVoiceNative.onListening('ready');
  webRec.onresult = (e) => heard([...e.results[0]].map((x) => x.transcript));
  webRec.onerror = () => window.BoreLabVoiceNative.onError('nothing');
  webRec.start();
}

export function openVoice(ctx, shotId) {
  if (!voiceAvailable()) { toast('Voice logging needs the Android app, or Safari with Siri turned on.'); return; }
  closeVoice(true);
  const el = document.createElement('div');
  el.className = 'voice'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Voice log');
  document.getElementById('app').appendChild(el);
  st = { shotId, el, added: [], status: native() ? 'off' : 'idle', ctx, heard: '' };
  el.onclick = (e) => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (v === 'close') closeVoice();
    if (v === 'talk') listen();
  };
  el.onchange = (e) => {
    if (e.target.dataset.v === 'hsmic') { store.update((x) => { x.settings.voiceHeadsetMic = e.target.checked; }); toast('Close and reopen voice log to switch microphones.'); }
  };
  // For testing in a browser: space bar acts like the headset button.
  el.onkeydown = (e) => { if (e.key === ' ' && !native()) { e.preventDefault(); listen(); } };
  draw();
  if (native()) native().start(!!store.get().settings.voiceHeadsetMic);
}

export function closeVoice(silent = false) {
  if (!st) return;
  if (native()) native().stop();
  webRec?.abort?.();
  st.el.remove();
  st = null;
}

// Test hook: lets the browser smoke test feed text as if it was heard.
export const _heardForTest = (text) => heard([text]);
