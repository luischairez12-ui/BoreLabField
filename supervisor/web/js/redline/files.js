// Getting files in (plan photos, PDFs) and out (redline PDF or picture) on iPhone, Android and computers.

import { toast } from '../shared/ui.js';

/** Picks a file. Resolves with the File, or null. */
export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}

/** Reads an image file into a JPEG data URL no bigger than maxSide on its long side. */
export function imageFile(file, maxSide = 3000) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ dataUrl: c.toDataURL('image/jpeg', 0.88), w: c.width, h: c.height });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture could not be opened.')); };
    img.src = url;
  });
}

const toBase64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

/**
 * Hands a finished file to the person: the share sheet (text, email, Files, Drive) where there is one,
 * Android's save / share in the phone app, or a download on a computer.
 * how: 'share' or 'save'.
 */
export async function deliver(bytes, name, mime, how = 'share') {
  const n = window.BoreLabNative;
  if (n?.shareBase64File && how === 'share') { n.shareBase64File(name, mime, toBase64(bytes)); return 'share'; }
  if (n?.saveBase64File) { n.saveBase64File(name, mime, toBase64(bytes)); return 'save'; }
  const file = new File([bytes], name, { type: mime });
  if (how === 'share' && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return 'share'; }
    catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a'); a.href = url; a.download = name; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('Saved to your downloads.');
  return 'download';
}

export const dataUrlBytes = (dataUrl) => { const b = atob(dataUrl.split(',')[1]); const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; };
export const safeName = (s) => String(s || 'Redline').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'Redline';
