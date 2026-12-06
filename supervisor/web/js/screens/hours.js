// Everyone's hours, every crew: this week, last week, or each crew's current hitch.

import * as store from '../store.js';
import * as sync from '../sync.js';
import { peopleHours, weekStart, addDays } from '../summary.js';
import { dot, rotationText } from '../common.js';
import { hoursTable, fmtD } from './crews.js';
import { hitchInfo } from '../shared/hitch.js';
import { esc, today, fmt } from '../shared/util.js';

const ICON = '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>';
let range = 'week';

function rangeFor(crew) {
  const t = today(), wk = weekStart(t);
  if (range === 'week') return { from: wk, to: t, text: 'Week of ' + fmtD(wk) };
  if (range === 'last') return { from: addDays(wk, -7), to: addDays(wk, -1), text: 'Week of ' + fmtD(addDays(wk, -7)) };
  const r = store.rotationOf(crew), h = r && hitchInfo(t, r);
  if (!h) return null;
  return { from: h.hitchStart, to: h.onHitch ? t : h.hitchEnd, text: (h.onHitch ? 'This hitch, ' : 'Last hitch, ') + fmtD(h.hitchStart) + ' to ' + fmtD(h.hitchEnd) };
}

export default {
  id: 'hours', title: 'Hours', blurb: 'Everyone\'s time', icon: ICON,
  render(el, ctx) {
    const now = new Date(), st = store.get().settings;
    let h = '<div class="seg three">' + [['week', 'This week'], ['last', 'Last week'], ['hitch', 'This hitch']].map(([k, n]) => '<button data-r="' + k + '" aria-pressed="' + (range === k) + '">' + n + '</button>').join('') + '</div>';
    const list = store.get().crews;
    if (!list.length) h += '<div class="card"><p class="sub">Add a crew on the Crews screen to see their hours.</p></div>';
    let all = 0, people = 0, flags = 0;
    for (const c of list) {
      const r = rangeFor(c);
      h += '<div class="card"><div class="between"><h3>' + dot(c.code) + esc(c.label) + '</h3><span class="sub">' + esc(r ? r.text : '') + '</span></div>';
      if (!r) { h += '<p class="sub">Set this crew\'s rotation on its crew page to total by hitch.</p></div>'; continue; }
      const ph = peopleHours(sync.data(c.code), r.from, r.to, { now, otAfter: st.otAfter });
      all += ph.reduce((a, p) => a + p.hours, 0); people += ph.length; flags += ph.filter((p) => p.long.length).length;
      h += hoursTable(ph, null) + (range === 'hitch' ? '<p class="sub">' + esc(rotationText(c)) + '</p>' : '') + '</div>';
    }
    if (list.length) h = '<div class="card"><div class="stats3"><div><b>' + fmt(all, 1) + '</b><small>hours</small></div><div><b>' + people + '</b><small>people</small></div><div><b' + (flags ? ' class="bad-text"' : '') + '>' + flags + '</b><small>to check</small></div></div><p class="sub">Overtime is over ' + st.otAfter + ' hours Monday to Sunday. A single clock-in over 16 hours is flagged red.</p></div>' + h;
    el.innerHTML = h;
    el.onclick = (e) => { const b = e.target.closest('[data-r]'); if (b) { range = b.dataset.r; ctx.render({}); } };
  },
};
