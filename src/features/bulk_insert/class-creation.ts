type ClassName = { courseName: string; className: string };

function normalizeName(name: string) {
  return name.trim().replace(/ +/g, ' ').toLowerCase();
}

export function hasClassName(classes: readonly ClassName[], courseName: string, className: string) {
  const course = normalizeName(courseName);
  const name = normalizeName(className);
  return classes.some((cls) => normalizeName(cls.courseName) === course && normalizeName(cls.className) === name);
}

export function aslabClassId(courseName: string, className: string) {
  const parts = [courseName, className].map((name) =>
    normalizeName(name).replace(/%/g, '%25').replace(/~/g, '%7e').replace(/\//g, '%2f'));
  return 'aslab-' + parts.join('~');
}
