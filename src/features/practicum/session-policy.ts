import {
  DEFAULT_GRACE_PERIOD_MINUTES,
  LATE_FINE_AMOUNT,
  parseTimestampToMs,
} from '../fines/grace-period';

export function isSessionPastEndTime(endsAt: unknown, nowMs = Date.now()): boolean {
  const endsAtMs = parseTimestampToMs(endsAt);
  return endsAtMs !== null && nowMs >= endsAtMs;
}

export function applySessionExpiration<
  T extends { status: 'scheduled' | 'open' | 'closed'; endsAt: string; closedAt?: string },
>(session: T, nowMs = Date.now()): T {
  if (session.status !== 'closed' && isSessionPastEndTime(session.endsAt, nowMs)) {
    return {
      ...session,
      status: 'closed',
      closedAt: session.closedAt ?? session.endsAt,
    };
  }
  return session;
}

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
    // Keep legacy snapshot values for session writes. Fine issuance uses LATE_FINE_AMOUNT.
    fineAmount: readPolicyAmount(session?.fineAmount)
      ?? readPolicyAmount(lab?.defaultFineAmount) ?? LATE_FINE_AMOUNT,
  };
}

export function hasSessionPolicy(session: { gracePeriodMinutes?: unknown; fineAmount?: unknown }) {
  return readPolicyAmount(session.gracePeriodMinutes) !== undefined
    && readPolicyAmount(session.fineAmount) !== undefined;
}
