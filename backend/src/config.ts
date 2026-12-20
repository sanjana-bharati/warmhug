/**
 * Every tunable threshold lives here. Values can be overridden with environment
 * variables on the Lambda (see infrastructure/template.yaml) without code changes.
 */
const num = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && process.env[name] !== '' && process.env[name] !== undefined ? v : fallback;
};
const flag = (name: string, fallback: boolean) =>
  process.env[name] === undefined ? fallback : ['1', 'true', 'yes'].includes(String(process.env[name]).toLowerCase());
const list = (name: string, fallback: string[]) =>
  process.env[name] ? String(process.env[name]).split(',').map(s => s.trim()).filter(Boolean) : fallback;

export const config = {
  /** AI-assisted verification confidence bands (0..1 as returned by the model). */
  verification: {
    highConfidence: num('VERIFY_HIGH_CONFIDENCE', 0.85),
    mediumConfidence: num('VERIFY_MEDIUM_CONFIDENCE', 0.6),
    /** Roles that may be auto-approved on a clear, high-confidence AI check. Individuals never are. */
    autoApproveRoles: list('VERIFY_AUTO_APPROVE_ROLES', ['NGO', 'VOLUNTEER']).filter(r => r !== 'INDIVIDUAL'),
  },
  trust: {
    verifiedMinCompleted: num('TRUST_VERIFIED_MIN_COMPLETED', 1),
    trustedMinCompleted: num('TRUST_TRUSTED_MIN_COMPLETED', 5),
    trustedMinRatings: num('TRUST_TRUSTED_MIN_RATINGS', 3),
    trustedMinAverage: num('TRUST_TRUSTED_MIN_AVERAGE', 4.3),
    /** Share of trusted-donor donations still sent to manual review at random. */
    spotCheckRate: num('TRUST_SPOT_CHECK_RATE', 0.1),
  },
  fairness: {
    urgency: { HIGH: num('FAIR_URGENCY_HIGH', 40), MEDIUM: num('FAIR_URGENCY_MEDIUM', 25), LOW: num('FAIR_URGENCY_LOW', 10) },
    quantityFitMax: num('FAIR_QUANTITY_FIT_MAX', 20),
    waitingMax: num('FAIR_WAITING_MAX', 25),
    waitingFullDays: num('FAIR_WAITING_FULL_DAYS', 14),
    proximity: num('FAIR_PROXIMITY', 10),
    recentReceiptPenalty: num('FAIR_RECENT_RECEIPT_PENALTY', 5),
    recentReceiptPenaltyCap: num('FAIR_RECENT_RECEIPT_PENALTY_CAP', 15),
    recentReceiptDays: num('FAIR_RECENT_RECEIPT_DAYS', 30),
    /** When true, automatic allocation only pairs donations and requests in the same city. */
    sameCityOnly: flag('MATCH_SAME_CITY_ONLY', true),
  },
  requests: {
    maxActiveNgo: num('REQUEST_MAX_ACTIVE_NGO', 20),
    maxActiveIndividual: num('REQUEST_MAX_ACTIVE_INDIVIDUAL', 3),
    maxQuantityIndividual: num('REQUEST_MAX_QTY_INDIVIDUAL', 5),
    maxQuantityNgo: num('REQUEST_MAX_QTY_NGO', 500),
  },
  delivery: {
    maxCodeAttempts: num('HANDOVER_MAX_CODE_ATTEMPTS', 5),
  },
  uploads: {
    imageMaxBytes: 3_500_000,
    documentMaxBytes: 8_000_000,
  },
};
export type Config = typeof config;
