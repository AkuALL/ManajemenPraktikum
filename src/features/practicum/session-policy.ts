import { DEFAULT_FINE_AMOUNT, DEFAULT_GRACE_PERIOD_MINUTES } from '../fines/grace-period';

export function readPolicyAmount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function resolveSessionPolicy(
  session?: { gracePeriodMinutes?: unknown; fineAmount?: unknown },
  lab?: { defaultGracePeriodMinutes?: unknown; defaultFineAmount?: unknown },
) {
  return {
    gracePeriodMinutes: readPolicyAmount(session?.gracePeriodMinutes)
      ?? readPolicyAmount(lab?.defaultGracePeriodMinutes) ?? DEFAULT_GRACE_PERIOD_MINUTES,
    fineAmount: readPolicyAmount(session?.fineAmount)
      ?? readPolicyAmount(lab?.defaultFineAmount) ?? DEFAULT_FINE_AMOUNT,
  };
}

export function hasSessionPolicy(session: { gracePeriodMinutes?: unknown; fineAmount?: unknown }) {
  return readPolicyAmount(session.gracePeriodMinutes) !== undefined
    && readPolicyAmount(session.fineAmount) !== undefined;
}
