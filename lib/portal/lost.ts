// Client-safe: why offers are lost, and how a typed "requested location" becomes one area.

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

export const NOT_GIVEN = "Not given";

// UK postcode areas → the main town, used only when the location is just a postcode.
const LONDON = ["E", "EC", "N", "NW", "SE", "SW", "W", "WC"];
const POSTCODE_AREAS: Record<string, string> = {
  AB: "Aberdeen", AL: "St Albans", B: "Birmingham", BA: "Bath", BB: "Blackburn", BD: "Bradford", BH: "Bournemouth", BL: "Bolton",
  BN: "Brighton", BR: "Bromley", BS: "Bristol", BT: "Belfast", CA: "Carlisle", CB: "Cambridge", CF: "Cardiff", CH: "Chester",
  CM: "Chelmsford", CO: "Colchester", CR: "Croydon", CT: "Canterbury", CV: "Coventry", CW: "Crewe", DA: "Dartford", DD: "Dundee",
  DE: "Derby", DG: "Dumfries", DH: "Durham", DL: "Darlington", DN: "Doncaster", DT: "Dorchester", DY: "Dudley", EH: "Edinburgh",
  EN: "Enfield", EX: "Exeter", FK: "Falkirk", FY: "Blackpool", G: "Glasgow", GL: "Gloucester", GU: "Guildford", HA: "Harrow",
  HD: "Huddersfield", HG: "Harrogate", HP: "Hemel Hempstead", HR: "Hereford", HS: "Outer Hebrides", HU: "Hull", HX: "Halifax",
  IG: "Ilford", IP: "Ipswich", IV: "Inverness", KA: "Kilmarnock", KT: "Kingston upon Thames", KW: "Kirkwall", KY: "Kirkcaldy",
  L: "Liverpool", LA: "Lancaster", LD: "Llandrindod Wells", LE: "Leicester", LL: "Llandudno", LN: "Lincoln", LS: "Leeds", LU: "Luton",
  M: "Manchester", ME: "Rochester", MK: "Milton Keynes", ML: "Motherwell", NE: "Newcastle", NG: "Nottingham", NN: "Northampton",
  NP: "Newport", NR: "Norwich", OL: "Oldham", OX: "Oxford", PA: "Paisley", PE: "Peterborough", PH: "Perth", PL: "Plymouth",
  PO: "Portsmouth", PR: "Preston", RG: "Reading", RH: "Redhill", RM: "Romford", S: "Sheffield", SA: "Swansea", SG: "Stevenage",
  SK: "Stockport", SL: "Slough", SM: "Sutton", SN: "Swindon", SO: "Southampton", SP: "Salisbury", SR: "Sunderland",
  SS: "Southend-on-Sea", ST: "Stoke-on-Trent", SY: "Shrewsbury", TA: "Taunton", TD: "Galashiels", TF: "Telford", TN: "Tonbridge",
  TQ: "Torquay", TR: "Truro", TS: "Middlesbrough", TW: "Twickenham", UB: "Southall", WA: "Warrington", WD: "Watford",
  WF: "Wakefield", WN: "Wigan", WR: "Worcester", WS: "Walsall", WV: "Wolverhampton", YO: "York", ZE: "Shetland",
};
for (const a of LONDON) POSTCODE_AREAS[a] = "London";

// Different spellings of the same place.
const ALIASES: Record<string, string> = {
  "newcastle upon tyne": "Newcastle",
  "newcastle-upon-tyne": "Newcastle",
  "kingston upon hull": "Hull",
  "st. albans": "St Albans",
  "saint albans": "St Albans",
  "stoke on trent": "Stoke-on-Trent",
  "stoke": "Stoke-on-Trent",
  "southend on sea": "Southend-on-Sea",
  "southend": "Southend-on-Sea",
  "mcr": "Manchester",
  "brum": "Birmingham",
  "ldn": "London",
};

const FULL_POSTCODE = /\b([A-Z]{1,2})\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
const OUTWARD = /^([A-Z]{1,2})\d[A-Z\d]?$/i;
// Words that describe an area rather than name it ("Leeds city centre", "near Bristol", "within 5 miles of York").
const FILLER =
  /\b(city cent(?:re|er)|town cent(?:re|er)|cent(?:re|er)|central|greater|area|areas|region|near|nr|around|close to|within|approx|approximately|miles?|mi|km|radius|uk|england|scotland|wales|surrounding|outskirts|anywhere|preferably|ideally)\b/gi;

const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_m, p: string, c: string) => p + c.toUpperCase()).replace(/(?<=.)\b(Upon|Of|The|On|Under|Super|In)\b/g, (w) => w.toLowerCase());

