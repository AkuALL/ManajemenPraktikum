import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const srcRoot = path.resolve(process.cwd(), 'src');

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = path.join(srcRoot, `${specifier.slice(2)}.ts`);
      return nextResolve(pathToFileURL(target).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const {
  makeGlobalPolicyDraft,
  makeLabDraft,
  resolveGlobalAttendancePolicy,
  validateGlobalPolicyDraft,
} = await import('../lab-form.ts');
hooks.deregister();

test('resolveGlobalAttendancePolicy prefers active lab and detects inconsistent labs', () => {
  const empty = resolveGlobalAttendancePolicy([]);
  assert.deepEqual(empty, {
    radiusMeters: 50,
    defaultGracePeriodMinutes: 15,
    hasInconsistentValues: false,
  });

  const consistent = resolveGlobalAttendancePolicy([
    { isActive: false, radiusMeters: 100, defaultGracePeriodMinutes: 20 },
    { isActive: true, radiusMeters: 75, defaultGracePeriodMinutes: 10 },
    { isActive: true, radiusMeters: 75, defaultGracePeriodMinutes: 10 },
  ]);
  assert.deepEqual(consistent, {
    radiusMeters: 75,
    defaultGracePeriodMinutes: 10,
    hasInconsistentValues: true,
  });

  const uniform = resolveGlobalAttendancePolicy([
    { isActive: true, radiusMeters: 60, defaultGracePeriodMinutes: 5 },
    { isActive: false, radiusMeters: 60, defaultGracePeriodMinutes: 5 },
  ]);
  assert.deepEqual(uniform, {
    radiusMeters: 60,
    defaultGracePeriodMinutes: 5,
    hasInconsistentValues: false,
  });
});

test('validateGlobalPolicyDraft validates radius range and integer grace period', () => {
  const valid = validateGlobalPolicyDraft({
    radiusMeters: '120,5',
    defaultGracePeriodMinutes: '0',
  });
  assert.deepEqual(valid, {
    data: {
      radiusMeters: 120.5,
      defaultGracePeriodMinutes: 0,
    },
  });

  assert.match(
    validateGlobalPolicyDraft({ radiusMeters: '9', defaultGracePeriodMinutes: '15' }).error ?? '',
    /10 dan 500 meter/,
  );
  assert.match(
    validateGlobalPolicyDraft({ radiusMeters: '501', defaultGracePeriodMinutes: '15' }).error ?? '',
    /10 dan 500 meter/,
  );
  assert.match(
    validateGlobalPolicyDraft({ radiusMeters: '50', defaultGracePeriodMinutes: '-1' }).error ?? '',
    /bilangan bulat/,
  );
  assert.match(
    validateGlobalPolicyDraft({ radiusMeters: '50', defaultGracePeriodMinutes: '12.5' }).error ?? '',
    /bilangan bulat/,
  );
});

test('makeLabDraft and makeGlobalPolicyDraft apply global policy values', () => {
  const policy = { radiusMeters: 80, defaultGracePeriodMinutes: 10 };
  assert.deepEqual(makeGlobalPolicyDraft(policy), {
    radiusMeters: '80',
    defaultGracePeriodMinutes: '10',
  });

  const draft = makeLabDraft(
    {
      id: 'lab-a',
      name: 'Lab A',
      building: 'Gedung E',
      floor: 2,
      capacity: 30,
      latitude: -7.048,
      longitude: 110.44,
      radiusMeters: 40,
      defaultGracePeriodMinutes: 25,
      defaultFineAmount: 10000,
      isActive: true,
    },
    policy,
  );
  assert.equal(draft.radiusMeters, '80');
  assert.equal(draft.defaultGracePeriodMinutes, '10');
  assert.equal(draft.defaultFineAmount, '10000');
});
