import "server-only";
import type { Reservation } from "./boardTypes";
import { addDays } from "./dates";
import { isDemo } from "./hostaway";
import { HOSTAWAY_PLATFORM_COMMISSION } from "./targets";
import { targetsConfigured } from "./boardTargets";
import { createAdminClient } from "@/lib/supabase/admin";
import { ukMidnight } from "@/lib/portal/period";

// Keapr Revenue Combined, shared by the board and the Finance page.
//   Hostaway bookings that didn't come from an offer: Keapr's 12% share of the booking total
// + Offers won: every offer marked Won on the offers page (managed and arbitraged), counted on the day it was
//   marked Won, at "worth to Keapr" (or booking value less the platform's commission if that's blank).
// If a won offer's booking then turns up in Hostaway, that Hostaway booking is left out, so nothing counts twice.
// Matching: same Hostaway property + check-in when the offer has a property; otherwise same check-in and
// check-out with a booking total close to the offer's value.

export interface CombinedPart {
  hostawayGross: number;
  hostawayNet: number;
  managedOffers: number;
  managedOffersCount: number;
  arbitraged: number;
  arbitragedCount: number;
  /** Won offers with no "worth to Keapr" yet (booking value less platform commission used). */
  estimated: number;
  offersWon: number;
  offersWonCount: number;
  total: number;
}

export interface OfferContext {
  available: boolean;
  error?: string;
  /** Hostaway reservation ids that belong to a won offer (left out of the Hostaway figure). */
  fromOffers: Set<number>;
  /** Won offers not found in Hostaway (yet). */
  managedUnmatched: number;
  won: Array<{ model: "managed" | "arbitraged"; wonAt: string; worth: number; estimated: boolean }>;
}

const MATCH_TOLERANCE = 0.35; // without a property, a booking's total must be within 35% of the offer's value

/** Loads won offers and matches them to Hostaway reservations. `fromDay` = earliest day any figure needs. */
export async function loadOfferContext(reservations: Reservation[], fromDay: string): Promise<OfferContext> {
  const empty: OfferContext = { available: false, fromOffers: new Set(), managedUnmatched: 0, won: [] };
  if (isDemo()) return { ...empty, error: "Demo data" };
  if (!targetsConfigured()) return { ...empty, error: "Offers database not connected" };
  try {
    const db = createAdminClient();
    const { data, error } = await db
      .from("offers")
      .select("model, hostaway_listing_id, check_in, check_out, worth_to_keapr, booking_value, commission_value, outcome_at, sent_at")
      .eq("outcome", "won")
      .gte("sent_at", ukMidnight(addDays(fromDay, -400)).toISOString())
      .limit(50000);
    if (error) throw new Error(error.message);

    const byListing = new Map<string, Reservation[]>();
    const byDates = new Map<string, Reservation[]>();
    for (const r of reservations) {
      if (r.status !== "confirmed") continue;
      const k1 = `${r.listingId}|${r.arrival}`;
      (byListing.get(k1) ?? byListing.set(k1, []).get(k1)!).push(r);
      const k2 = `${r.arrival}|${r.departure}`;
      (byDates.get(k2) ?? byDates.set(k2, []).get(k2)!).push(r);
    }

    const fromOffers = new Set<number>();
    const fromIso = ukMidnight(fromDay).toISOString();
    const won: OfferContext["won"] = [];
    let unmatched = 0;
    for (const o of data ?? []) {
      const value = Number(o.booking_value) || 0;
      // Match to Hostaway so the booking isn't counted twice.
      let hit: Reservation | undefined;
      if (o.check_in) {
        if (o.hostaway_listing_id) {
          const cands = (byListing.get(`${Number(o.hostaway_listing_id)}|${o.check_in}`) ?? []).filter((r) => !fromOffers.has(r.id));
          hit = cands.find((r) => !o.check_out || r.departure === o.check_out) ?? cands[0];
        } else if (o.check_out && value > 0) {
          const cands = (byDates.get(`${o.check_in}|${o.check_out}`) ?? [])
            .filter((r) => !fromOffers.has(r.id) && Math.abs(r.total - value) <= value * MATCH_TOLERANCE)
            .sort((x, y) => Math.abs(x.total - value) - Math.abs(y.total - value));
          hit = cands[0];
        }
      }
      if (hit) fromOffers.add(hit.id);
      else unmatched++;

      const wonAt = String(o.outcome_at ?? o.sent_at);
      if (wonAt < fromIso) continue;
      won.push({
        model: o.model === "managed" ? "managed" : "arbitraged",
        wonAt,
        worth: o.worth_to_keapr !== null ? Number(o.worth_to_keapr) || 0 : value - (Number(o.commission_value) || 0),
        estimated: o.worth_to_keapr === null,
      });
    }
    return { available: true, fromOffers, managedUnmatched: unmatched, won };
  } catch (e) {
    return { ...empty, error: e instanceof Error ? e.message : "Offers not available" };
  }
}

