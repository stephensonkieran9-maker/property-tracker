import "server-only";
import { LOST_REASONS, NO_LOCATION, UNCLEAR, type LostArea, type LostRow } from "./lost";

// Turns whatever was typed as the requested location ("Hammersmith Rd", "as close to SW17 as possible",
// "M1 4BT", "Leeds city centre") into a town or city. Every London district counts as London.
//
// Place data: lib/geo/uk-places.json, built by scripts/build-uk-places.py from OS Open Names + ONSPD.
// Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail
// copyright and database right 2026. Source: Office for National Statistics licensed under the
// Open Government Licence v.3.0.

interface Places {
  townNames: string[];
  districts: Record<string, string>;
  towns: Record<string, [number, number]>; // place -> [town index, number of streets]
  streets: Record<string, number[]>; // street -> candidate town indexes, biggest first
}

let cache: { p: Places; towns: Map<string, { town: string; size: number }>; big: Array<[string, { town: string; size: number }]> } | null = null;
function data() {
  if (cache) return cache;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const p = require("../geo/uk-places.json") as Places;
  const towns = new Map<string, { town: string; size: number }>();
  const add = (k: string, town: string, size: number) => {
    const cur = towns.get(k);
    if (!cur || cur.size < size) towns.set(k, { town, size });
  };
  for (const [k, [i, n]] of Object.entries(p.towns)) {
    add(norm(k), p.townNames[i], n);
  }
  for (const k of LONDON_PLACES) add(norm(k), "London", 10_000);
  for (const [k, v] of Object.entries(ALIASES)) add(norm(k), v, 10_000);
  const big = [...towns].filter(([, v]) => v.size >= 100).sort((a, b) => b[1].size - a[1].size);
  cache = { p, towns, big };
  return cache;
}

// London areas, stations and landmarks people type that aren't separate places in the data.
const LONDON_PLACES = [
  "london", "central london", "angel", "canary wharf", "docklands", "soho", "mayfair", "marylebone", "shoreditch", "kings cross",
  "king's cross", "st pancras", "paddington", "westminster", "euston", "waterloo", "london bridge", "liverpool street", "old street",
  "oxford circus", "bank", "aldgate", "whitechapel", "stratford", "covent garden", "holborn", "farringdon", "clerkenwell", "bloomsbury",
  "fitzrovia", "belgravia", "knightsbridge", "chelsea", "kensington", "notting hill", "camden", "camden town", "islington", "hackney",
  "dalston", "bermondsey", "borough", "southwark", "vauxhall", "battersea", "nine elms", "white city", "shepherds bush",
  "shepherd's bush", "elephant and castle", "elephant & castle", "the city", "city of london", "excel", "royal docks", "isle of dogs",
  "heathrow", "london heathrow", "city airport", "london city airport", "o2", "the o2", "olympic park", "queen elizabeth olympic park",
];
const ALIASES: Record<string, string> = {
  mcr: "Manchester", brum: "Birmingham", ldn: "London", "newcastle": "Newcastle upon Tyne", "stoke": "Stoke-on-Trent",
  "gatwick": "Crawley", "gatwick airport": "Crawley", "manchester airport": "Manchester", "stansted": "Stansted", "luton airport": "Luton",
};

// Words that are never a place on their own, even where a tiny village shares the name.
const STOP = new Set(
  ("a an the of to in on at by for from near nr close closest as possible maximum minimum max min minute minutes min mins walk walking " +
    "drive driving distance mile miles km radius within around approx approximately area areas region city town centre center central " +
    "north south east west northern southern eastern western upper lower new old great little greater street road lane avenue way " +
    "station stations park green hill heath bridge cross bank church common end field fields gate grove house court place square " +
    "ideally preferably anywhere any or and please must need needs good nice location site office work works job project hospital " +
    "university uni airport port docks dock estate industrial business retail st rd ave ln").split(" "),
);
// Street endings: "Balmoral Road" is a road, not Balmoral.
const SUFFIX = /^(road|rd|street|st|lane|ln|avenue|ave|av|way|drive|dr|close|cl|crescent|cres|place|pl|grove|gardens|gdns|terrace|ter|court|ct|square|sq|hill|row|walk|parade|mews|rise|vale|view|park|green)$/;
const EXPAND: Record<string, string> = { rd: "road", st: "street", ln: "lane", ave: "avenue", av: "avenue", dr: "drive", cl: "close", cres: "crescent", pl: "place", gdns: "gardens", ter: "terrace", ct: "court", sq: "square" };

