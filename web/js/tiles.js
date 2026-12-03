// Map tile sources, and saving a job area so the map works with no signal.
//
// Street map: OpenStreetMap. Their tile rules allow normal caching but not bulk downloading at
// close zoom, so "save area" stores street tiles up to zoom 16. Closer zooms are kept as you view them.
// Satellite: Esri World Imagery, kept as you view it. Free for this kind of use with attribution;
// a commercial release of the app may need an Esri account.

export const SOURCES = {
  street: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attribution: '© OpenStreetMap contributors', cache: 'borelab-tiles-v1', saveZooms: [13, 16] },
  satellite: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics', cache: 'borelab-sat-v1', saveZooms: null },
};

export const tileUrl = (src, z, x, y) => src.url.replace('{z}', z).replace('{x}', x).replace('{y}', y);

export function lonToX(lon, z) { return Math.floor(((lon + 180) / 360) * 2 ** z); }
export function latToY(lat, z) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

/** Every tile covering a box {south, west, north, east} for zooms zMin..zMax. */
export function tilesForBounds(b, zMin, zMax) {
  const out = [];
  for (let z = zMin; z <= zMax; z++) {
    const x0 = lonToX(b.west, z), x1 = lonToX(b.east, z), y0 = latToY(b.north, z), y1 = latToY(b.south, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ z, x, y });
  }
  return out;
}

/** Box around points with padding in feet. */
export function boundsAround(points, padFt = 1000) {
  if (!points.length) return null;
  const lats = points.map((p) => p.lat), lons = points.map((p) => p.lon);
  const dLat = padFt / 364000, midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const dLon = padFt / (364000 * Math.cos((midLat * Math.PI) / 180));
  return { south: Math.min(...lats) - dLat, north: Math.max(...lats) + dLat, west: Math.min(...lons) - dLon, east: Math.max(...lons) + dLon };
}

export const MAX_SAVE_TILES = 500;

/** Downloads tiles not already saved. onProgress(done, total). Resolves {saved, skipped, failed}. */
export async function saveTiles(src, tiles, onProgress = () => {}) {
  const cache = await caches.open(src.cache);
  let done = 0, saved = 0, skipped = 0, failed = 0;
  const queue = [...tiles];
  const worker = async () => {
    while (queue.length) {
      const t = queue.shift();
      const url = tileUrl(src, t.z, t.x, t.y);
      try {
        if (await cache.match(url)) skipped++;
        else {
          const res = await fetch(url, { mode: 'cors' });
          if (!res.ok) throw new Error(String(res.status));
          await cache.put(url, res);
          saved++;
        }
      } catch (_) { failed++; }
      onProgress(++done, tiles.length);
    }
  };
  await Promise.all([worker(), worker()]); // two at a time, to be polite to the tile servers
  return { saved, skipped, failed };
}
