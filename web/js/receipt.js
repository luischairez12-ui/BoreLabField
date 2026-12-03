// Reads the store, date and total from the text of a receipt photo.
// The text comes from the phone's built-in text reader (no internet). Always shown to the
// user to check before saving. Pure function, tested in Node.

const AMOUNT = /\$?\s*(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})\b/g;
const amountsIn = (line) => [...line.matchAll(AMOUNT)].map((m) => Number(m[1].replace(/,/g, '') + '.' + m[2]));

export function parseReceipt(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = { vendor: '', amount: null, date: '' };
  if (!lines.length) return out;

  // Total: the last line that says total / amount due / balance (but not subtotal), else the largest amount.
  const totalLine = /\b(grand\s*total|total\s*due|amount\s*due|balance\s*due|total|amount|balance)\b/i;
  let found = null;
  lines.forEach((l, i) => {
    if (!totalLine.test(l) || /sub\s*-?\s*total|tax|savings|change|tip/i.test(l)) return;
    const here = amountsIn(l), next = here.length ? here : amountsIn(lines[i + 1] || '');
    if (next.length) found = next[next.length - 1];
  });
  const all = lines.flatMap(amountsIn);
  out.amount = found ?? (all.length ? Math.max(...all) : null);

  // Date: 11/28/2026, 11-28-26, 2026-11-28
  for (const l of lines) {
    let m = l.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
    if (m) { out.date = m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'); break; }
    m = l.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})\b/);
    if (m && Number(m[1]) <= 12 && Number(m[2]) <= 31) {
      const y = m[3].length === 2 ? '20' + m[3] : m[3];
      out.date = y + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0'); break;
    }
  }

  // Store: first line near the top that is mostly letters.
  for (const l of lines.slice(0, 6)) {
    const letters = (l.match(/[a-z]/gi) || []).length;
    if (letters >= 3 && letters / l.length > 0.5 && !/welcome|receipt|thank|customer|copy|store\s*#|\.(bmp|png|jpe?g|gif)\b|logo/i.test(l)) { out.vendor = l.replace(/\s{2,}/g, ' ').slice(0, 60); break; }
  }
  return out;
}

export function guessCategory(text) {
  const t = String(text || '').toLowerCase();
  if (/fuel|gas|diesel|unleaded|pump\s*#|gallons?|shell|chevron|exxon|marathon|speedway|wawa|racetrac|sunoco|circle k|pilot|love'?s/.test(t)) return 'Fuel';
  if (/bentonite|polymer|drilling fluid|mud/.test(t)) return 'Mud';
  if (/hdpe|conduit|pipe/.test(t)) return 'Pipe';
  if (/hose|filter|hydraulic|parts|napa|autozone|o'?reilly|advance auto/.test(t)) return 'Parts';
  if (/mcdonald|wendy|burger|subway|taco|pizza|chick|restaurant|grill|diner|cafe/.test(t)) return 'Food';
  if (/home depot|lowe'?s|harbor freight|tool/.test(t)) return 'Tools';
  return 'Other';
}
