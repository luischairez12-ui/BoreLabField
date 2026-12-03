import * as store from '../store.js';
import { form, toast, confirmSheet, actionSheet } from '../ui.js';
import { esc, fmt, uid, nowIso } from '../util.js';

const ICON = '<path d="M3 16h11V8H3zM14 11h4l3 3v2h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>';
const GROUPS = [['truck', 'Trucks'], ['equipment', 'Equipment'], ['pipe', 'Pipe'], ['tool', 'Tools']];
const LOC = [['truck', 'On truck'], ['shop', 'At shop'], ['jobsite', 'At jobsite']];

function status(g) {
  if (g.type === 'truck' && Number(g.nextOilMiles) && Number(g.miles)) {
    const left = Number(g.nextOilMiles) - Number(g.miles);
    return left <= 0 ? ['Oil change due now', 'bad'] : left <= 500 ? ['Oil change in ' + fmt(left) + ' mi', 'warn'] : ['Oil change in ' + fmt(left) + ' mi', 'good'];
  }
  if (g.type === 'equipment' && Number(g.nextServiceHours) && Number(g.hours)) {
    const left = Number(g.nextServiceHours) - Number(g.hours);
    return left <= 0 ? ['Service due now', 'bad'] : left <= 25 ? ['Service in ' + fmt(left) + ' hrs', 'warn'] : ['Service in ' + fmt(left) + ' hrs', 'good'];
  }
  if (g.type === 'pipe') return [fmt(g.feet) + ' ft ' + (LOC.find((l) => l[0] === g.location)?.[1] || '').toLowerCase(), 'good'];
  if (g.type === 'tool') return [LOC.find((l) => l[0] === g.location)?.[1] || 'Location not set', 'good'];
  return ['', 'good'];
}

export async function editGear(ctx, type, item = null) {
  const t = item?.type || type;
  const common = [{ id: 'name', label: 'Name', value: item?.name || '', required: true, placeholder: t === 'truck' ? 'e.g. F-550 drill truck' : t === 'equipment' ? 'e.g. Ditch Witch JT20' : t === 'pipe' ? 'e.g. 2" HDPE reel A' : 'e.g. Locator' }];
  const extra = {
    truck: [{ id: 'miles', label: 'Odometer (mi)', type: 'number', value: item?.miles || '' }, { id: 'nextOilMiles', label: 'Next oil change at (mi)', type: 'number', value: item?.nextOilMiles || '' }],
    equipment: [{ id: 'hours', label: 'Engine hours', type: 'number', value: item?.hours || '' }, { id: 'nextServiceHours', label: 'Next service at (hrs)', type: 'number', value: item?.nextServiceHours || '' }, { id: 'serial', label: 'Serial number', value: item?.serial || '' }],
    pipe: [{ id: 'size', label: 'Pipe size', value: item?.size || '', placeholder: 'e.g. 2"' }, { id: 'feet', label: 'Feet left', type: 'number', value: item?.feet ?? '' }, { id: 'location', label: 'Where', type: 'select', value: item?.location || 'truck', options: LOC }],
    tool: [{ id: 'location', label: 'Where', type: 'select', value: item?.location || 'truck', options: LOC }],
  }[t];
  const v = await form((item ? 'Edit ' : 'Add ') + GROUPS.find((g) => g[0] === t)[1].toLowerCase().replace(/s$/, ''), [...common, ...extra, { id: 'notes', label: 'Notes', type: 'textarea', value: item?.notes || '' }]);
  if (!v) return;
  for (const k of ['miles', 'nextOilMiles', 'hours', 'nextServiceHours', 'feet']) if (k in v) v[k] = v[k] === '' ? '' : Number(v[k]);
  store.update((s) => {
    if (item) Object.assign(s.gear.find((g) => g.id === item.id), v);
    else s.gear.push({ id: uid(), type: t, archived: false, ...v });
  });
  toast('Saved.');
  ctx.render();
}

async function logBreakdown(ctx, item) {
  const v = await form('Log a breakdown', [{ id: 'text', label: 'What happened', type: 'textarea', required: true, placeholder: 'e.g. Rod loader stopped, hydraulic leak at…' }], { intro: item.name });
  if (!v) return;
  store.update((s) => { s.breakdowns.push({ id: uid(), gearId: item.id, text: v.text, at: nowIso() }); });
  toast('Breakdown logged on today in the calendar.');
  ctx.render();
}

export default {
  id: 'gear', title: 'Gear', blurb: 'Trucks, pipe, tools', icon: ICON,
  fabTitle: 'Add gear',
  render(el, ctx) {
    const s = store.get();
    el.innerHTML = GROUPS.map(([k, title]) => {
      const items = s.gear.filter((g) => g.type === k && !g.archived);
      return '<div class="card"><div class="between"><h3>' + title + '</h3><button class="btn ghost small" data-add="' + k + '">+ Add</button></div>' +
        (items.length ? '<div class="list">' + items.map((g) => { const [txt, cls] = status(g); const br = s.breakdowns.filter((b) => b.gearId === g.id).length; return '<button class="it" data-item="' + esc(g.id) + '"><span><b>' + esc(g.name) + '</b><small>' + esc([g.size, txt, br ? br + ' breakdown' + (br > 1 ? 's' : '') + ' logged' : ''].filter(Boolean).join(' · ')) + '</small></span><span class="pill ' + cls + '">' + (cls === 'good' ? 'OK' : 'Check') + '</span></button>'; }).join('') + '</div>' : '<p class="sub">None added yet.</p>') + '</div>';
    }).join('');
    el.onclick = async (e) => {
      const add = e.target.closest('[data-add]');
      if (add) { editGear(ctx, add.dataset.add); return; }
      const it = e.target.closest('[data-item]');
      if (it) {
        const item = store.get().gear.find((g) => g.id === it.dataset.item);
        actionSheet(item.name, [
          { label: 'Edit', icon: '✎', hot: true, run: () => editGear(ctx, item.type, item) },
          ...(item.type === 'truck' || item.type === 'equipment' ? [{ label: 'Log breakdown', icon: '!', run: () => logBreakdown(ctx, item) }] : []),
          { label: 'Remove', icon: '✕', run: async () => { if (await confirmSheet('Remove ' + item.name + '?', 'It moves out of the list. Its history stays in the calendar.', 'Remove', true)) { store.update((st) => { st.gear.find((g) => g.id === item.id).archived = true; }); ctx.render(); } } },
        ]);
      }
    };
  },
  fab: (ctx) => [
    { label: 'Pipe reel', icon: 'P', hot: true, run: () => editGear(ctx, 'pipe') },
    { label: 'Truck', icon: 'T', run: () => editGear(ctx, 'truck') },
    { label: 'Equipment', icon: 'E', run: () => editGear(ctx, 'equipment') },
    { label: 'Tool', icon: '⚒', run: () => editGear(ctx, 'tool') },
  ],
};
