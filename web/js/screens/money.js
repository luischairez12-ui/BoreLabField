import * as store from '../store.js';
import * as A from '../actions.js';
import { allReceipts } from '../media.js';
import { toast, form, photoViewer, actionSheet } from '../ui.js';
import { esc, dayOf, timeOf, fmt } from '../util.js';
import { money, locked, unlockChip } from '../paylock.js';
import { entryMinutes, ownEntries, myMinutesByDay, LONG_SHIFT_MIN } from '../hours.js';

const ICON = '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v.01M18 15v.01"/>';
let seg = 'hours', weekOffset = 0;

function weekDays() {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7) + weekOffset * 7);
  return Array.from({ length: 7 }, (_, i) => { const x = new Date(mon); x.setDate(mon.getDate() + i); return dayOf(x); });
}


/** End time, with the weekday when the shift ended on a later day (so a forgotten clock-out is easy to spot). */
const endLabel = (t) => !t.end ? 'now' : (dayOf(t.end) !== dayOf(t.start) ? new Date(t.end).toLocaleDateString(undefined, { weekday: 'short' }) + ' ' : '') + timeOf(t.end);

function hoursView() {
  const days = weekDays();
  const s = store.get();
  const who = { myName: s.settings.crewSync?.myName, deviceId: store.deviceId() };
  const myByDay = myMinutesByDay(s.timeEntries, who);
  const { entries: mineList } = ownEntries(s.timeEntries, who);
  const mineIds = new Set(mineList.map((t) => t.id));
  const rows = days.map((d) => {
    const entries = s.timeEntries.filter((t) => dayOf(t.start) === d).sort((a, b) => (mineIds.has(b.id) - mineIds.has(a.id)) || String(a.start).localeCompare(String(b.start)));
    const names = new Set(entries.map((t) => t.name || 'Me'));
    const long = entries.filter((t) => entryMinutes(t) > LONG_SHIFT_MIN);
    return { d, entries, names, long, min: myByDay[d] || 0 };
  });
  const total = rows.reduce((a, r) => a + r.min, 0) / 60;
  const otAfter = Number(s.settings.otAfter ?? 40);
  const crewMin = rows.reduce((a, r) => a + r.entries.filter((t) => !mineIds.has(t.id)).reduce((b, t) => b + entryMinutes(t), 0), 0);
  const label = new Date(days[0] + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' to ' + new Date(days[6] + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  let h = '<div class="card"><div class="between"><button class="menu" data-week="-1" aria-label="Previous week">‹</button><div style="text-align:center"><h3>' + esc(label) + '</h3><div class="big">' + fmt(total, 1) + ' hrs</div></div><button class="menu" data-week="1" aria-label="Next week"' + (weekOffset >= 0 ? ' disabled' : '') + '>›</button></div>' +
    '<div class="center"><span class="pill ' + (total > otAfter ? 'warn' : 'good') + '">' + (total > otAfter ? fmt(total - otAfter, 1) + ' hrs overtime' : 'Under ' + fmt(otAfter, 0)) + '</span>' + (crewMin && mineIds.size ? '<div class="sub">Crew hours (not in your total): ' + fmt(crewMin / 60, 1) + ' hrs</div>' : '') + '</div><div class="list">';
  for (const r of rows) {
    const label2 = new Date(r.d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    const first = r.entries[0];
    h += '<button class="it" data-day="' + r.d + '"><span><b>' + esc(label2) + '</b><small>' + (first ? esc(timeOf(first.start)) + ' to ' + esc(endLabel(first)) + (first.lunchMin ? ' · ' + first.lunchMin + ' min lunch' : '') + (r.names.size > 1 ? ' · ' + r.names.size + ' people' : '') : 'Off') + r.long.map((t) => '<br><span class="danger-text">⚠ ' + esc(t.name || 'Me') + ': ' + fmt(entryMinutes(t) / 60, 0) + ' h on one clock-in. Tap to fix.</span>').join('') + '</small></span><b class="num">' + fmt(r.min / 60, 1) + ' h ›</b></button>';
  }
  h += '</div><span class="sub">Tap a day to fix its times.</span><button class="btn" data-addhours>+ Add missed hours</button><button class="btn ghost" data-copy>Copy timesheet</button><span class="sub">Copies the week as rows you can paste into a text or spreadsheet.</span></div>';
  return h;
}

function timesheetText() {
  const s = store.get(), days = weekDays();
  const lines = ['Date,Name,Start,End,Lunch (min),Hours,Job'];
  for (const t of s.timeEntries.filter((x) => days.includes(dayOf(x.start)))) lines.push([dayOf(t.start), t.name || 'Me', timeOf(t.start), t.end ? timeOf(t.end) : '', t.lunchMin || 0, (entryMinutes(t) / 60).toFixed(2), (s.jobs.find((j) => j.id === t.jobId)?.name || '').replace(/,/g, ' ')].join(','));
  return lines.join('\n');
}

async function receiptsView() {
  const list = (await allReceipts()).sort((a, b) => String(b.receiptDate || b.addedAt).localeCompare(String(a.receiptDate || a.addedAt)));
  const month = dayOf(new Date()).slice(0, 7);
  const thisMonth = list.filter((r) => String(r.receiptDate || dayOf(r.addedAt)).startsWith(month));
  const total = thisMonth.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const jobName = (id) => store.get().jobs.find((j) => j.id === id)?.name || '';
  return '<div class="card"><div class="between"><div><h3>This month</h3><div class="big">' + money(total) + '</div></div><span class="sub">' + thisMonth.length + ' receipts</span></div>' + (locked() ? unlockChip('Amounts hidden · tap to show') : '') + '<button class="btn" data-receipt>Snap a receipt</button></div>' +
    '<div class="card"><h3>All receipts</h3>' + (list.length ? '<div class="list">' + list.map((r) => '<button class="it" data-r="' + esc(r.id) + '"><span><b>' + esc(r.vendor || 'Receipt') + '</b><small>' + esc([r.receiptDate || dayOf(r.addedAt), r.category, jobName(r.jobId)].filter(Boolean).join(' · ')) + '</small></span><b class="num">' + money(r.amount) + '</b></button>').join('') + '</div>' : '<p class="sub">No receipts yet.</p>') + '</div>';
}

export default {
  id: 'money', title: 'Money', blurb: 'Hours and receipts', icon: ICON,
  fabTitle: 'Add',
  async render(el, ctx) {
    const segs = '<div class="seg two">' + [['hours', 'Hours'], ['receipts', 'Receipts']].map(([k, t]) => '<button data-seg="' + k + '" aria-pressed="' + (seg === k) + '">' + t + '</button>').join('') + '</div>';
    el.innerHTML = segs + (seg === 'hours' ? hoursView() : await receiptsView());
    el.onclick = async (e) => {
      const sg = e.target.closest('[data-seg]');
      if (sg) { seg = sg.dataset.seg; ctx.render(); return; }
      const wk = e.target.closest('[data-week]');
      if (wk && !wk.disabled) { weekOffset += Number(wk.dataset.week); ctx.render(); return; }
      if (e.target.closest('[data-receipt]')) { A.addReceipt(ctx); return; }
      if (e.target.closest('[data-addhours]')) { A.editHours(ctx); return; }
      const dy = e.target.closest('[data-day]');
      if (dy) {
        const list = store.get().timeEntries.filter((t) => dayOf(t.start) === dy.dataset.day).sort((a, b) => String(a.start).localeCompare(String(b.start)));
        if (!list.length) { A.editHours(ctx, null, dy.dataset.day); return; }
        actionSheet('Fix hours', [
          ...list.map((t) => ({ label: (t.name || 'Me') + ' · ' + timeOf(t.start) + ' to ' + endLabel(t), icon: '✎', run: () => A.editHours(ctx, t) })),
          { label: 'Add hours this day', icon: '+', hot: true, run: () => A.editHours(ctx, null, dy.dataset.day) },
        ]);
        return;
      }
      if (e.target.closest('[data-copy]')) {
        const text = timesheetText();
        try { await navigator.clipboard.writeText(text); toast('Timesheet copied.'); }
        catch (_) { await form('Timesheet', [{ id: 't', label: 'Select all and copy', type: 'textarea', value: text }], { submit: 'Done' }); }
        return;
      }
      const r = e.target.closest('[data-r]');
      if (r) {
        const rec = (await allReceipts()).find((x) => x.id === r.dataset.r);
        if (rec?.dataUrl && String(rec.dataUrl).startsWith('data:image/')) photoViewer(rec.dataUrl, (rec.vendor || 'Receipt') + ' · ' + money(rec.amount), false);
        else toast((rec?.vendor || 'Receipt') + ' · ' + money(rec?.amount) + (rec?.notes ? ' · ' + rec.notes : ''));
      }
    };
  },
  fab: (ctx) => [
    { label: 'Snap receipt', icon: '$', hot: true, run: () => A.addReceipt(ctx) },
    { label: A.clockedIn().length ? 'Clock out' : 'Clock in', icon: '⏱', run: () => A.clockInOut(ctx) },
    { label: 'Add missed hours', icon: '+', run: () => A.editHours(ctx) },
  ],
};
