/** Shared vocabulary for the whole backend: categories, roles, statuses and transition rules. */

export const CATEGORIES = [
  'Jackets', 'Sweaters', 'Hoodies', 'Blankets', 'Woollen Clothes', 'Thermal Wear',
  'Gloves', 'Caps', 'Scarves', 'Socks', 'Shoes', 'Other',
] as const;
export const CONDITIONS = ['New', 'Like New', 'Good'] as const;
export const URGENCIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type Urgency = typeof URGENCIES[number];

/** Roles a person can apply for. ADMIN is only ever granted through the Cognito ADMIN group. */
export const APPLY_ROLES = ['DONOR', 'NGO', 'INDIVIDUAL', 'VOLUNTEER'] as const;
export type Role = typeof APPLY_ROLES[number];
export const RECIPIENT_ROLES: readonly Role[] = ['NGO', 'INDIVIDUAL'];

export const VERIFICATION = ['NOT_SUBMITTED', 'PENDING', 'NEEDS_INFO', 'VERIFIED', 'REJECTED'] as const;
export type VerificationStatus = typeof VERIFICATION[number];
export type TrustTier = 'NEW' | 'VERIFIED' | 'TRUSTED';

export const FULFILMENT = ['DROPOFF', 'VOLUNTEER_PICKUP'] as const;
export const RECEIVING = ['SELF_PICKUP', 'DONOR_DROPOFF', 'VOLUNTEER_DELIVERY'] as const;
export type Receiving = typeof RECEIVING[number];

/**
 * Donation statuses. `PENDING` is the stored value for "Pending Review" and is kept for
 * compatibility with records written by the original WarmConnect backend. Legacy `CLAIMED`
 * rows are read as FULLY_ALLOCATED. Draft lives in the browser until submitted.
 */
export const DONATION_STATUS = ['PENDING', 'AVAILABLE', 'PARTIALLY_ALLOCATED', 'FULLY_ALLOCATED', 'COMPLETED', 'REJECTED', 'CANCELLED'] as const;
export type DonationStatus = typeof DONATION_STATUS[number] | 'CLAIMED';

export const REQUEST_STATUS = ['PENDING_REVIEW', 'NEEDS_INFO', 'OPEN', 'PARTIALLY_ALLOCATED', 'FULLY_ALLOCATED', 'COMPLETED', 'REJECTED', 'CANCELLED'] as const;
export type RequestStatus = typeof REQUEST_STATUS[number];

export const ALLOCATION_STATUS = ['MATCHED', 'ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY', 'RECEIVED', 'COMPLETED', 'FAILED', 'CANCELLED'] as const;
export type AllocationStatus = typeof ALLOCATION_STATUS[number];
export const ACTIVE_ALLOCATION: readonly AllocationStatus[] = ['MATCHED', 'ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY'];

export const MATCHABLE_DONATION: readonly string[] = ['AVAILABLE', 'PARTIALLY_ALLOCATED'];
export const MATCHABLE_REQUEST: readonly string[] = ['OPEN', 'PARTIALLY_ALLOCATED'];

const TRANSITIONS: Record<string, Record<string, readonly string[]>> = {
  donation: {
    PENDING: ['AVAILABLE', 'REJECTED', 'CANCELLED'],
    AVAILABLE: ['PARTIALLY_ALLOCATED', 'FULLY_ALLOCATED', 'CANCELLED'],
    PARTIALLY_ALLOCATED: ['AVAILABLE', 'FULLY_ALLOCATED', 'COMPLETED', 'CANCELLED'],
    FULLY_ALLOCATED: ['AVAILABLE', 'PARTIALLY_ALLOCATED', 'COMPLETED'],
    CLAIMED: ['AVAILABLE', 'PARTIALLY_ALLOCATED', 'COMPLETED'],
    COMPLETED: [], REJECTED: [], CANCELLED: [],
  },
  request: {
    PENDING_REVIEW: ['OPEN', 'NEEDS_INFO', 'REJECTED', 'CANCELLED'],
    NEEDS_INFO: ['PENDING_REVIEW', 'CANCELLED', 'REJECTED'],
    OPEN: ['PARTIALLY_ALLOCATED', 'FULLY_ALLOCATED', 'CANCELLED'],
    PARTIALLY_ALLOCATED: ['OPEN', 'FULLY_ALLOCATED', 'COMPLETED', 'CANCELLED'],
    FULLY_ALLOCATED: ['OPEN', 'PARTIALLY_ALLOCATED', 'COMPLETED'],
    COMPLETED: [], REJECTED: [], CANCELLED: [],
  },
  allocation: {
    MATCHED: ['ACCEPTED', 'FAILED', 'CANCELLED'],
    ACCEPTED: ['HANDOVER_ARRANGED', 'ON_THE_WAY', 'COMPLETED', 'FAILED', 'CANCELLED', 'MATCHED'],
    HANDOVER_ARRANGED: ['ON_THE_WAY', 'COMPLETED', 'FAILED', 'CANCELLED', 'MATCHED'],
    ON_THE_WAY: ['COMPLETED', 'FAILED', 'MATCHED'],
    FAILED: ['MATCHED', 'CANCELLED'],
    RECEIVED: ['COMPLETED'], COMPLETED: [], CANCELLED: [],
  },
};

export function canTransition(kind: 'donation' | 'request' | 'allocation', from: string, to: string) {
  if (from === to) return true;
  return (TRANSITIONS[kind][from] ?? []).includes(to);
}

/** Status derived from quantities after any allocation change (donations and requests share the rule). */
export function quantityStatus(total: number, open: number, allocated: number, completed: number) {
  if (open <= 0 && allocated <= 0 && completed > 0) return 'COMPLETED';
  if (open <= 0) return 'FULLY_ALLOCATED';
  if (open >= total) return total > 0 && completed === 0 && allocated === 0 ? 'BASE' : 'PARTIALLY_ALLOCATED';
  return 'PARTIALLY_ALLOCATED';
}
export const donationStatusFor = (total: number, available: number, allocated: number, completed: number) => {
  const s = quantityStatus(total, available, allocated, completed);
  return s === 'BASE' ? 'AVAILABLE' : s;
};
export const requestStatusFor = (total: number, remaining: number, allocated: number, completed: number) => {
  const s = quantityStatus(total, remaining, allocated, completed);
  return s === 'BASE' ? 'OPEN' : s;
};

/** The single GSI partition a donation lives in. Partially allocated stock stays in the marketplace partition. */
export const donationPartition = (status: string) =>
  `DONATION#${status === 'PARTIALLY_ALLOCATED' ? 'AVAILABLE' : status}`;
