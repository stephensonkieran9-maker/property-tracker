// Client-safe: why offers are lost, and the shape of the lost-by-location data.
// Turning a typed location into a town happens on the server (lostAreas.ts).

export const LOST_REASONS = [
  ["price", "Price too high"],
  ["dates", "Dates not available"],
  ["location", "Wrong location"],
  ["property", "Property didn't suit"],
  ["competitor", "Went with someone else"],
  ["terms", "Payment / credit terms"],
  ["no_reply", "No reply"],
  ["other", "Other"],
] as const;

export type LostReason = (typeof LOST_REASONS)[number][0];

export const isLostReason = (v: unknown): v is LostReason => LOST_REASONS.some(([k]) => k === v);
export const reasonLabel = (k: string | null | undefined) => LOST_REASONS.find(([x]) => x === k)?.[1] ?? "No reason given";

/** Offers with nothing typed for the location or address. */
export const NO_LOCATION = "No location given";
/** Offers whose location couldn't be matched to a town. Tap the row to see what was typed. */
export const UNCLEAR = "Unclear location";
export const isCatchAll = (area: string) => area === NO_LOCATION || area === UNCLEAR;

// Shape of /api/portal/admin/lost.
export interface LostArea {
  area: string;
  /** How the location was typed, most common first. */
  variants: Array<{ text: string; count: number }>;
  lost: number;
  won: number;
  winRate: number | null;
  lostValue: number;
  lostWorth: number;
  /** Lost offers with no worth to Keapr typed in. */
  lostWorthMissing: number;
  managedLost: number;
  arbitragedLost: number;
  reasons: Record<string, number>;
  /** Offers lost per month, lined up with `months`. */
  trend: number[];
  trendWon: number[];
}

export interface LostData {
  mode: "month" | "ytd";
  month: string;
  year: number;
  /** The 12 months shown on the month-by-month view, oldest first. */
  months: string[];
  areas: LostArea[];
  reasonsReady: boolean;
  people: Array<{ id: string; name: string }>;
}

export interface LostRow {
  id: string;
  user_id: string;
  location: string | null;
  address: string | null;
  outcome: "won" | "lost";
  outcome_at: string;
  model: "managed" | "arbitraged";
  booking_value: number | string;
  worth_to_keapr: number | string | null;
  lost_reason?: string | null;
}
