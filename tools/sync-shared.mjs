// Copies the Field app files the Supervisor shares (crew sync format, hours, rotation, bore path,
// map tiles, forms) into supervisor/web. Run after changing any of them: node tools/sync-shared.mjs
// A test fails if the copies drift apart.
import { copyFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
for (const f of readdirSync(root + 'supervisor/web/js/shared')) copyFileSync(root + 'web/js/' + f, root + 'supervisor/web/js/shared/' + f);
for (const f of ['vendor/firebase/firebase.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'app.css']) copyFileSync(root + 'web/' + f, root + 'supervisor/web/' + f);
console.log('Shared files copied. Bump the Supervisor version (supervisor/build.gradle, sw.js, js/version.js).');
