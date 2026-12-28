export const SECRET_ADMIN_TAP_TARGET = 9;
export const SECRET_ADMIN_TAP_WINDOW_MS = 2500;
export const SUPER_ADMIN_EMAIL = 'cyberufi@gmail.com';

export interface SecretTapState {
  count: number;
  lastTapMs: number;
}

export interface SecretTapAdvanceResult {
  nextState: SecretTapState;
  unlocked: boolean;
}

export function createInitialSecretTapState(): SecretTapState {
  return { count: 0, lastTapMs: 0 };
}

/**
 * Advances the hidden 9-tap Super Admin gesture state.
 * Resets automatically if the gap between consecutive taps exceeds the allowed window,
 * preventing accidental activation during normal use.
 */
export function advanceSecretTapState(
  prev: SecretTapState,
  nowMs: number,
  target: number = SECRET_ADMIN_TAP_TARGET,
  windowMs: number = SECRET_ADMIN_TAP_WINDOW_MS
): SecretTapAdvanceResult {
  const withinWindow = prev.count > 0 && nowMs - prev.lastTapMs <= windowMs;
  const nextCount = withinWindow ? prev.count + 1 : 1;

  if (nextCount >= target) {
    return {
      nextState: { count: 0, lastTapMs: 0 },
      unlocked: true,
    };
  }

  return {
    nextState: { count: nextCount, lastTapMs: nowMs },
    unlocked: false,
  };
}

export function isSuperAdminEmail(email: string | null | undefined): boolean {
  if (!email || typeof email !== 'string') return false;
  return email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}
