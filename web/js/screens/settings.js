import * as store from '../store.js';
import * as A from '../actions.js';
import * as B from '../backup.js';
import { form, toast, gps, confirmSheet, actionSheet } from '../ui.js';
import { esc, uid, dayOf, timeOf } from '../util.js';
import { isIOS, installed } from '../pwa.js';
import * as CS from '../crewsync.js';
import { showCode } from '../crewmerge.js';
import { APP_VERSION } from '../version.js';
import * as PL from '../paylock.js';

const ICON = '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>';
const TITLES = ['Operator', 'Locator', 'Foreman', 'Laborer', 'Truck driver', 'Vac truck', 'Owner', 'Other'];

async function editCrew(ctx, c = null) {
  const v = await form(c ? 'Edit crew member' : 'Add crew member', [
    { id: 'name', label: 'Name', value: c?.name || '', required: true },
    { id: 'title', label: 'Job title', type: 'select', value: c?.title || 'Operator', options: [...new Set([...(c?.title ? [c.title] : []), ...TITLES])] },
    { id: 'phone', label: 'Phone (optional)', type: 'tel', value: c?.phone || '' },
  ]);
  if (!v) return;
  store.update((s) => { if (c) Object.assign(s.crew.find((x) => x.id === c.id), v); else s.crew.push({ id: uid(), ...v }); });
  toast(c ? 'Saved.' : v.name + ' added to the crew.');
  ctx.render();
}

function backupCard() {
  const b = store.get().settings.backup;
  if (!B.hasDrive()) return fileBackupCard(b);
  const connected = B.driveConnected();
  const last = b.lastAt ? dayOf(b.lastAt) + ' ' + timeOf(b.lastAt) : 'never';
  return '<div class="card"><h3>Google Drive backup</h3>' + (connected
    ? '<div class="verdict ' + (b.lastError ? 'warn' : 'good') + '">' + (b.lastError ? 'Last backup failed: ' + esc(b.lastError) : 'Backing up automatically. Last backup ' + esc(last) + '.') + '</div><p class="sub">' + esc(B.driveName()) + '</p><div class="row"><button class="btn" data-a="backupnow">Back up now</button><button class="btn ghost" data-a="disconnect">Disconnect</button></div>'
    : '<p class="sub">Tap Connect, pick <b>Drive</b> in the menu, choose a folder and tap Save. After that the app keeps BoreLab-backup.json there up to date by itself, photos and receipts included.</p><button class="btn" data-a="connect">Connect Google Drive</button>') +
    '<button class="btn ghost" data-a="restore">Restore from a backup file</button><input type="file" id="restoreFile" accept="application/json,.json" hidden></div>';
}

// Crew sync: share jobs, shots, markers, hours and photos with the rest of the crew.
let memberList = null, statusOff = null;
function crewCard() {
  if (!CS.configured()) return '<div class="card"><h3>Crew sync</h3><p class="sub">Share jobs, shots, the map and hours with your crew. It needs a one-time setup in this build first (see docs/crew-sync.md).</p></div>';
  const c = CS.crewInfo(), st = CS.getStatus();
  if (!c) return '<div class="card"><h3>Crew sync</h3><p class="sub">Everyone in the crew sees the same jobs, shots, markers, hours and photos. Each phone keeps working with no signal and catches up when it gets signal. Pay, per diem, receipts and your settings stay on your own phone.</p>' +
    '<div class="row"><button class="btn" data-a="crewnew">Start a crew</button><button class="btn ghost" data-a="crewjoin">Join with a code</button></div></div>';
  const line = { connecting: ['warn', 'Connecting…'], offline: ['warn', 'No signal. Changes are saved on this phone and go out when you get signal.'], synced: ['good', st.pending ? 'Sending your changes…' : 'Up to date with the crew.'], error: ['warn', 'Sync problem: ' + st.error], removed: ['warn', st.error], off: ['warn', 'Starting…'] }[st.state] || ['warn', ''];
  const people = memberList ? '<div class="list">' + memberList.map((m) => '<div class="it"><span><b>' + esc(m.name) + '</b><small>' + (m.owner ? 'Crew owner' : 'Crew') + (m.me ? ' · this phone' : '') + '</small></span>' + (c.owner && !m.me ? '<button class="btn ghost small danger-text" data-kick="' + esc(m.uid) + '" data-name="' + esc(m.name) + '">Remove</button>' : '') + '</div>').join('') + '</div>' : '<button class="btn ghost small" data-a="crewwho">Show who is in the crew</button>';
  return '<div class="card"><h3>Crew sync · ' + esc(c.crewName) + '</h3><div class="verdict ' + line[0] + '">' + esc(line[1]) + '</div>' +
    '<p class="sub">Crew code</p><div class="between"><b class="crewcode">' + esc(showCode(c.code)) + '</b><button class="btn ghost small" data-a="crewshare">Send code</button></div>' +
    '<p class="sub">Anyone with this code can join, so only send it to your crew.</p>' + people +
    '<button class="btn ghost" data-a="crewleave">Leave the crew on this phone</button></div>';
}

