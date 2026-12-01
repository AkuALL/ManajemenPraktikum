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
    defaultFineAmount: 1000,
    hasInconsistentValues: false,
  });

  const consistent = resolveGlobalAttendancePolicy([
    { isActive: false, radiusMeters: 100, defaultGracePeriodMinutes: 20, defaultFineAmount: 2000 },
    { isActive: true, radiusMeters: 75, defaultGracePeriodMinutes: 15, defaultFineAmount: 1000 },
    { isActive: true, radiusMeters: 75, defaultGracePeriodMinutes: 15, defaultFineAmount: 1000 },
  ]);
  assert.deepEqual(consistent, {
    radiusMeters: 75,
    defaultGracePeriodMinutes: 15,
    defaultFineAmount: 1000,
    hasInconsistentValues: true,
  });

  const uniform = resolveGlobalAttendancePolicy([
    { isActive: true, radiusMeters: 60, defaultGracePeriodMinutes: 15, defaultFineAmount: 1000 },
    { isActive: false, radiusMeters: 60, defaultGracePeriodMinutes: 15, defaultFineAmount: 1000 },
  ]);
  assert.deepEqual(uniform, {
    radiusMeters: 60,
    defaultGracePeriodMinutes: 15,
    defaultFineAmount: 1000,
    hasInconsistentValues: false,
  });
});

test('validateGlobalPolicyDraft validates radius, grace period, and per-minute fine', () => {
  const valid = validateGlobalPolicyDraft({
    radiusMeters: '120,5',
    defaultGracePeriodMinutes: '15',
    defaultFineAmount: '1000',
  });
  assert.deepEqual(valid, {
    data: {
      radiusMeters: 120.5,
      defaultGracePeriodMinutes: 15,
      defaultFineAmount: 1000,
    },
  });

  assert.match(
    validateGlobalPolicyDraft({
      radiusMeters: '9',
      defaultGracePeriodMinutes: '15',
      defaultFineAmount: '1000',
    }).error ?? '',
    /10 dan 500 meter/,
  );
  assert.match(
    validateGlobalPolicyDraft({
      radiusMeters: '501',
      defaultGracePeriodMinutes: '15',
      defaultFineAmount: '1000',
    }).error ?? '',
    /10 dan 500 meter/,
  );
  assert.match(
    validateGlobalPolicyDraft({
      radiusMeters: '50',
      defaultGracePeriodMinutes: '-1',
      defaultFineAmount: '1000',
    }).error ?? '',
    /bilangan bulat/,
  );
  assert.match(
    validateGlobalPolicyDraft({
      radiusMeters: '50',
      defaultGracePeriodMinutes: '12.5',
      defaultFineAmount: '1000',
    }).error ?? '',
    /bilangan bulat/,
  );
  assert.match(
    validateGlobalPolicyDraft({
      radiusMeters: '50',
      defaultGracePeriodMinutes: '15',
      defaultFineAmount: '-500',
    }).error ?? '',
    /bilangan bulat/,
  );
});

test('makeLabDraft and makeGlobalPolicyDraft apply global policy values', () => {
  const policy = { radiusMeters: 80, defaultGracePeriodMinutes: 15, defaultFineAmount: 1000 };
  assert.deepEqual(makeGlobalPolicyDraft(policy), {
    radiusMeters: '80',
    defaultGracePeriodMinutes: '15',
    defaultFineAmount: '1000',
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
  assert.equal(draft.defaultGracePeriodMinutes, '15');
  assert.equal(draft.defaultFineAmount, '1000');

  const blankDraft = makeLabDraft(undefined, policy);
  assert.equal(blankDraft.name, '');
  assert.equal(blankDraft.building, '');
  assert.equal(blankDraft.floor, '');
  assert.equal(blankDraft.capacity, '');
  assert.equal(blankDraft.roomCode, '');
  assert.equal(blankDraft.latitude, '');
  assert.equal(blankDraft.longitude, '');
  assert.equal(blankDraft.radiusMeters, '80');
  assert.equal(blankDraft.defaultGracePeriodMinutes, '15');
  assert.equal(blankDraft.defaultFineAmount, '1000');
});
