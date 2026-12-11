// Properties "on hold": still in Hostaway, but left out of every reporting figure
// (occupancy, bookings, revenue, Keapr Revenue Combined, Finance, Hostaway-linked
// targets, property count). Guest messages for them still show in the inbox.
//
// The list is a small JSON file in Vercel Blob (same store as loss tracking), or
// .data/on-hold.json in local dev. It's cached in memory for a few seconds; the
// instance that saves a change sees it straight away, others within ~a minute.
//
// First run: if no file exists yet, it's created from SEED_NAMES (the properties
// Kieran gave on 10 Dec 2026), matched to Hostaway listings by name. Names that
// didn't match are kept in `unmatchedSeed` and shown on the Properties page.
import { promises as fs } from "fs";
import path from "path";

export interface HoldEntry {
  id: number;
  name: string;
  /** YYYY-MM-DD the property was put on hold. */
  since: string;
  by?: string;
  note?: string;
}

export interface HoldState {
  entries: HoldEntry[];
  unmatchedSeed: string[];
  updatedAt: string;
}

const SEED_NAMES = [
  "The Ipswich Snug Spacious 3BR Retreat FREE Parking",
  "Spacious 4-Bedroom Haven in Orpington Retreat",
  "Contractor Stay Hatfield | Free Parking | Sleeps 4",
  "Elizabeth Line Retreat – Modern 2BR Flat in Hayes",
  "The Bay Cottage: 4BR Retreat in Cape Maclear",
  "Room 10 - Manor Park Country House, Wales",
  "Bright and Cosy South London 2BR House with Garden & Terrace",
  "Modern & Spacious 4-Bedroom Residence in Crumpsall",
  "Spacious 5BR Home with Parking in Central Horsham",
  "Central Horsham 5BR Home | Parking | Pets Allowed",
  "Wembley Garden Retreat |4BR|Sleeps 7|Near Station",
  "Spacious 3BR Flat Sleeps 8 in Greenford",
  "Peacock Lodge Quirky & Tranquil Home Away from Home",
  "1BR Flat near M6Jct23/A580 with multi car parking",
  "2B/2B Haydock Flat M6 J23 A580 Gated Parking",
];

const PRIVATE_PATH = "keapr-board/settings/on-hold.private.json";
const PUBLIC_PATH = "keapr-board/settings/on-hold.json";
const FILE = path.join(process.cwd(), ".data", "on-hold.json");
const TTL_MS = 15_000;

let mem: { state: HoldState; at: number } | null = null;

const blobOn = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

/** Lower case, letters and digits only: "Hatfield | Free Parking" = "hatfield free parking". */
export const normName = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

/** Last storage error, shown on the Properties page if saving fails. */
export let lastHoldError: string | null = null;

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * null = no file yet; "error" = couldn't read (never reseed on an error).
 * Same order as the snapshot: a private file first, then a public one, because
 * some Blob stores only allow one or the other.
 */
