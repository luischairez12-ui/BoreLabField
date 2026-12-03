import * as store from '../store.js';
import { form, toast, confirmSheet, actionSheet } from '../ui.js';
import { esc, uid } from '../util.js';

const ICON = '<path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z"/><path d="M12 8v5M12 16v.01"/>';
const ROLES = ['Supervisor', 'Gas company', 'Power company', 'Water / sewer', 'Telecom', 'Hospital', 'Locator', 'Other'];

async function editContact(ctx, c = null) {
  const v = await form(c ? 'Edit contact' : 'Add contact', [
    { id: 'name', label: 'Name', value: c?.name || '', required: true },
    { id: 'phone', label: 'Phone number', type: 'tel', value: c?.phone || '', required: true },
    { id: 'role', label: 'What for', type: 'select', value: c?.role || 'Supervisor', options: ROLES },
    { id: 'notes', label: 'Notes', type: 'textarea', value: c?.notes || '' },
  ], { intro: 'Use numbers from your supervisor or the utility itself, so they are right when you need them.' });
  if (!v) return;
  if (!/^[+\d][\d\s().-]{2,}$/.test(v.phone)) { toast('That phone number does not look right.'); return; }
  store.update((s) => { if (c) Object.assign(s.contacts.find((x) => x.id === c.id), v); else s.contacts.push({ id: uid(), ...v }); });
  ctx.render();
}

async function editTicket(ctx) {
  const s = store.get(), job = store.activeJob();
  const v = await form('811 locate ticket', [{ id: 't', label: 'Ticket number', value: s.tickets[job.id] || '' }], { intro: 'For ' + job.name });
  if (!v) return;
  store.update((st) => { st.tickets[job.id] = v.t; });
  ctx.render();
}

export default {
  id: 'safety', title: '811 & Safety', blurb: '811, 911, contacts', icon: ICON,
  fabTitle: 'Safety',
  render(el, ctx) {
    const s = store.get(), job = store.activeJob();
    el.innerHTML = '<div class="card"><h3>Quick dial</h3>' +
      '<div class="dial d811"><span><b>811 · Before You Dig</b><small>Request utility locates before you dig. Not an emergency number.</small></span><a class="callbtn" href="tel:811">Call 811</a></div>' +
      '<div class="dial d911"><span><b>911 · Emergency</b><small>Injury, fire, or a hit gas line. Move everyone to safety first.</small></span><a class="callbtn" href="tel:911">Call 911</a></div></div>' +
      '<div class="card"><div class="between"><div><h3>Locate ticket</h3><b>' + esc(s.tickets[job?.id] || 'Not entered') + '</b><div class="sub">' + esc(job?.name || '') + '</div></div><button class="btn ghost small" data-ticket>' + (s.tickets[job?.id] ? 'Edit' : 'Add') + '</button></div></div>' +
      '<div class="card"><div class="between"><h3>Saved contacts</h3><button class="btn ghost small" data-add>+ Contact</button></div>' +
      (s.contacts.length ? '<div class="list">' + s.contacts.map((c) => '<div class="it"><span><b>' + esc(c.name) + '</b><small>' + esc([c.role, c.phone].filter(Boolean).join(' · ')) + '</small></span><span class="row tight"><a class="btn small" href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '">Call</a><button class="btn ghost small" data-c="' + esc(c.id) + '" aria-label="More for ' + esc(c.name) + '">⋯</button></span></div>').join('') + '</div>'
        : '<p class="sub">No contacts yet. Add your supervisor, the gas and power companies\' emergency lines, and the nearest hospital.</p>') + '</div>';
    el.onclick = (e) => {
      if (e.target.closest('[data-add]')) { editContact(ctx); return; }
      if (e.target.closest('[data-ticket]')) { editTicket(ctx); return; }
      const c = e.target.closest('[data-c]');
      if (c) {
        const item = store.get().contacts.find((x) => x.id === c.dataset.c);
        actionSheet(item.name, [
          { label: 'Edit', icon: '✎', hot: true, run: () => editContact(ctx, item) },
          { label: 'Delete', icon: '✕', run: async () => { if (await confirmSheet('Delete ' + item.name + '?', 'This removes the contact from the phone.', 'Delete', true)) { store.update((st) => { st.contacts = st.contacts.filter((x) => x.id !== item.id); }); ctx.render(); } } },
        ]);
      }
    };
  },
  fab: (ctx) => [
    { label: 'Contact', icon: '☎', hot: true, run: () => editContact(ctx) },
    { label: 'Locate ticket', icon: '#', run: () => editTicket(ctx) },
  ],
};