/** Turns a typed requested location into one area name, e.g. "manchester city centre, M1" → "Manchester". */
export function areaOf(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) return NOT_GIVEN;

  // Just a postcode (full or the first half): use the postcode area's main town.
  const compact = s.replace(/\s+/g, "");
  const full = compact.match(/^([A-Z]{1,2})\d[A-Z\d]?\d[A-Z]{2}$/i);
  const out = compact.match(OUTWARD);
  const code = (full ?? out)?.[1]?.toUpperCase();
  if (code && POSTCODE_AREAS[code]) return POSTCODE_AREAS[code];

  // Otherwise the first named place: before a comma, slash, bracket, dash with spaces, or "or"/"and".
  let first = s.replace(FULL_POSTCODE, " ").split(/[,/()|;]| - | – | or | and | & /i)[0] ?? "";
  first = first.replace(/\b[A-Z]{1,2}\d[A-Z\d]?\b/gi, (m) => (OUTWARD.test(m) && /\d/.test(m) ? " " : m)); // stray outward codes
  first = first.replace(/^.*\b(?:miles?|mi|km|mins?|minutes?)\s+(?:of|from|to)\s+/i, "").replace(/^\s*(?:(?:in|the|near|around)\s+)+/i, "");
  first = first.replace(/[0-9]+/g, " ").replace(FILLER, " ").replace(/[.]+$/, "").replace(/\s+/g, " ").trim();
  if (!first) {
    // Only filler and a postcode, e.g. "near M1": fall back to the postcode inside it.
    const m = s.match(FULL_POSTCODE) ?? s.match(/\b([A-Z]{1,2})\d[A-Z\d]?\b/i);
    const c = m?.[1]?.toUpperCase();
    return c && POSTCODE_AREAS[c] ? POSTCODE_AREAS[c] : NOT_GIVEN;
  }
  const key = first.toLowerCase();
  return ALIASES[key] ?? titleCase(key);
}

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
  outcome: "won" | "lost";
  outcome_at: string;
  model: "managed" | "arbitraged";
  booking_value: number | string;
  worth_to_keapr: number | string | null;
  lost_reason?: string | null;
}

/** Groups decided offers by area. Offers before `periodFrom` only count towards each area's monthly trend. */
export function aggregateLost(rows: LostRow[], months: string[], periodFrom: string): LostArea[] {
  const ukMonth = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" }).slice(0, 7);
  const fromMs = Date.parse(periodFrom);
  const byArea = new Map<string, LostArea & { _variants: Map<string, number> }>();
  for (const r of rows) {
    const area = areaOf(r.location);
    let a = byArea.get(area);
    if (!a) {
      a = {
        area, variants: [], lost: 0, won: 0, winRate: null, lostValue: 0, lostWorth: 0, lostWorthMissing: 0,
        managedLost: 0, arbitragedLost: 0, reasons: {}, trend: months.map(() => 0), trendWon: months.map(() => 0), _variants: new Map(),
      };
      byArea.set(area, a);
    }
    const m = ukMonth(r.outcome_at);
    const mi = months.indexOf(m);
    if (mi >= 0) (r.outcome === "lost" ? a.trend : a.trendWon)[mi]++;
    if (Date.parse(r.outcome_at) < fromMs) continue; // trend only

    const typed = (r.location ?? "").trim();
    if (typed) a._variants.set(typed, (a._variants.get(typed) ?? 0) + 1);
    if (r.outcome === "won") {
      a.won++;
      continue;
    }
    a.lost++;
    a.lostValue += Number(r.booking_value) || 0;
    if (r.worth_to_keapr === null || r.worth_to_keapr === undefined) a.lostWorthMissing++;
    else a.lostWorth += Number(r.worth_to_keapr) || 0;
    if (r.model === "managed") a.managedLost++;
    else a.arbitragedLost++;
    const why = r.lost_reason && LOST_REASONS.some(([k]) => k === r.lost_reason) ? r.lost_reason : "none";
    a.reasons[why] = (a.reasons[why] ?? 0) + 1;
  }

  const areas: LostArea[] = [...byArea.values()].map(({ _variants, ...a }) => ({
    ...a,
    lostValue: Math.round(a.lostValue * 100) / 100,
    lostWorth: Math.round(a.lostWorth * 100) / 100,
    winRate: a.won + a.lost > 0 ? a.won / (a.won + a.lost) : null,
    variants: [..._variants.entries()].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([text, count]) => ({ text, count })),
  }));
  areas.sort((x, y) => y.lost - x.lost || y.lostValue - x.lostValue || x.area.localeCompare(y.area));

  return areas;
}
