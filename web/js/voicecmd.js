// Turns what the operator says into a rod reading or a command. Pure, tested in Node.
// Examples it understands:
//   "rod 12 four foot six"         → rod 12, 54 in
//   "48 inches"                    → next rod, 48 in
//   "rod 13 5 2 pitch minus 3"     → rod 13, 62 in, pitch -3
//   "six feet note crossing gas"   → next rod, 72 in, note "crossing gas"
//   "undo", "read back", "how deep", "stop"

const WORDS = { zero: 0, oh: 0, one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, ate: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, half: 0.5 };

/** "twenty five" → "25", "a half" → "0.5", keeps everything else. */
export function wordsToNumbers(text) {
  const toks = String(text || '').toLowerCase().replace(/[,?!]/g, ' ').replace(/(\d)\s*-\s*(\d)/g, '$1 $2').split(/\s+/).filter(Boolean);
  const SOUNDALIKE = new Set(['to', 'too', 'for', 'won', 'ate', 'oh']);
  const UNIT = /^(foot|feet|ft|inch|inches|in)$/;
  const isNum = (t, prev, next) => t in WORDS && (!SOUNDALIKE.has(t) || /^(rod|road|pitch|minus)$/.test(prev || '') || UNIT.test(next || ''));
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], prev = toks[i - 1], next = toks[i + 1];
    if (t === 'a' && next === 'half') continue;
    if (!isNum(t, prev, next)) { out.push(t); continue; }
    let n = WORDS[t];
    if (n === 100 && /^\d+$/.test(out[out.length - 1] || '')) { out.push(String(Number(out.pop()) * 100)); continue; }
    if (n >= 20 && n < 100 && WORDS[next] > 0 && WORDS[next] < 10 && !SOUNDALIKE.has(next)) n += WORDS[toks[++i]];
    out.push(String(n));
  }
  return out.join(' ');
}

export function parseVoice(text) {
  const raw = String(text || '').trim();
  const t = wordsToNumbers(raw).replace(/(\d)\s*(?:'|’)\s*/g, '$1 ft ').replace(/(\d)\s*"/g, '$1 in ');
  if (!t) return { kind: 'none' };
  if (/^(undo|delete( that| last)?|scratch that|remove( that| last)?)$/.test(t)) return { kind: 'undo' };
  if (/^(stop|quit|done|end|exit|stop listening)( voice| log)?$/.test(t)) return { kind: 'stop' };
  if (/(read( it)? back|repeat|last (one|reading)|what was (that|the last))/.test(t)) return { kind: 'readback' };
  if (/(how deep|deepest|summary|status|where am i|how many rods)/.test(t)) return { kind: 'summary' };

  let rest = t, note = '';
  const nm = rest.match(/\b(?:note|notes)\b\s*(.*)$/);
  if (nm) { note = nm[1].trim(); rest = rest.slice(0, nm.index).trim(); }
  let pitch = '';
  const pm = rest.match(/\bpitch\s*(minus|negative|-|plus|positive|\+)?\s*(\d+(?:\.\d+)?)/);
  if (pm) { pitch = Number(pm[2]) * (/minus|negative|-/.test(pm[1] || '') ? -1 : 1); rest = (rest.slice(0, pm.index) + rest.slice(pm.index + pm[0].length)).trim(); }
  let rod = '';
  const rm = rest.match(/\b(?:rod|rods|road|rob|rot|number)\s*#?\s*(\d+)/);
  if (rm) { rod = Number(rm[1]); rest = (rest.slice(0, rm.index) + rest.slice(rm.index + rm[0].length)).trim(); }
  rest = rest.replace(/\b(depth|deep|at|is|and|i'm|im|reading|locator|the)\b/g, ' ').replace(/\s+/g, ' ').trim();

  let depthIn = null, m;
  if ((m = rest.match(/^(\d+(?:\.\d+)?)\s*(?:ft|foot|feet)\s*(?:(\d+(?:\.\d+)?)\s*(?:in|inch|inches)?)?$/))) depthIn = Number(m[1]) * 12 + (m[2] ? Number(m[2]) : 0);
  else if ((m = rest.match(/^(\d+(?:\.\d+)?)\s*(?:in|inch|inches)$/))) depthIn = Number(m[1]);
  else if ((m = rest.match(/^(\d+)\s+(\d+(?:\.\d+)?)$/)) && Number(m[2]) < 12) depthIn = Number(m[1]) * 12 + Number(m[2]);
  else if ((m = rest.match(/^(\d+(?:\.\d+)?)$/))) depthIn = Number(m[1]) <= 25 ? Number(m[1]) * 12 : Number(m[1]); // "6" = 6 ft, "48" = 48 in
  if (depthIn != null && (m?.[2] && Number(m[2]) >= 12)) depthIn = null;

  if (depthIn == null && !note && pitch === '') return { kind: 'unknown', text: raw };
  return { kind: 'reading', rod, depthIn: depthIn == null ? null : Math.round(depthIn), pitch, note, text: raw };
}

/** What the phone says back after saving, short so it is easy to hear over the rig. */
export function sayReading(r) {
  const parts = [];
  if (r.rod !== '' && r.rod != null) parts.push('Rod ' + r.rod);
  if (r.depthIn != null) { const ft = Math.floor(r.depthIn / 12), inch = r.depthIn % 12; parts.push(ft + (ft === 1 ? ' foot' : ' feet') + (inch ? ' ' + inch : '')); }
  if (r.pitch !== '' && r.pitch != null) parts.push('pitch ' + (r.pitch < 0 ? 'minus ' : '') + Math.abs(r.pitch));
  if (r.note) parts.push('note saved');
  return parts.join(', ') + '.';
}
