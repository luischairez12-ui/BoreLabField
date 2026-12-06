// Settings: your name, the crews you follow, redline and hours options, backup.

import * as store from '../store.js';
import * as sync from '../sync.js';
import * as backup from '../backup.js';
import { CREW_COLORS, COLOR_NAMES } from '../store.js';
import { editRotation, dot, rotationText } from '../common.js';
import { addCrew } from './crews.js';
import { form, toast, confirmSheet, actionSheet } from '../shared/ui.js';
import { showCode } from '../shared/crewmerge.js';
import { esc } from '../shared/util.js';
import { deliver } from '../redline/files.js';
import { APP_VERSION } from '../version.js';

const ICON = '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>';

export default {
  id: 'settings', title: 'Settings', blurb: 'Crews, backup', icon: ICON,
  render(el, ctx) {
    const s = store.get(), st = s.settings;
    const samples = s.crews.some((c) => c.sample);
    let h = '<div class="card"><h3>You</h3><label class="f">Your name<input id="myName" value="' + esc(st.myName) + '" placeholder="Shown to crews as (Supervisor)"></label></div>';
    h += '<div class="card"><div class="between"><h3>Crews you follow</h3><button class="btn ghost small" data-add>+ Add</button></div>' + (s.crews.length ? '<div class="list">' + s.crews.map((c) => {
      const st2 = sync.status(c.code);
      return '<button class="it" data-crew="' + esc(c.code) + '"><span><b>' + dot(c.code) + esc(c.label) + '</b><small>' + (c.sample ? 'Sample data' : 'Code ' + esc(showCode(c.code))) + ' · ' + esc(rotationText(c) || 'rotation not set') + (st2.error ? ' · ' + esc(st2.error) : '') + '</small></span><span class="go">Edit</span></button>';
    }).join('') + '</div>' : '<p class="sub">None yet.</p>') + (samples ? '<button class="btn ghost" data-nosample>Remove sample crews</button>' : '') + '</div>';
    h += '<div class="card"><h3>Redlines</h3><label class="f">As-built sheet background<select id="sheetBg">' + [['street', 'Street map'], ['satellite', 'Satellite'], ['none', 'Plain (no map)']].map(([k, n]) => '<option value="' + k + '"' + (st.sheetBackground === k ? ' selected' : '') + '>' + n + '</option>').join('') + '</select><small>The map needs signal the first time an area is drawn.</small></label>' +
      '<label class="f">Rod length (ft)<input id="rodLen" type="number" inputmode="decimal" value="' + esc(st.rodLengthFt) + '"><small>Spaces the depth profile by rod number.</small></label></div>';
    h += '<div class="card"><h3>Hours</h3><label class="f">Overtime after (hours a week)<input id="otAfter" type="number" inputmode="decimal" value="' + esc(st.otAfter) + '"></label></div>';
    h += '<div class="card"><h3>Menu tab side</h3><div class="seg two">' + [['right', 'Right'], ['left', 'Left']].map(([k, n]) => '<button data-side="' + k + '" aria-pressed="' + (st.side === k) + '">' + n + '</button>').join('') + '</div></div>';
    h += '<div class="card"><h3>Backup</h3><p class="sub">Keeps your crews, rotations and redline sheets. Crew records come back from crew sync by themselves.</p>';
    if (backup.hasDrive()) h += backup.driveConnected() ? '<p>Google Drive: <b>' + esc(backup.driveName()) + '</b>' + (st.backup.lastAt ? '<br><small class="sub">Last backup ' + esc(new Date(st.backup.lastAt).toLocaleString()) + '</small>' : '') + (st.backup.lastError ? '<br><small class="bad-text">' + esc(st.backup.lastError) + '</small>' : '') + '</p><div class="row"><button class="btn" data-bk>Back up now</button><button class="btn ghost" data-disc>Disconnect</button></div>' : '<button class="btn" data-conn>Connect Google Drive</button>';
    h += '<div class="row"><button class="btn ghost" data-file>Save backup file</button><button class="btn ghost" data-restore>Restore from file</button></div></div>';
    h += '<p class="sub center">BoreLabs Supervisor ' + esc(APP_VERSION) + '</p>';
    el.innerHTML = h;

    const num = (id, key, min) => el.querySelector(id).addEventListener('change', (e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= min) store.update((x) => { x.settings[key] = v; }); });
    el.querySelector('#myName').addEventListener('change', (e) => store.update((x) => { x.settings.myName = e.target.value.trim(); }));
    el.querySelector('#sheetBg').addEventListener('change', (e) => store.update((x) => { x.settings.sheetBackground = e.target.value; }));
    num('#rodLen', 'rodLengthFt', 1); num('#otAfter', 'otAfter', 1);
    el.onclick = async (e) => {
      if (e.target.closest('[data-add]')) { addCrew(ctx); return; }
      if (e.target.closest('[data-nosample]')) { for (const c of store.get().crews.filter((x) => x.sample)) await sync.removeCrew(c.code); ctx.render({}); return; }
      const sd = e.target.closest('[data-side]'); if (sd) { store.update((x) => { x.settings.side = sd.dataset.side; }); ctx.render({}); return; }
      if (e.target.closest('[data-conn]')) { const r = await backup.connectDrive(); toast(r.ok ? 'Google Drive connected. Backing up now.' : r.error || 'Not connected.'); ctx.render({}); return; }
      if (e.target.closest('[data-disc]')) { backup.disconnectDrive(); ctx.render({}); return; }
      if (e.target.closest('[data-bk]')) { const r = await backup.backupNow(); toast(r.ok ? 'Backed up.' : r.error || 'Backup failed.'); ctx.render({}); return; }
      if (e.target.closest('[data-file]')) { const f = await backup.backupFile(); await deliver(new Uint8Array(await f.arrayBuffer()), f.name, 'application/json', 'share'); store.update((x) => { x.settings.backup.lastFileAt = new Date().toISOString(); }); return; }
      if (e.target.closest('[data-restore]')) {
        const input = document.createElement('input'); input.type = 'file'; input.accept = 'application/json,.json';
        input.onchange = async () => { const f = input.files?.[0]; if (!f) return; try { const r = await backup.restoreFrom(await f.text()); toast('Restored ' + r.crews + ' crews and ' + r.sheets + ' sheets.'); sync.start(); ctx.render({}); } catch (err) { toast(err.message); } };
        input.click(); return;
      }
      const cb = e.target.closest('[data-crew]');
      if (cb) {
        const code = cb.dataset.crew, c = store.crewByCode(code);
        actionSheet(c.label, [
          { label: 'Rename', icon: 'Aa', hot: true, run: async () => { const v = await form('Crew name', [{ id: 'l', label: 'Name', value: c.label, required: true }]); if (v) { store.update((x) => { x.crews.find((y) => y.code === code).label = v.l; }); ctx.render({}); } } },
          { label: 'Rotation', icon: '📅', run: async () => { if (await editRotation(code, form, toast)) ctx.render({}); } },
          { label: 'Color', icon: '●', run: async () => { const v = await form('Crew color', [{ id: 'c', label: 'Color on the board, map and calendar', type: 'select', value: c.color, options: CREW_COLORS.map((col, i) => [col, COLOR_NAMES[i]]) }]); if (v) { store.update((x) => { x.crews.find((y) => y.code === code).color = v.c; }); ctx.render({}); } } },
          { label: 'Stop following', icon: '✕', run: async () => { if (await confirmSheet('Stop following ' + c.label + '?', 'Their records leave this phone and you leave their crew list. Your redline sheets stay. You can add them again with the code.', 'Stop following', true)) { await sync.removeCrew(code); ctx.render({}); } } },
        ]);
      }
    };
  },
};
