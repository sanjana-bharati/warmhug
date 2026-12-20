export type Role = 'DONOR' | 'NGO' | 'INDIVIDUAL' | 'VOLUNTEER';
export type Verification = 'NOT_SUBMITTED' | 'PENDING' | 'NEEDS_INFO' | 'VERIFIED' | 'REJECTED';
export type Tier = 'NEW' | 'VERIFIED' | 'TRUSTED';
export type Urgency = 'LOW' | 'MEDIUM' | 'HIGH';
export type Receiving = 'SELF_PICKUP' | 'DONOR_DROPOFF' | 'VOLUNTEER_DELIVERY';

export const CATEGORIES = ['Jackets', 'Sweaters', 'Hoodies', 'Blankets', 'Woollen Clothes', 'Thermal Wear', 'Gloves', 'Caps', 'Scarves', 'Socks', 'Shoes', 'Other'] as const;
export const categoryLabel = (c: string) => (c === 'Other' ? 'Other winter essentials' : c);
export const CONDITIONS = ['New', 'Like New', 'Good'] as const;

export interface Profile {
  userId: string; email: string; displayName: string; city: string; phone?: string; role: Role;
  verificationStatus: Verification; trustTier: Tier; isAdmin: boolean; suspended: boolean; suspendedReason?: string;
  rating: number | null; ratingCount: number; completedDonations: number; completedDeliveries: number; receiptsCompleted: number; createdAt: string;
}
export interface Me { profile: Profile | null; isAdmin: boolean; email: string }

export interface DonationCard {
  id: string; name: string; category: string; size: string; condition: string; city: string; description: string; colour?: string;
  available: number; quantity: number; status: string; fulfilment: 'DROPOFF' | 'VOLUNTEER_PICKUP'; availabilityNote?: string;
  createdAt: string; donorTrust: Tier; imageUrl: string | null;
}
export interface OwnDonation extends DonationCard {
  allocatedQty: number; completedQty: number; pickupAddress?: string; review?: { reasons: string[]; autoApproved?: boolean };
  reviewNote?: string; withdrawn: boolean; aiSuggestion?: AiSuggestion;
}
export interface AdminDonation extends OwnDonation { donor: { displayName: string; email: string; trustTier: Tier; openReports: number } | null }
export interface AiSuggestion { itemName: string; category: string; colour: string; features: string[]; description: string; isWinterItem: boolean; confidence: 'low' | 'medium' | 'high' }

export interface Fairness { urgency: number; quantityFit: number; waiting: number; proximity: number; recentReceiptPenalty: number; total: number; waitingDays: number; recentReceiptCount: number }
export interface Decision { donationId: string; at: string; rank: number; of: number; quantity: number; fairness: Fairness; explanation: string }

export interface RequestItem {
  id: string; category: string; size: string; quantity: number; remaining: number; allocatedQty: number; completedQty: number;
  city: string; urgency: Urgency; reason: string; receivingMethod: Receiving; deliveryAddress?: string; status: string;
  adminNote?: string; lastDecision?: Decision; withdrawn: boolean; createdAt: string;
}
export interface AdminRequest extends RequestItem { requester: { displayName: string; email: string; role: Role; verificationStatus: Verification; receiptsCompleted: number } | null }

export interface Contact { name: string; phone: string | null }
export interface PublicPerson { displayName: string; role: Role; trustTier: Tier; rating: number | null; ratingCount: number }
export interface TimelineEntry { status: string; at: string; by: string; note?: string }
export interface Allocation {
  id: string; viewerRole: 'DONOR' | 'RECIPIENT' | 'VOLUNTEER' | 'ADMIN'; status: string; quantity: number; deliveryMode: Receiving;
  handingParty: 'DONOR' | 'VOLUNTEER';
  item: { name: string; category: string; size: string; condition: string; city: string; imageUrl: string | null };
  donationId: string; requestId: string; recipientLabel: string; recipientCity: string; urgency: Urgency;
  donor: PublicPerson | null; volunteer: PublicPerson | null; recipient: { displayName: string; role: Role } | PublicPerson | null;
  timeline: TimelineEntry[]; reason: string; fairness?: Fairness; matchScore?: number; rank?: number; source: 'ENGINE' | 'ADMIN';
  handoverCode?: string;
  handover: { pickupAddress?: string | null; dropAddress?: string | null; donorContact?: Contact | null; recipientContact?: Contact | null; volunteerContact?: Contact | null };
  issue: { type: string; note: string; by: string; at: string } | null; createdAt: string; updatedAt: string; completedAt?: string;
  canRate: ('DONOR' | 'VOLUNTEER')[]; canThank: boolean; thankYouSent: boolean;
}
export interface Job { id: string; status: string; city: string; pickupCity: string; dropCity: string; itemSummary: string; category: string; quantity: number; urgency: Urgency; createdAt: string }
export interface Note { id: string; direction: 'received' | 'sent'; message: string | null; hidden: boolean; from: string; itemName: string; createdAt: string }
export interface Rating { id: string; score: number; comment?: string; raterRole: string; target: string; itemName: string; createdAt: string }
export interface Notification { id: string; type: string; title: string; body: string; link: string; read: boolean; createdAt: string }
export interface Impact { itemsDonated: number; donationsListed: number; donationsCompleted: number; allocationsCompleted: number; essentialsDistributed: number; recipientsHelped: number; ngosSupported: number; volunteerDeliveries: number }

export interface VerificationQueueItem {
  userId: string; role: Role; status: string; flag: 'CLEAR' | 'REVIEW' | 'FLAGGED' | 'AI_UNAVAILABLE';
  ai: { level: string; confidence: number | null; issues: string[]; summary: string }; details: Record<string, string | boolean>;
  submittedAt: string; decidedAt?: string; note?: string; history: { at: string; action: string; by: string; note?: string }[];
  user: { displayName: string; email: string; city: string; createdAt: string } | null; documents: string[];
}
export interface Report {
  id: string; targetType: string; targetId: string; reason: string; createdAt: string; content: unknown;
  targetUser: { userId: string; displayName: string; email: string; role: Role; trustTier: Tier; openReports: number; suspended: boolean } | null;
}
export interface Issue { issueId: string; type: string; note: string; reportedBy: string; createdAt: string; allocation: Allocation | null }
export interface AuditEntry { id: string; kind: string; actor: string; action: string; details: any; createdAt: string }
export interface AdminUser extends Profile { openReports: number; trustLocked: boolean }
export interface Overview {
  queues: { pendingVerifications: number; pendingRequests: number; pendingDonations: number; openReports: number; openIssues: number; openJobs: number };
  live: { liveDonations: number; openRequests: number }; impact: Impact;
}
