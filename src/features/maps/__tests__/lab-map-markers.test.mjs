import assert from 'node:assert/strict';
import test from 'node:test';

import { spreadOverlappingLabMarkers } from '../lab-map-markers.ts';

test('spreadOverlappingLabMarkers preserves unique coordinates without short labels', () => {
  const result = spreadOverlappingLabMarkers([
    {
      id: 'dekanat-fsm',
      name: 'Dekanat FSM UNDIP',
      latitude: -7.0490375,
      longitude: 110.441484375,
    },
  ]);

  assert.equal(result.length, 1);
  assert.equal(result[0].displayLatitude, -7.0490375);
  assert.equal(result[0].displayLongitude, 110.441484375);
  assert.equal(result[0].shortLabel, null);
  assert.equal(result[0].isClustered, false);
});

test('spreadOverlappingLabMarkers separates overlapping labs into distinct positions with short labels', () => {
  const labs = [
    { id: 'lab-b', name: 'Lab Informatika B', latitude: -7.0482375, longitude: 110.440765625 },
    { id: 'lab-c', name: 'Lab Informatika C', latitude: -7.0482375, longitude: 110.440765625 },
    { id: 'lab-d', name: 'Lab Informatika D', latitude: -7.0482375, longitude: 110.440765625 },
    { id: 'dekanat', name: 'Dekanat FSM UNDIP', latitude: -7.0490375, longitude: 110.441484375 },
  ];

  const result = spreadOverlappingLabMarkers(labs);
  assert.equal(result.length, 4);

  const clustered = result.slice(0, 3);
  assert.deepEqual(
    clustered.map((item) => item.shortLabel),
    ['B', 'C', 'D'],
  );
  assert.ok(clustered.every((item) => item.isClustered));

  const coordKeys = new Set(
    clustered.map((item) => `${item.displayLatitude.toFixed(6)}:${item.displayLongitude.toFixed(6)}`),
  );
  assert.equal(coordKeys.size, 3);

  // Original lab coordinates on the underlying objects must remain untouched
  assert.equal(clustered[0].lab.latitude, -7.0482375);
  assert.equal(clustered[0].lab.longitude, 110.440765625);

  // Unique lab remains unchanged
  assert.equal(result[3].displayLatitude, -7.0490375);
  assert.equal(result[3].displayLongitude, 110.441484375);
  assert.equal(result[3].isClustered, false);
});
