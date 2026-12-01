type ClassLab = { labId?: string; lab?: string };
type LabOption = { id: string; name: string };

/** Older seeded classes store only the lab name. */
export function resolveClassLabId(
  assignment: ClassLab | undefined,
  activeLabs: readonly LabOption[],
): string | undefined {
  if (assignment?.labId) {
    return activeLabs.find((lab) => lab.id === assignment.labId)?.id;
  }

  const name = assignment?.lab?.trim().toLowerCase();
  if (!name) return undefined;

  const matches = activeLabs.filter((lab) => lab.name.trim().toLowerCase() === name);
  return matches.length === 1 ? matches[0].id : undefined;
}