// iPhone / browser: no automatic Drive link, so the backup is a file the user saves with the share sheet.
function fileBackupCard(b) {
  const days = B.daysSinceBackup();
  const last = b.lastFileAt ? dayOf(b.lastFileAt) + ' ' + timeOf(b.lastFileAt) : '';
  const state = days == null ? '<div class="verdict warn">No backup yet. Everything lives only on this phone until you save one.</div>'
    : '<div class="verdict ' + (days >= 3 ? 'warn' : 'good') + '">Last backup ' + esc(last || 'saved') + (days >= 3 ? ' (' + days + ' days ago). Time for a new one.' : '.') + '</div>';
  const install = isIOS() && !installed()
    ? '<div class="card"><h3>Put BoreLab on your Home Screen</h3><p class="sub">In Safari tap the <b>Share</b> button (square with an arrow), then <b>Add to Home Screen</b>. Open BoreLab from that icon from now on: it works with no signal, and iPhone keeps its data for good. Data saved here in Safari stays in Safari, so add it before you start logging.</p></div>' : '';
  return install + '<div class="card"><h3>Backup</h3>' + state +
    '<p class="sub">Tap Save backup, then pick <b>Save to Files</b> or <b>Drive</b>. One file holds everything, photos and receipts included. It also restores on the Android app, and an Android backup restores here.</p>' +
    '<button class="btn" data-a="savefile">Save backup</button>' +
    '<button class="btn ghost" data-a="restore">Restore from a backup file</button><input type="file" id="restoreFile" accept="application/json,.json" hidden></div>';
}

