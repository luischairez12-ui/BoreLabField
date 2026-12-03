import test from 'node:test';
import assert from 'node:assert/strict';
import { tilesForBounds, boundsAround, lonToX, latToY, tileUrl, SOURCES } from '../web/js/tiles.js';

test('tile math matches the standard web map grid', () => {
  assert.equal(lonToX(-180, 3), 0);
  assert.equal(lonToX(0, 1), 1);
  assert.equal(latToY(0, 1), 1);
  assert.equal(tileUrl(SOURCES.satellite, 5, 7, 9), 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/5/9/7');
});

test('a job area at zoom 13 to 16 stays small enough to save', () => {
  const b = boundsAround([{ lat: 26.76, lon: -81.43 }, { lat: 26.765, lon: -81.425 }], 1000);
  assert.ok(b.north > 26.765 && b.south < 26.76);
  const t = tilesForBounds(b, 13, 16);
  assert.ok(t.length > 4 && t.length < 200, 'got ' + t.length);
  assert.equal(boundsAround([]), null);
});
