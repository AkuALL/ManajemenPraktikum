export type PositionedLabMarker<T> = {
  lab: T;
  displayLatitude: number;
  displayLongitude: number;
  shortLabel: string | null;
  isClustered: boolean;
};

const OVERLAP_SPREAD_DEGREES = 0.00014;

function deriveShortLabLabel(name: string): string {
  const tokens = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const lastToken = tokens[tokens.length - 1] ?? '';
  if (lastToken.length > 0 && lastToken.length <= 4) {
    return lastToken.toUpperCase();
  }
  const compact = name.replace(/\s+/g, '').slice(0, 3).toUpperCase();
  return compact || 'LAB';
}

/**
 * Menyebarkan posisi visual marker laboratorium yang berbagi koordinat identik
 * (misalnya beberapa ruang lab di gedung yang sama) tanpa mengubah koordinat asli geofence.
 */
export function spreadOverlappingLabMarkers<
  T extends { id: string; name: string; latitude: number; longitude: number },
>(labs: readonly T[]): PositionedLabMarker<T>[] {
  const groups = new Map<string, T[]>();

  labs.forEach((lab) => {
    const key = `${lab.latitude.toFixed(5)}:${lab.longitude.toFixed(5)}`;
    const list = groups.get(key);
    if (list) {
      list.push(lab);
    } else {
      groups.set(key, [lab]);
    }
  });

  const positioned = new Map<string, PositionedLabMarker<T>>();

  groups.forEach((group) => {
    if (group.length === 1) {
      const lab = group[0];
      positioned.set(lab.id, {
        lab,
        displayLatitude: lab.latitude,
        displayLongitude: lab.longitude,
        shortLabel: null,
        isClustered: false,
      });
      return;
    }

    const sortedGroup = [...group].sort((a, b) => a.name.localeCompare(b.name));
    sortedGroup.forEach((lab, index) => {
      const angle = (2 * Math.PI * index) / sortedGroup.length - Math.PI / 2;
      const cosLat = Math.max(0.2, Math.cos((lab.latitude * Math.PI) / 180));
      const dLat = Math.sin(angle) * OVERLAP_SPREAD_DEGREES;
      const dLng = (Math.cos(angle) * OVERLAP_SPREAD_DEGREES) / cosLat;

      positioned.set(lab.id, {
        lab,
        displayLatitude: lab.latitude + dLat,
        displayLongitude: lab.longitude + dLng,
        shortLabel: deriveShortLabLabel(lab.name),
        isClustered: true,
      });
    });
  });

  return labs
    .map((lab) => positioned.get(lab.id))
    .filter((item): item is PositionedLabMarker<T> => Boolean(item));
}
