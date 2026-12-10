"""Builds lib/geo/uk-places.json from the OS Open Names + ONSPD bundle in the
uk-address-lookup npm package (data/uk-address.json.gz, OGL v3.0).

  npm pack uk-address-lookup && tar xzf uk-address-lookup-*.tgz
  python3 scripts/build-uk-places.py package/data/uk-address.json.gz lib/geo/uk-places.json

Output (all names lower-case keys):
  districts: postcode district -> town ("SW17" -> "London", "CO15" -> "Clacton-on-Sea")
  towns:     place name -> town (every London place -> "London"), with street count for clashes
  streets:   street name -> candidate towns (indexes into townNames), capped
"""
import collections, gzip, json, re, sys

src, out = sys.argv[1], sys.argv[2]
d = json.load(gzip.open(src))
T, D, R, S = d["towns"], d["districts"], d["regions"], d["streets"]
LON = R.index("London")

WELSH = {"Caerdydd": "Cardiff", "Casnewydd": "Newport", "Abertawe": "Swansea", "Barri": "Barry", "Pen-y-bont ar Ogwr": "Bridgend",
         "Caerffili": "Caerphilly", "Wrecsam": "Wrexham", "Abertyleri": "Abertillery", "Merthyr Tudful": "Merthyr Tydfil"}
PLAIN = set(T)

def clean(t):
    t = t.split(" / ")[0].strip()  # "Cardiff / Caerdydd" -> "Cardiff"
    t = WELSH.get(t, t)
    if t.endswith(" City") and t[:-5] in PLAIN:  # "Glasgow City" -> "Glasgow"
        t = t[:-5]
    if t.startswith("City of ") and t[8:] in PLAIN:  # "City of Edinburgh" -> "Edinburgh"
        t = t[8:]
    return t

town_region = collections.defaultdict(collections.Counter)
town_count = collections.Counter()
dist_town = collections.defaultdict(collections.Counter)
dist_region = collections.defaultdict(collections.Counter)
for s in S:
    t, di, r = s[1], s[2], s[3]
    town_region[t][r] += 1
    town_count[t] += 1
    dist_town[di][t] += 1
    dist_region[di][r] += 1

def canon(t):
    return "London" if town_region[t].most_common(1)[0][0] == LON else clean(T[t])

districts = {}
for di, name in enumerate(D):
    if not dist_town[di]:
        continue
    if dist_region[di].most_common(1)[0][0] == LON:
        districts[name] = "London"
    else:
        districts[name] = canon(dist_town[di].most_common(1)[0][0])

names = sorted({canon(t) for t in town_count} | set(districts.values()))
idx = {n: i for i, n in enumerate(names)}

# Place name -> [town index, streets]. Where names clash, keep the bigger place.
towns = {}
for t, n in town_count.items():
    for key in {T[t].lower(), clean(T[t]).lower()}:
        c = idx[canon(t)]
        if key not in towns or towns[key][1] < n:
            towns[key] = [c, n]

# Street name -> up to 12 candidate towns (biggest towns first). Skips road numbers (A12, M25).
street = collections.defaultdict(collections.Counter)
for s in S:
    if re.match(r"^[A-Z]{1,2}\d", s[0]):
        continue
    street[s[0].lower()][idx[canon(s[1])]] += 1
size = collections.Counter()
for t, n in town_count.items():
    size[idx[canon(t)]] += n
streets = {k: sorted(v, key=lambda i: -size[i])[:12] for k, v in street.items()}

json.dump(
    {
        "attribution": "Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.",
        "townNames": names,
        "districts": districts,
        "towns": towns,
        "streets": streets,
    },
    open(out, "w"),
    separators=(",", ":"),
    ensure_ascii=False,
)
print(len(districts), "districts,", len(towns), "places,", len(streets), "streets")