async function read(): Promise<HoldState | null | "error"> {
  if (!blobOn()) {
    try {
      return tidy(JSON.parse(await fs.readFile(FILE, "utf8")));
    } catch (e) {
      return (e as NodeJS.ErrnoException)?.code === "ENOENT" ? null : "error";
    }
  }
  const blob = await import("@vercel/blob");
  try {
    const r = await blob.get(PRIVATE_PATH, { access: "private", useCache: false });
    if (r && r.statusCode === 200) return tidy(JSON.parse(await new Response(r.stream).text()));
  } catch (e) {
    console.warn("[on-hold] private read failed:", errMsg(e));
  }
  try {
    const { blobs } = await blob.list({ prefix: PUBLIC_PATH, limit: 1 });
    const hit = blobs.find((b) => b.pathname === PUBLIC_PATH);
    if (!hit) return null;
    const res = await fetch(`${hit.url}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return "error";
    return tidy(await res.json());
  } catch (e) {
    lastHoldError = "read: " + errMsg(e);
    console.error("[on-hold] read failed:", e);
    return "error";
  }
}

const tidy = (s: Partial<HoldState>): HoldState => ({
  entries: s.entries ?? [],
  unmatchedSeed: s.unmatchedSeed ?? [],
  updatedAt: s.updatedAt ?? "",
});

/** Set once a private write has failed, so we know this store is public-only. */
let publicOnly = false;

async function write(state: HoldState): Promise<void> {
  if (!blobOn()) {
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, JSON.stringify(state, null, 2), "utf8");
    return;
  }
  const blob = await import("@vercel/blob");
  const json = JSON.stringify(state);
  let privateErr: unknown = null;
  if (!publicOnly) {
    try {
      await blob.put(PRIVATE_PATH, json, { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true });
      lastHoldError = null;
      return;
    } catch (e) {
      privateErr = e;
      publicOnly = true;
      console.warn("[on-hold] private write failed, trying public:", errMsg(e));
    }
  }
  try {
    await blob.put(PUBLIC_PATH, json, {
      access: "public",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60,
    });
    lastHoldError = null;
  } catch (e) {
    lastHoldError = `save: ${errMsg(e)}${privateErr ? ` (private: ${errMsg(privateErr)})` : ""}`;
    throw new Error(`Couldn't save the change — ${lastHoldError}`);
  }
}

function seed(listings: Array<{ id: number; name: string }>): HoldState {
  const byName = new Map<string, Array<{ id: number; name: string }>>();
  for (const l of listings) {
    const k = normName(l.name);
    byName.set(k, [...(byName.get(k) ?? []), l]);
  }
  const entries: HoldEntry[] = [];
  const unmatched: string[] = [];
  for (const n of SEED_NAMES) {
    const hits = byName.get(normName(n));
    if (!hits) unmatched.push(n);
    else for (const h of hits) if (!entries.some((e) => e.id === h.id)) entries.push({ id: h.id, name: h.name, since: today(), by: "Initial list" });
  }
  return { entries, unmatchedSeed: unmatched, updatedAt: new Date().toISOString() };
}

const EMPTY: HoldState = { entries: [], unmatchedSeed: [], updatedAt: "" };

/**
 * The current on-hold list. Pass the Hostaway listings so the first-ever load
 * can create the list from the starting names.
 */
export async function getHoldState(listings?: Array<{ id: number; name: string }>, fresh = false): Promise<HoldState> {
  if (!fresh && mem && Date.now() - mem.at < TTL_MS) return mem.state;
  const r = await read();
  if (r === "error") return mem?.state ?? EMPTY;
  if (r === null) {
    if (!listings || listings.length === 0) return mem?.state ?? EMPTY;
    const s = seed(listings);
    try {
      await write(s);
    } catch (e) {
      console.error("[on-hold] couldn't save the starting list:", e);
    }
    mem = { state: s, at: Date.now() };
    return s;
  }
  mem = { state: r, at: Date.now() };
  return r;
}

export async function heldIds(listings?: Array<{ id: number; name: string }>): Promise<Set<number>> {
  try {
    return new Set((await getHoldState(listings)).entries.map((e) => e.id));
  } catch {
    return new Set();
  }
}

/** Put a property on hold or back into the figures, or change its note. */
export async function updateHold(
  change:
    | { kind: "hold"; id: number; name: string; onHold: boolean; by?: string; note?: string }
    | { kind: "note"; id: number; note: string }
    | { kind: "dismissUnmatched" },
  listings: Array<{ id: number; name: string }>
): Promise<HoldState> {
  const cur = await read();
  if (cur === "error" && !mem) throw new Error(`Couldn't read the on-hold list${lastHoldError ? ` — ${lastHoldError}` : ""}. Try again in a moment.`);
  const s: HoldState = cur === "error" ? mem!.state : cur ?? seed(listings);
  let entries = [...s.entries];
  let unmatchedSeed = s.unmatchedSeed;

  if (change.kind === "hold") {
    entries = entries.filter((e) => e.id !== change.id);
    if (change.onHold) {
      entries.push({ id: change.id, name: change.name, since: today(), by: change.by, note: change.note?.trim() || undefined });
    }
  } else if (change.kind === "note") {
    entries = entries.map((e) => (e.id === change.id ? { ...e, note: change.note.trim().slice(0, 200) || undefined } : e));
  } else {
    unmatchedSeed = [];
  }

  const next: HoldState = { entries, unmatchedSeed, updatedAt: new Date().toISOString() };
  await write(next);
  mem = { state: next, at: Date.now() };
  return next;
}
