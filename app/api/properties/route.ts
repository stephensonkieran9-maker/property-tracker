import { NextResponse } from "next/server";
import { requireMember } from "@/lib/portal/auth";
import { fetchAllListings, isDemo } from "@/lib/hostaway";
import { getSnapshot } from "@/lib/snapshot";
import { mockRawData } from "@/lib/mockBoard";
import { getHoldState, updateHold, type HoldState } from "@/lib/onHold";
import { londonToday } from "@/lib/dates";
import type { Listing } from "@/lib/types";
import type { Reservation } from "@/lib/boardTypes";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "private, no-store" };

async function source(): Promise<{ listings: Listing[]; reservations: Reservation[] }> {
  if (isDemo()) return { listings: await fetchAllListings(), reservations: mockRawData().reservations };
  const s = await getSnapshot();
  return { listings: s.listings, reservations: s.reservations };
}

function body(listings: Listing[], reservations: Reservation[], state: HoldState) {
  const today = londonToday();
  const lastStay = new Map<number, string>();
  const nextStay = new Map<number, string>();
  for (const r of reservations) {
    if (r.status !== "confirmed") continue;
    if (r.arrival <= today) {
      if ((lastStay.get(r.listingId) ?? "") < r.arrival) lastStay.set(r.listingId, r.arrival);
    } else if (!nextStay.has(r.listingId) || nextStay.get(r.listingId)! > r.arrival) {
      nextStay.set(r.listingId, r.arrival);
    }
  }
  const byId = new Map(state.entries.map((e) => [e.id, e]));
  const ids = new Set(listings.map((l) => l.id));
  return {
    properties: listings
      .map((l) => {
        const e = byId.get(l.id);
        return {
          id: l.id,
          name: l.name,
          city: l.city?.trim() || "Other",
          onboardedAt: l.onboardedAt,
          onHold: !!e,
          since: e?.since ?? null,
          by: e?.by ?? null,
          note: e?.note ?? null,
          lastArrival: lastStay.get(l.id) ?? null,
          nextArrival: nextStay.get(l.id) ?? null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    // On hold but no longer in Hostaway (they'll show as lost on Growth).
    gone: state.entries.filter((e) => !ids.has(e.id)),
    unmatchedSeed: state.unmatchedSeed,
  };
}

export async function GET() {
  try {
    const { listings, reservations } = await source();
    const state = await getHoldState(listings);
    return NextResponse.json(body(listings, reservations, state), { headers: NO_STORE });
  } catch (e) {
    console.error("[properties]", e);
    return NextResponse.json({ error: "Couldn't load properties from Hostaway." }, { status: 502 });
  }
}

// { id, onHold, note? }  ·  { id, note }  ·  { dismissUnmatched: true }
export async function POST(req: Request) {
  const auth = await requireMember("admin");
  if ("res" in auth) return auth.res;
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; onHold?: unknown; note?: unknown; dismissUnmatched?: unknown };

  try {
    const { listings, reservations } = await source();
    let state: HoldState;
    if (b.dismissUnmatched === true) {
      state = await updateHold({ kind: "dismissUnmatched" }, listings);
    } else {
      const id = Number(b.id);
      if (!Number.isInteger(id)) return NextResponse.json({ error: "Pick a property." }, { status: 400 });
      const note = typeof b.note === "string" ? b.note : undefined;
      if (typeof b.onHold === "boolean") {
        const l = listings.find((x) => x.id === id);
        const cur = await getHoldState(listings, true);
        if (!l && !cur.entries.some((e) => e.id === id)) return NextResponse.json({ error: "That property isn't in Hostaway." }, { status: 404 });
        state = await updateHold(
          { kind: "hold", id, name: l?.name ?? cur.entries.find((e) => e.id === id)!.name, onHold: b.onHold, by: auth.me.name || auth.me.email, note },
          listings
        );
      } else if (note !== undefined) {
        state = await updateHold({ kind: "note", id, note }, listings);
      } else {
        return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
      }
    }
    return NextResponse.json(body(listings, reservations, state), { headers: NO_STORE });
  } catch (e) {
    console.error("[properties] save", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save the change." }, { status: 500 });
  }
}