/** Keapr Revenue Combined between two days (inclusive, UK dates). `reservations` = whole portfolio. */
export function combinedFor(ctx: OfferContext, reservations: Reservation[], start: string, end: string): CombinedPart {
  const keep = HOSTAWAY_PLATFORM_COMMISSION; // Keapr's 12% is what the booking is worth to us
  let other = 0;
  for (const r of reservations) {
    if (r.status !== "confirmed" || ctx.fromOffers.has(r.id)) continue; // offer bookings count on the offers side
    const d = r.bookedOn.slice(0, 10);
    if (d < start || d > end) continue;
    other += r.total;
  }
  const from = ukMidnight(start).toISOString();
  const to = ukMidnight(addDays(end, 1)).toISOString();
  let man = 0, manN = 0, arb = 0, arbN = 0, est = 0;
  for (const o of ctx.won) {
    if (o.wonAt < from || o.wonAt >= to) continue;
    if (o.model === "managed") { man += o.worth; manN++; }
    else { arb += o.worth; arbN++; }
    if (o.estimated) est++;
  }
  const hostawayNet = Math.round(other * keep);
  const offersWon = Math.round(man) + Math.round(arb);
  return {
    hostawayGross: Math.round(other),
    hostawayNet,
    managedOffers: Math.round(man),
    managedOffersCount: manN,
    arbitraged: Math.round(arb),
    arbitragedCount: arbN,
    estimated: est,
    offersWon,
    offersWonCount: manN + arbN,
    total: hostawayNet + offersWon,
  };
}

/** Monday of the week containing `day` (YYYY-MM-DD). */
export function weekStart(day: string): string {
  const wd = new Date(day + "T12:00:00Z").getUTCDay(); // 0 = Sunday
  return addDays(day, -((wd + 6) % 7));
}

/** The earliest day `recentCombined` needs offers loaded from. */
export function recentFrom(today: string): string {
  return addDays(weekStart(today), -7);
}

export interface CombinedRecent {
  today: number;
  /** Yesterday, for comparison. */
  yesterday: number;
  /** Monday to today. */
  week: number;
  weekStart: string;
  /** Last week, Monday to the same weekday. */
  lastWeekToDate: number;
  /** Full breakdowns for the Day / Week toggle. */
  dayPart: CombinedPart;
  weekPart: CombinedPart;
}

/** Keapr Revenue Combined for today and this week (Mon–today), with yesterday and last week to the same day. */
export function recentCombined(ctx: OfferContext, reservations: Reservation[], today: string): CombinedRecent {
  const ws = weekStart(today);
  const t = (a: string, b: string) => combinedFor(ctx, reservations, a, b).total;
  const dayPart = combinedFor(ctx, reservations, today, today);
  const weekPart = combinedFor(ctx, reservations, ws, today);
  return {
    dayPart,
    weekPart,
    today: dayPart.total,
    yesterday: t(addDays(today, -1), addDays(today, -1)),
    week: weekPart.total,
    weekStart: ws,
    lastWeekToDate: t(addDays(ws, -7), addDays(today, -7)),
  };
}
