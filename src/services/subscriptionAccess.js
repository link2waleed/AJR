/**
 * Who gets full access to AJR.
 *
 * Paid subscribers: active RevenueCat entitlement (mirrored to
 * users/{uid}.isProUser in Firestore).
 *
 * Grandfathered users: accounts created before the paywall launched keep full
 * access for free. They have no subscription, so isProUser stays false for
 * them; use hasPremiumAccess (SubscriptionContext) to decide what to show.
 */

// Accounts created before this moment are grandfathered.
export const GRANDFATHER_CUTOFF = new Date('2026-07-01T00:00:00Z');

/** Parse Firebase Auth metadata.creationTime (ISO string, or ms as number/string). */
export const parseCreationTime = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const asNumber = typeof value === 'number' ? value : (/^\d+$/.test(String(value)) ? Number(value) : NaN);
    const date = Number.isFinite(asNumber) ? new Date(asNumber) : new Date(value);
    return isNaN(date.getTime()) ? null : date;
};

/** True if the Firebase Auth user's account predates the paywall. */
export const isGrandfatheredUser = (user) => {
    try {
        const created = parseCreationTime(user?.metadata?.creationTime);
        return !!created && created < GRANDFATHER_CUTOFF;
    } catch (e) {
        console.warn('Error checking grandfather status:', e);
        return false;
    }
};
