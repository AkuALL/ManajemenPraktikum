import type { PracticumClass } from '../practicum/types';

type ClassSummary = Pick<PracticumClass, 'id' | 'courseName' | 'className'>;

export const compareClassLabels = (left: string, right: string) =>
  left.localeCompare(right, 'id', { numeric: true });

export function classSeries(className: string): string {
  const prefix = className.trim().replace(/^kelas\s+/i, '').charAt(0).toUpperCase();
  return /^[A-Z0-9]$/.test(prefix) ? prefix : '';
}

export function groupClasses<T extends ClassSummary>(classes: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const cls of classes) {
    const course = cls.courseName.trim();
    if (!course) continue;
    const group = groups.get(course) ?? [];
    group.push(cls);
    groups.set(course, group);
  }
  return groups;
}

export function filterClassGroups<T extends ClassSummary>(
  classes: readonly T[],
  filters: { courseName: string; series: string; query: string },
) {
  const query = filters.query.trim().toLowerCase();
  const matching = classes.filter((cls) => {
    const course = cls.courseName.trim();
    return (!filters.courseName || course === filters.courseName)
      && (!filters.series || classSeries(cls.className) === filters.series)
      && (!query || course.toLowerCase().includes(query));
  });
  return [...groupClasses(matching)]
    .sort(([left], [right]) => compareClassLabels(left, right))
    .map(([name, items]) => ({
      name,
      classes: items.sort((left, right) => compareClassLabels(left.className, right.className)),
    }));
}
