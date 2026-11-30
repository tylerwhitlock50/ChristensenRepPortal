/**
 * "New to the portal?" — the card on a new rep's Overview that points at
 * the three places to start and at Getting started. Pure, for
 * tests/unit/welcome.test.ts; storage is composables/useWelcomeCard.ts.
 *
 * Shown while all three hold:
 *   - the rep hasn't pressed "Got it";
 *   - their login is under WELCOME_ACCOUNT_DAYS old (a rep set up in
 *     August doesn't need it, even on a new phone);
 *   - this device first showed it under WELCOME_SHOW_DAYS ago, so a rep
 *     who never dismisses it isn't nagged forever.
 */

const DAY_MS = 86_400_000
export const WELCOME_ACCOUNT_DAYS = 60
export const WELCOME_SHOW_DAYS = 14

export interface WelcomeInputs {
  /** The auth user's created_at (ISO). */
  createdAt: string | null | undefined
  /** When this device first showed the card (ms), or null if never. */
  firstSeenAt: number | null
  dismissed: boolean
  now: number
}

export function welcomeVisible({ createdAt, firstSeenAt, dismissed, now }: WelcomeInputs): boolean {
  if (dismissed) return false
  const created = createdAt ? Date.parse(createdAt) : NaN
  if (!Number.isFinite(created) || now - created > WELCOME_ACCOUNT_DAYS * DAY_MS) return false
  if (firstSeenAt != null && now - firstSeenAt > WELCOME_SHOW_DAYS * DAY_MS) return false
  return true
}