export default {
  id: 'settings', title: 'Settings', blurb: 'Crew, shop, backup', icon: ICON,
  fabTitle: 'Add',
  render(el, ctx) {
    const s = store.get(), st = s.settings;
    B.onBackupChange(() => ctx.render());
    statusOff?.(); statusOff = CS.onStatus(() => { if (el.isConnected && !el.contains(document.activeElement)) { const card = el.querySelector('.crewcard'); if (card) card.outerHTML = crewCard().replace('class="card"', 'class="card crewcard"'); } });
    el.innerHTML =
      '<div class="card"><h3>Pull-out tab side</h3><div class="seg two">' + [['right', 'Right hand'], ['left', 'Left hand']].map(([k, t]) => '<button data-side="' + k + '" aria-pressed="' + (st.side === k) + '">' + t + '</button>').join('') + '</div><span class="sub">You can also drag the tab up or down the edge. It stays where you leave it.</span></div>' +
      '<div class="card"><div class="between"><h3>Crew</h3><button class="btn ghost small" data-a="addcrew">+ Add</button></div>' +
      (s.crew.length ? '<div class="list">' + s.crew.map((c) => '<button class="it" data-crew="' + esc(c.id) + '"><span><b>' + esc(c.name) + '</b><small>' + esc([c.title || 'No title yet', c.phone].filter(Boolean).join(' · ')) + '</small></span><span class="pill acc">' + esc(c.title || 'Set title') + '</span></button>').join('') + '</div>' : '<p class="sub">No crew yet.</p>') + '</div>' +
      '<div class="card"><h3>Shop</h3><label class="f" for="shopAddress">Shop address<input id="shopAddress" type="text" value="' + esc(st.shopAddress) + '" placeholder="Type your shop address any time"></label>' +
      '<p class="sub">' + (store.shop() ? 'Shop location saved. The planner measures every job from here.' : 'The planner needs the shop\'s GPS spot to measure distance. Tap the button below when you are at the shop.') + '</p><button class="btn ghost" data-a="shopgps">' + (store.shop() ? 'Update shop location to where I am' : 'I\'m at the shop: save this spot') + '</button></div>' +
      '<div class="card"><h3>Shot planner</h3><div class="row"><label class="f" for="setupMin">Setup per shot (min)<input id="setupMin" type="number" inputmode="numeric" value="' + esc(st.setupMin) + '"></label><label class="f" for="drillFtPerHr">Drilling (ft per hour)<input id="drillFtPerHr" type="number" inputmode="numeric" value="' + esc(st.drillFtPerHr) + '"></label></div>' +
      '<div class="row"><label class="f" for="mph">Average drive speed (mph)<input id="mph" type="number" inputmode="numeric" value="' + esc(st.mph) + '"></label><label class="f" for="allowance">Extra pipe per shot (ft)<input id="allowance" type="number" inputmode="numeric" value="' + esc(st.allowance) + '"></label></div>' +
      '<div class="row"><label class="f" for="rodLengthFt">Rod length (ft)<input id="rodLengthFt" type="number" inputmode="decimal" value="' + esc(st.rodLengthFt) + '"></label></div>' +
      '<p class="sub">Distances are straight lines with ' + Math.round((st.roadFactor - 1) * 100) + '% added for roads.</p></div>' +
      '<div class="card"><div class="between"><h3>Rotation and pay</h3><button class="btn ghost small" data-a="rotation">' + (st.hitchStart ? 'Edit' : 'Set up') + '</button></div><p class="sub">' + (st.hitchStart ? esc(st.hitchOn) + ' days on, ' + esc(st.hitchOff) + ' days home, counting from ' + esc(st.hitchStart) + '.' + (st.payRate && PL.locked() ? ' Pay hidden by your PIN.' : st.payRate ? ' Rate $' + esc(st.payRate) + '/hr' + (st.perDiem ? ', per diem $' + esc(st.perDiem) + '/day' : '') + '.' + (st.taxFiling === 'single' ? ' Take-home after estimated taxes (single' + (Number(st.stateTaxPct) ? ', state ' + esc(st.stateTaxPct) + '%' : ', no state tax') + ').' : '') : '') : 'Not set yet.') + '</p>' +
        '<div class="row"><label class="f" for="otAfter">Overtime after (hours a week)<input id="otAfter" type="number" inputmode="numeric" value="' + esc(st.otAfter ?? 40) + '"></label><label class="f" for="otMultiplier">Overtime pay ×<input id="otMultiplier" type="number" inputmode="decimal" value="' + esc(st.otMultiplier ?? 1.5) + '"></label></div>' +
        '<label class="check"><input type="checkbox" id="perDiemWorkedOnly"' + (st.perDiemWorkedOnly ? ' checked' : '') + '> Per diem only on days I worked (not every hitch day)</label>' +
        (st.crewSync ? '<p class="sub">Pay and per diem stay on this phone. The crew never sees them, and the pay estimate counts only your own hours.</p>' : '') + '</div>' +
      '<div class="card"><h3>Pay privacy PIN</h3><p class="sub">' + (PL.pinSet() ? 'On. Pay, per diem, take-home and receipt amounts stay hidden until you type your PIN. Tap the lock at the top to show or hide them. It locks again when you leave the app.' : 'Hide pay, per diem, take-home and receipt amounts behind a 4-digit PIN, so nobody sees what you make when they look at your phone.') + '</p>' +
        (PL.pinSet() ? '<div class="row"><button class="btn ghost" data-a="pinchange">Change PIN</button><button class="btn ghost" data-a="pinoff">Turn off</button></div>' : '<button class="btn" data-a="pinset">Set a PIN</button>') + '</div>' +
      '<div class="card"><h3>Lunch and hours</h3><label class="check"><input type="checkbox" id="autoLunch"' + (st.autoLunch !== false ? ' checked' : '') + '> Take lunch off automatically when I clock out</label>' +
        '<div class="row"><label class="f" for="lunchMin">Lunch (minutes)<input id="lunchMin" type="number" inputmode="numeric" value="' + esc(st.lunchMin ?? 30) + '"></label><label class="f" for="lunchAfterHours">Only on shifts over (hours)<input id="lunchAfterHours" type="number" inputmode="decimal" value="' + esc(st.lunchAfterHours ?? 4) + '"></label></div>' +
        '<button class="btn ghost" data-go="money">Fix or add hours (forgot to clock in or out)</button></div>' +
      '<div class="card"><h3>End-of-day text</h3><div class="row"><label class="f" for="bossName">Boss name<input id="bossName" type="text" value="' + esc(st.bossName) + '"></label><label class="f" for="bossPhone">Boss phone<input id="bossPhone" type="tel" value="' + esc(st.bossPhone) + '"></label></div>' +
        '<label class="check"><input type="checkbox" id="dayTextOnClockOut"' + (st.dayTextOnClockOut !== false ? ' checked' : '') + '> Offer to text the day when I clock out</label><p class="sub">Your texting app opens with the summary filled in. Nothing sends until you press send.</p></div>' +
      '<div class="card"><h3>Too-close warning</h3><label class="check"><input type="checkbox" id="utilityWarn"' + (st.utilityWarn ? ' checked' : '') + '> Buzz when I walk near a marked utility</label>' +
        '<label class="f" for="utilityWarnFt">Warn inside (ft)<input id="utilityWarnFt" type="number" inputmode="numeric" value="' + esc(st.utilityWarnFt) + '"></label>' +
        '<p class="sub">Mark paint or flags on the map with + then "Marked utility". Phone GPS can be off by 10 to 30 ft, so this is a heads-up only. Always go by the paint, the flags and pot-holing.</p></div>' +
      '<div class="card"><h3>Weather</h3><label class="check"><input type="checkbox" id="rainCheck"' + (st.rainCheck !== false ? ' checked' : '') + '> Show rain in the day plan</label><p class="sub">Free forecast from Open-Meteo for your shop area. Uses the last forecast when there is no signal.</p></div>' +
      crewCard().replace('class="card"', 'class="card crewcard"') + backupCard() +
      '<div class="card"><h3>From your old app</h3>' + (s.legacy ? '<p class="sub">Your old BoreLab Field data was copied in on ' + esc(dayOf(s.legacy.importedAt)) + '. The old copy is kept too, untouched.</p>'
        : store.hasLegacy() ? '<p class="sub">Old app data was found on this phone but has not been copied in.</p><button class="btn" data-a="reimport">Copy in my old data</button>'
        : '<p class="sub">No old app data on this phone. If you had to uninstall the old app, use "Restore from a backup file" above with a backup you saved from it.</p>') + '</div>' +
      '<p class="sub" style="text-align:center">BoreLab Field v' + APP_VERSION + (CS.configured() ? ' · crew sync ready' : '') + '</p>';
    el.onchange = (e) => {
      const id = e.target.id;
      if (id === 'shopAddress') { store.update((x) => { x.settings.shopAddress = e.target.value.trim().slice(0, 250); }); toast('Shop address saved.'); }
      if (['setupMin', 'drillFtPerHr', 'mph', 'allowance', 'rodLengthFt'].includes(id)) {
        const n = Number(e.target.value);
        if (!Number.isFinite(n) || n < 0 || (id !== 'allowance' && n === 0)) { toast('Enter a number above 0.'); return; }
        store.update((x) => { x.settings[id] = n; }); toast('Saved.');
      }
      if (id === 'restoreFile' && e.target.files[0]) restore(e.target.files[0], ctx);
      if (id === 'bossName' || id === 'bossPhone') { store.update((x) => { x.settings[id] = e.target.value.trim().slice(0, 60); }); toast('Saved.'); }
      if (id === 'lunchMin' || id === 'lunchAfterHours') { const n = Number(e.target.value); if (!(n >= 0 && n <= (id === 'lunchMin' ? 240 : 24))) { toast('Enter a number from 0 to ' + (id === 'lunchMin' ? 240 : 24) + '.'); return; } store.update((x) => { x.settings[id] = n; }); toast('Saved.'); }
      if (id === 'otAfter' || id === 'otMultiplier') { const n = Number(e.target.value); if (!(n > 0 && n <= 200)) { toast('Enter a number above 0.'); return; } store.update((x) => { x.settings[id] = n; }); toast('Saved.'); }
      if (['dayTextOnClockOut', 'utilityWarn', 'rainCheck', 'autoLunch', 'perDiemWorkedOnly'].includes(id)) { store.update((x) => { x.settings[id] = e.target.checked; }); toast('Saved.'); }
      if (id === 'utilityWarnFt') { const n = Number(e.target.value); if (!(n >= 3 && n <= 200)) { toast('Use 3 to 200 ft.'); return; } store.update((x) => { x.settings.utilityWarnFt = n; }); toast('Saved.'); }
    };
    el.onclick = async (e) => {
      const sd = e.target.closest('[data-side]');
      if (sd) { store.update((x) => { x.settings.side = sd.dataset.side; }); ctx.render(); return; }
      const cr = e.target.closest('[data-crew]');
      if (cr) {
        const c = store.get().crew.find((x) => x.id === cr.dataset.crew);
        actionSheet(c.name, [
          { label: 'Edit', icon: '✎', hot: true, run: () => editCrew(ctx, c) },
          { label: 'Remove', icon: '✕', run: async () => { if (await confirmSheet('Remove ' + c.name + '?', 'Their past hours stay saved.', 'Remove', true)) { store.update((x) => { x.crew = x.crew.filter((y) => y.id !== c.id); }); ctx.render(); } } },
        ]);
        return;
      }
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'addcrew') editCrew(ctx);
      if (a === 'rotation') A.setupRotation(ctx);
      if (a === 'pinset' || a === 'pinchange') { if (await PL.setPin()) ctx.render(); }
      if (a === 'pinoff') { await PL.removePin(); ctx.render(); }
      if (a === 'shopgps') {
        const p = await gps();
        if (!p) { toast('Could not get a GPS fix. Try again outside.'); return; }
        store.update((x) => { x.settings.shopLat = p.lat; x.settings.shopLon = p.lon; });
        toast('Shop location saved (±' + p.accuracy + ' ft).'); ctx.render();
      }
      if (a === 'connect') { const r = await B.connectDrive(); toast(r.ok ? 'Google Drive connected. Backing up now.' : (r.error || 'Not connected.')); }
      if (a === 'backupnow') { toast('Backing up…'); const r = await B.backupNow(); toast(r.ok ? 'Backed up to Google Drive.' : 'Backup failed: ' + (r.error || 'unknown problem')); }
      if (a === 'disconnect' && await confirmSheet('Stop Google Drive backups?', 'The backup file stays in Drive. The app just stops updating it.', 'Disconnect')) B.disconnectDrive();
      if (a === 'savefile') {
        toast('Getting your backup ready…', 8000);
        const file = await B.prepareBackupFile();
        const mb = Math.max(0.1, Math.round(file.size / 1e5) / 10);
        // A second tap opens the share sheet, because Safari only allows it right after a tap.
        if (!await confirmSheet('Backup ready (' + mb + ' MB)', 'Tap Share, then choose Save to Files or Drive.', 'Share')) return;
        const r = await B.shareBackupFile(file);
        if (r.ok) toast(r.how === 'share' ? 'Backup handed off. Make sure it finished saving.' : 'Backup file downloaded.');
        ctx.render();
      }
      if (a === 'crewnew' || a === 'crewjoin') {
        const join = a === 'crewjoin';
        const v = await form(join ? 'Join a crew' : 'Start a crew', [
          ...(join ? [{ id: 'code', label: 'Crew code (from your crew owner)', required: true }] : [{ id: 'crew', label: 'Crew name', value: 'My crew', required: true }]),
          { id: 'me', label: 'Your name (the crew sees this)', value: s.crew[0]?.name || '', required: true },
        ], { submit: join ? 'Join' : 'Start crew', intro: join ? 'Needs signal this one time.' : 'Needs signal this one time. Your jobs and shots on this phone become the crew\'s.' });
        if (!v) return;
        toast(join ? 'Joining…' : 'Starting your crew…', 15000);
        try {
          if (join) { await CS.joinCrew(v.code, v.me.trim()); toast('You are in. The crew\'s jobs are coming in now.'); }
          else { await CS.createCrew(v.crew.trim(), v.me.trim()); toast('Crew started. Tap Send code to invite the others.'); }
        } catch (err) { toast(err.message || 'Could not do that. Check your signal.'); }
        memberList = null; ctx.render();
      }
      if (a === 'crewshare') {
        const c = CS.crewInfo();
        const text = 'Join my BoreLab crew "' + c.crewName + '". In BoreLab go to Settings > Crew sync > Join with a code and enter: ' + showCode(c.code);
        try { if (navigator.share) await navigator.share({ text }); else { const x = document.createElement('a'); x.href = 'sms:?&body=' + encodeURIComponent(text); x.click(); } } catch (_) { /* closed */ }
      }
      if (a === 'crewwho') { try { memberList = await CS.members(); } catch (_) { toast('Needs signal to show the crew list.'); } ctx.render(); }
      if (a === 'crewleave' && await confirmSheet('Leave the crew?', 'This phone stops syncing. Everything already on it stays here. You can join again with the code.', 'Leave', true)) { await CS.leaveCrew(); memberList = null; toast('Left the crew.'); ctx.render(); }
      const kick = e.target.closest('[data-kick]');
      if (kick && await confirmSheet('Remove ' + kick.dataset.name + '?', 'Their phone stops getting crew updates and cannot rejoin with the code. What they already have stays on their phone.', 'Remove', true)) {
        try { await CS.removeMember(kick.dataset.kick); memberList = await CS.members(); toast(kick.dataset.name + ' removed.'); } catch (_) { toast('Needs signal to remove someone.'); }
        ctx.render();
      }
      if (a === 'restore') el.querySelector('#restoreFile').click();
      if (a === 'reimport') { const r = store.reimportLegacy(); toast(r ? 'Copied in ' + r.jobs + ' jobs and ' + r.shots + ' shots from the old app.' : 'Nothing to copy in.'); ctx.render(); }
    };
  },
  fab: (ctx) => [{ label: 'Crew member', icon: '+', hot: true, run: () => editCrew(ctx) }],
};

async function restore(file, ctx) {
  const ok = await confirmSheet('Restore this backup?', 'This replaces the jobs, shots, crew and gear on this phone with the ones in the file. Photos and receipts in the file are added.', 'Restore', true);
  if (!ok) return;
  try {
    const r = await B.restoreFrom(await file.text());
    toast('Restored ' + r.jobs + ' jobs, ' + r.shots + ' shots, ' + r.photos + ' photos and ' + r.receipts + ' receipts.');
    ctx.render();
  } catch (e) { toast('Could not restore: ' + e.message); }
}
