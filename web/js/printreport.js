// iPhone / browser version of the PDF report. The Android app draws the PDF itself
// (FieldPdfExporter); here the same report is laid out as a page and handed to the print
// screen, where iPhone offers Save to Files as a PDF (or pinch out on the preview, then Share).

import { esc } from './util.js';

const table = (head, rows) => rows.length
  ? '<table><thead><tr>' + head.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((r) => '<tr>' + r.map((c) => '<td>' + esc(c ?? '') + '</td>').join('') + '</tr>').join('') + '</tbody></table>'
  : '<p class="pr-none">None.</p>';

export function reportHtml(rep) {
  const s = rep.summary || {};
  return '<h1>' + esc(rep.title) + ': ' + esc(rep.job) + '</h1>' +
    '<p class="pr-meta">' + [rep.period, rep.homeBase ? 'Home base: ' + rep.homeBase : '', 'Made ' + rep.generatedAt].filter(Boolean).map(esc).join(' · ') + '</p>' +
    '<h2>Summary</h2>' + table(['Shots', 'Feet done', 'Planned pipe', 'Pipe used', 'Crew hours', 'Photos'], [[s.shots, s.completedFeet, s.plannedPipe, s.actualPipe, s.crewHours, s.photos]]) +
    '<h2>Shots</h2>' + table(['Shot', 'Status', 'Feet', 'Pipe', 'Rods', 'Entry depth', 'Exit depth', 'Started', 'Done', 'Notes'],
      (rep.shots || []).map((x) => [x.name, x.status, x.feet, x.pipeDiameter, x.rodCount, x.entryDepth, x.exitDepth, x.startedAt, x.completedAt, [x.address, x.notes].filter(Boolean).join(' · ')])) +
    '<h2>As-built points</h2>' + table(['What', 'Shot', 'Lat', 'Lon', 'Depth (ft)', 'Details', 'Date'],
      (rep.asbuilt || []).map((a) => [a.kind, a.name, Number(a.lat).toFixed(6), Number(a.lon).toFixed(6), a.depth, a.details, a.date])) +
    '<h2>Crew hours</h2>' + table(['Name', 'Start', 'End', 'Lunch (min)', 'Hours'], (rep.crew || []).map((c) => [c.name, c.start, c.end, c.lunch, c.hours])) +
    ((rep.photos || []).length ? '<h2>Photos</h2><div class="pr-photos">' + rep.photos.map((p) =>
      '<figure><img src="' + esc(p.dataUrl) + '" alt=""><figcaption>' + esc([p.shot, p.date, p.location].filter(Boolean).join(' · ')) + '</figcaption></figure>').join('') + '</div>' : '');
}

export function printReport(rep, fileName = 'BoreLab report') {
  document.getElementById('printReport')?.remove();
  const box = document.createElement('div');
  box.id = 'printReport';
  box.innerHTML = '<div class="pr-bar"><button class="btn" data-pr="print">Print / Save PDF</button><button class="btn ghost" data-pr="close">Close</button></div>' +
    '<p class="pr-tip">On iPhone: tap Print / Save PDF, then the Share button at the top of the print screen and pick Save to Files.</p>' +
    '<article class="pr-doc">' + reportHtml(rep) + '</article>';
  document.body.appendChild(box);
  document.body.classList.add('printing');
  const oldTitle = document.title;
  document.title = fileName.replace(/\.pdf$/i, ''); // becomes the PDF's file name
  const close = () => { box.remove(); document.body.classList.remove('printing'); document.title = oldTitle; };
  box.onclick = (e) => {
    const b = e.target.closest('[data-pr]');
    if (!b) return;
    if (b.dataset.pr === 'close') close(); else window.print();
  };
  return close;
}