function norm(s: string): string {
  return s.toLowerCase().replace(/[’`]/g, "'").replace(/\./g, "").replace(/-/g, " ").replace(/\s+/g, " ").trim();
}
const words = (s: string) => norm(s).replace(/[^a-z0-9' ]+/g, " ").split(" ").filter(Boolean);

const FULL_PC = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*\d[A-Z]{2}\b/gi;
const OUT_PC = /\b([A-Z]{1,2}\d[A-Z\d]?)\b/gi;

function fromPostcode(text: string): string | null {
  const { p } = data();
  for (const m of text.matchAll(FULL_PC)) {
    const t = p.districts[m[1].toUpperCase()];
    if (t) return t;
  }
  for (const m of text.matchAll(OUT_PC)) {
    if (!/\d/.test(m[1])) continue;
    const t = p.districts[m[1].toUpperCase()];
    if (t) return t;
  }
  return null;
}

/** One letter added, dropped or changed ("Bridgewater" → Bridgwater). */
function nearMiss(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** A town named anywhere in the text: longest name first, ignoring street names and filler words. */
function fromTownName(text: string): string | null {
  const { towns, big } = data();
  const w = words(text);
  if (!w.length) return null;
  const whole = COUNTY_SET.has(w.join(" ")) && !CITY_NAMED_COUNTY.has(w.join(" ")) ? undefined : towns.get(w.join(" "));
  if (whole && !(w.length === 1 && STOP.has(w[0]))) return whole.town;
  const core = w.filter((x) => !STOP.has(x) && !/\d/.test(x)).join(" ");
  if (core.length >= 6) {
    // A slightly misspelt town on its own ("Bridgewater"), only for real towns.
    for (const [k, v] of big) if (nearMiss(core, k)) return v.town; // biggest town first
  }
  for (let n = Math.min(5, w.length); n >= 1; n--) {
    for (let i = 0; i + n <= w.length; i++) {
      const gram = w.slice(i, i + n);
      if (gram.every((x) => STOP.has(x))) continue;
      if (n === 1 && (STOP.has(gram[0]) || gram[0].length < 3)) continue;
      if (i + n < w.length && SUFFIX.test(w[i + n])) continue; // "Balmoral Road"
      const key = gram.join(" ");
      if (COUNTY_SET.has(key) && !CITY_NAMED_COUNTY.has(key)) continue; // "Kent" is a county, not a town
      const hit = towns.get(key);
      if (!hit) continue;
      if (hit.size >= (n === 1 ? 30 : 3)) return hit.town;
    }
  }
  return null;
}

/** Towns that have a street with this name, e.g. "Baker St" → [London, Birmingham, …]. */
function streetTowns(text: string): string[] {
  const { p } = data();
  const w = words(text).map((x) => EXPAND[x] ?? x);
  const whole = p.streets[w.join(" ")]; // a street typed on its own, e.g. "Cae Llwyndu"
  if (w.length >= 2 && whole?.length) return whole.map((k) => p.townNames[k]);
  for (let i = 0; i < w.length; i++) {
    if (!SUFFIX.test(w[i]) || i === 0) continue;
    for (let start = Math.max(0, i - 4); start < i; start++) {
      const hit = p.streets[w.slice(start, i + 1).join(" ")];
      if (hit?.length) return hit.map((k) => p.townNames[k]);
    }
  }
  return [];
}

// Counties and regions people type instead of a town. Used only when no town or postcode can be found.
const COUNTIES = [
  // England (ceremonial, metropolitan and common historic names)
  "bedfordshire", "berkshire", "bristol", "buckinghamshire", "cambridgeshire", "cheshire", "cornwall", "cumbria", "cumberland",
  "westmorland", "derbyshire", "devon", "dorset", "durham", "county durham", "east riding of yorkshire", "east yorkshire", "east sussex",
  "essex", "gloucestershire", "greater manchester", "hampshire", "herefordshire", "hertfordshire", "isle of wight", "kent", "lancashire",
  "leicestershire", "lincolnshire", "merseyside", "norfolk", "north yorkshire", "northamptonshire", "northumberland", "nottinghamshire",
  "oxfordshire", "rutland", "shropshire", "somerset", "south yorkshire", "staffordshire", "suffolk", "surrey", "tyne and wear",
  "warwickshire", "west midlands", "west sussex", "west yorkshire", "wiltshire", "worcestershire", "middlesex", "huntingdonshire",
  "teesside", "humberside", "the cotswolds", "cotswolds", "home counties",
  // Wales
  "anglesey", "isle of anglesey", "gwynedd", "conwy", "denbighshire", "flintshire", "powys", "ceredigion", "pembrokeshire",
  "carmarthenshire", "glamorgan", "vale of glamorgan", "monmouthshire", "gwent", "clwyd", "dyfed",
  // Scotland
  "aberdeenshire", "angus", "argyll", "argyll and bute", "ayrshire", "east ayrshire", "north ayrshire", "south ayrshire",
  "dumfries and galloway", "fife", "highland", "highlands", "lanarkshire", "north lanarkshire", "south lanarkshire", "lothian",
  "east lothian", "midlothian", "west lothian", "moray", "perthshire", "perth and kinross", "renfrewshire", "scottish borders",
  "stirlingshire", "orkney", "shetland", "western isles",
  // Northern Ireland
  "antrim", "county antrim", "armagh", "county armagh", "county down", "fermanagh", "county fermanagh", "londonderry",
  "county londonderry", "tyrone", "county tyrone",
];
const IRISH_COUNTIES = [
  "carlow", "cavan", "clare", "cork", "donegal", "dublin", "galway", "kerry", "kildare", "kilkenny", "laois", "leitrim", "limerick",
  "longford", "louth", "mayo", "meath", "monaghan", "offaly", "roscommon", "sligo", "tipperary", "waterford", "westmeath", "wexford", "wicklow",
];
const COUNTY_SET = new Set(COUNTIES);
// Counties that share their name with a city people mean: "Durham", "Bristol", "Antrim" stay as the town.
const CITY_NAMED_COUNTY = new Set(["bristol", "durham", "antrim", "armagh", "londonderry", "angus"]);
const title = (s: string) => s.replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(And|Of|The)\b/g, (w) => w.toLowerCase());

/** A county or region named in the text ("West Sussex", "A2 corridor in Kent"), or an Irish county / Eircode. */
function fromCounty(text: string): string | null {
  const t = ` ${words(text).join(" ")} `;
  const irish = IRISH_COUNTIES.find((c) => t.includes(` county ${c} `) || t.includes(` co ${c} `)) ??
    (/\bireland\b|\beire\b/.test(t) ? IRISH_COUNTIES.find((c) => t.includes(` ${c} `)) : undefined);
  if (irish) return `${title(irish)}, Ireland`;
  if (/\b[ACDEFHKNPRTVWXY]\d{2}\s?[0-9ACDEFHKNPRTVWXY]{4}\b/i.test(text) && !new RegExp(FULL_PC.source, "i").test(text)) return "Ireland";
  const hit = [...COUNTIES].sort((a, b) => b.length - a.length).find((c) => t.includes(` ${c} `));
  if (!hit) return null;
  if (hit === "bristol") return "Bristol";
  return `${title(hit.replace(/^the /, "").replace(/^county durham$/, "durham").replace(/^highlands$/, "highland"))} (county)`;
}

type Resolved = { area: string } | { candidates: string[] };

/** Where an offer was for: postcode first, then a named town, then the property's address, then a street name. */
const memo = new Map<string, Resolved>();
export function resolveArea(location: string | null | undefined, address?: string | null): Resolved {
  const key = `${location ?? ""}\u0000${address ?? ""}`;
  let hit = memo.get(key);
  if (!hit) {
    hit = resolveUncached(location, address);
    if (memo.size > 50_000) memo.clear();
    memo.set(key, hit);
  }
  return hit;
}

function resolveUncached(location: string | null | undefined, address?: string | null): Resolved {
  const loc = (location ?? "").trim();
  const addr = (address ?? "").trim();
  if (!loc && !addr) return { area: NO_LOCATION };
  const direct = (loc && (fromPostcode(loc) ?? fromTownName(loc))) || null;
  if (direct) return { area: direct };
  const street = loc ? streetTowns(loc) : [];
  if (street.length === 1) return { area: street[0] };
  const viaAddress = (addr && (fromPostcode(addr) ?? fromTownName(addr))) || null;
  if (viaAddress) return { area: viaAddress };
  const county = loc ? fromCounty(loc) : null;
  if (county) return { area: county };
  if (street.length) return { candidates: street };
  const addrStreet = addr ? streetTowns(addr) : [];
  if (addrStreet.length) return { candidates: addrStreet };
  return { area: loc ? UNCLEAR : NO_LOCATION };
}

/** Groups decided offers by area. Offers before `periodFrom` only count towards each area's monthly trend. */
export function aggregateLost(rows: LostRow[], months: string[], periodFrom: string): LostArea[] {
  // Street names that exist in several towns go to whichever of those towns this team deals with most.
  const resolved = rows.map((r) => resolveArea(r.location, r.address));
  const seen = new Map<string, number>();
  for (const x of resolved) if ("area" in x) seen.set(x.area, (seen.get(x.area) ?? 0) + 1);
  const areaFor = (x: Resolved) => ("area" in x ? x.area : [...x.candidates].sort((a, b) => (seen.get(b) ?? 0) - (seen.get(a) ?? 0))[0]);

  const ukMonth = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" }).slice(0, 7);
  const fromMs = Date.parse(periodFrom);
  const byArea = new Map<string, LostArea & { _variants: Map<string, number> }>();
  rows.forEach((r, n) => {
    const area = areaFor(resolved[n]);
    let a = byArea.get(area);
    if (!a) {
      a = {
        area, variants: [], lost: 0, won: 0, winRate: null, lostValue: 0, lostWorth: 0, lostWorthMissing: 0,
        managedLost: 0, arbitragedLost: 0, reasons: {}, trend: months.map(() => 0), trendWon: months.map(() => 0), _variants: new Map(),
      };
      byArea.set(area, a);
    }
    const mi = months.indexOf(ukMonth(r.outcome_at));
    if (mi >= 0) (r.outcome === "lost" ? a.trend : a.trendWon)[mi]++;
    if (Date.parse(r.outcome_at) < fromMs) return; // trend only

    const typed = (r.location ?? "").trim() || (r.address ? `(address) ${r.address.trim()}` : "");
    if (typed) a._variants.set(typed, (a._variants.get(typed) ?? 0) + 1);
    if (r.outcome === "won") {
      a.won++;
      return;
    }
    a.lost++;
    a.lostValue += Number(r.booking_value) || 0;
    if (r.worth_to_keapr === null || r.worth_to_keapr === undefined) a.lostWorthMissing++;
    else a.lostWorth += Number(r.worth_to_keapr) || 0;
    if (r.model === "managed") a.managedLost++;
    else a.arbitragedLost++;
    const why = r.lost_reason && LOST_REASONS.some(([k]) => k === r.lost_reason) ? r.lost_reason : "none";
    a.reasons[why] = (a.reasons[why] ?? 0) + 1;
  });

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
