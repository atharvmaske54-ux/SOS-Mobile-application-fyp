"""
GuardianX - Step 2: build the list of risk zones (police-station areas + railway stations).

Run from this folder:   python build_zones.py
Needs:                  pip install pymupdf   and the files saved by ../osm/fetch_osm.py

Sources (all free):
  - Region and police-station list: Praja report, Annexure 3 "Region wise area" (printed page 39).
    It names all 91 Mumbai police stations and their region (South, Central, East, West, North),
    which matches Table 3 (16 + 20 + 18 + 21 + 16 stations). So no region is guessed.
  - Coordinates: OpenStreetMap (Overpass downloads in ../osm/raw/).
    Where OSM has no point for a station, we ask Nominatim (OpenStreetMap's free search) once,
    cache the answer in ../osm/raw/nominatim_cache.json, and mark the location as approximate.

Outputs:
  mumbai_zones.csv            one row per zone
  dropped_osm_police.csv      OSM police points we did not use, and why
"""
import csv
import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request

import pymupdf

HERE = os.path.dirname(os.path.abspath(__file__))
OSM_RAW = os.path.join(HERE, "..", "osm", "raw")
PRAJA = os.path.join(HERE, "sources", "praja_mumbai_policing_report.pdf")

POLICE_RADIUS_M = 1500
RAILWAY_RADIUS_M = 500

# ---------------------------------------------------------------------------------------
# Which OSM item is each official police station?  Matched by name; checked by hand.
# Format: official name -> (OSM item, how it is mapped in OSM)
#   "exact"   = OSM point tagged amenity=police with this station's name
#   "approx"  = OSM item named after the station but not the station itself
#               (a bus stop outside it, or a police-quarters building) - usually within ~100 m
# ---------------------------------------------------------------------------------------
OSM_MATCH = {
    # South region
    "Colaba": ("w207417322", "exact"),
    "Cuffe Parade": ("w353758584", "exact"),
    "Azad Maidan": ("w207376649", "exact"),
    "M.R.A. Marg": ("n13514237453", "exact"),        # OSM: "Mata Ramabai Ambedkar Marg Police Thaane"
    "Dongri": ("n860348747", "exact"),
    "Sir J.J. Marg": ("n861239805", "exact"),
    "Marine Drive": ("n1332582403", "exact"),
    "Pydhonie": ("w207538317", "exact"),
    "L.T.Marg": ("n605221901", "exact"),             # OSM: "Lokmanya Tilak Road Police Station"
    "Dr.D.B.Marg": ("n2449734722", "exact"),         # OSM spelling: "Badhamkar Mark" (= Dr. Dadasaheb Bhadkamkar Marg)
    "Gamdevi": ("w39834520", "exact"),
    # Central region
    "Tardeo": ("w48754898", "exact"),
    "Nagpada": ("w1442619090", "exact"),
    "Byculla": ("w829610657", "exact"),
    "Worli": ("w353810415", "exact"),
    "N.M.Joshi Marg": ("n5668284373", "exact"),
    "Matunga": ("n5057817507", "exact"),
    "Sion": ("n4848773734", "exact"),                # OSM: "Sion (E) Police Station" - see note in report
    "Dadar": ("w354066127", "exact"),
    "Shivaji park": ("w135732933", "exact"),
    "Vinoba Bhave Nagar": ("n2933183452", "exact"),  # OSM: "VB Nagar Police Station"
    "Dharavi": ("w308016832", "exact"),
    # East region
    "Chembur": ("n3205956099", "exact"),
    "Nehru Nagar": ("w627802514", "exact"),          # OSM: "Nehru Nagar Kurla Police Station"
    "Trombay": ("w816431603", "exact"),
    "Shivaji nagar": ("w1457969605", "exact"),       # OSM: "Shivajinagar Police Station" (Govandi)
    "Tilak Nagar": ("n2930732807", "exact"),
    "Govandi": ("w179915833", "exact"),              # beside "Govandi Police Station Lane"
    "Vikhroli": ("n3602876220", "exact"),
    "Kanjurmarg": ("n8730298196", "exact"),          # named point without amenity tag
    "Bhandup": ("n4644026854", "approx"),            # bus stop "Bhandup Police Station"
    "Mulund": ("w317222141", "exact"),
    # West region
    "Vakola": ("n9741160315", "approx"),             # bus stop "Vakola Police Station"
    "Kherwadi": ("w1149824750", "exact"),
    "B.K.C.": ("n5506320530", "exact"),
    "Bandra": ("w1334676842", "exact"),
    "Khar": ("n9730701801", "exact"),
    "Santacruz": ("w196092411", "exact"),
    "Juhu": ("n10296626442", "exact"),
    "D.N. Nagar": ("n1697431324", "exact"),
    "Versova": ("n5614984680", "exact"),
    "Oshiwara": ("w417320262", "exact"),             # on "Oshiwara Police Station Road"
    "Sakinaka": ("w353149771", "approx"),            # building "Saki Naka Police Station"
    "Powai": ("w353190678", "approx"),               # building "Powai Police Station"
    "Andheri": ("w353376339", "approx"),             # building "Andheri East Police Station / Police Quarters"
    "Jogeshwari": ("n14213578569", "approx"),        # bus stop "Jogeshwari Police Station"
    # North region
    "Bangur Nagar": ("w1523903435", "exact"),        # OSM: "Bangur Nagar Link Road Police Station"
    "Goregaon": ("w621696888", "exact"),
    "Malad": ("n8170852418", "exact"),
    "Borivali": ("w312763210", "exact"),
    "Kandivali": ("n5116459526", "exact"),
    "Dindoshi": ("n2308138695", "exact"),
    "Samta Nagar": ("n5667043327", "exact"),         # OSM: "Samatanagar Police Station"
    "Aarey": ("n985121037", "exact"),
}

# Stations with no OSM point: Nominatim search text (station first, then its area).
NOMINATIM_QUERIES = {
    "V.P.Road": ["V P Road Police Station", "Girgaon"],
    "Malabar Hill": ["Malabar Hill Police Station", "Malabar Hill"],
    "Yellow Gate": ["Yellow Gate Police Station", "Ballard Estate"],
    "Wadala": ["Wadala Police Station", "Wadala"],
    "Sewree": ["Sewri Police Station", "Sewri"],
    "Agripada": ["Agripada Police Station", "Agripada"],
    "Bhoiwada": ["Bhoiwada Police Station", "Bhoiwada"],
    "Kalachowki": ["Kalachowki Police Station", "Kalachowki"],
    "R.A.K. Marg": ["RAK Marg Police Station", "Rafi Ahmed Kidwai Marg"],
    "Antop Hill": ["Antop Hill Police Station", "Antop Hill"],
    "Wadala Truck Terminal": ["Wadala Truck Terminal Police Station", "Wadala Truck Terminal"],
    "Mahim": ["Mahim Police Station", "Mahim"],
    "Shahu Nagar": ["Shahu Nagar Police Station", "Shahu Nagar"],
    "Kurla": ["Kurla Police Station", "Kurla West"],
    "R.C.F.": ["RCF Police Station", "RCF Colony"],
    "Deonar": ["Deonar Police Station", "Deonar"],
    "Chunabhatti": ["Chunabhatti Police Station", "Chunabhatti"],
    "Mankhurd": ["Mankhurd Police Station", "Mankhurd"],
    "Ghatkopar": ["Ghatkopar Police Station", "Ghatkopar West"],
    "Pant Nagar": ["Pant Nagar Police Station", "Pant Nagar"],
    "Navghar": ["Navghar Police Station", "Navghar Mulund"],
    "Parksite": ["Parksite Police Station", "Parksite"],
    "Vile Parle": ["Vile Parle Police Station", "Vile Parle"],
    "Nirmal Nagar": ["Nirmal Nagar Police Station", "Nirmal Nagar Bandra", "Nirmal Nagar Khar East", "Khar East"],
    "Sahar": ["Sahar Police Station", "Sahar Village"],
    "Airport": ["Airport Police Station", "Chhatrapati Shivaji Maharaj International Airport"],
    "Amboli": ["Amboli Police Station", "Amboli"],
    "Meghwadi": ["Meghwadi Police Station", "Meghwadi Jogeshwari East", "Jogeshwari East"],  # plain "Meghwadi" matched a place in Lower Parel
    "M.I.D.C.": ["MIDC Police Station Andheri", "MIDC Andheri East"],
    "Malvani": ["Malvani Police Station", "Malvani"],
    "Charkop": ["Charkop Police Station", "Charkop"],
    "M.H.B. Colony": ["MHB Colony Police Station", "MHB Colony Borivali", "Borivali West"],  # plain "MHB Colony" matched one in Wadala
    "Gorai": ["Gorai Police Station", "Gorai"],
    "Vanrai": ["Vanrai Police Station", "Vanrai"],
    "Kurar": ["Kurar Police Station", "Kurar Village", "Kurar Village Malad East", "Malad East"],
    "Kasturba Marg": ["Kasturba Marg Police Station", "Kasturba Road Borivali"],
    "Dahisar": ["Dahisar Police Station", "Dahisar"],
}

# Railway stations in Praja Table 42 -> OSM station (Mumbai suburban / Indian Railways, not metro)
RAILWAY_MATCH = {
    "CST": "n12176277888",         # "Mumbai CSMT" (old name Victoria Terminus)
    "Dadar": "n2630075004",        # Dadar, Mumbai Suburban Railway
    "Kurla": "n2663447640",
    "Churchgate": "n4260136290",
    "MCT": "n2630075008",          # Mumbai Central
    "Bandra": "n2630075000",
    "Andheri": "n5696928866",
    "Borivali": "n3347009325",
}
RAILWAY_NOMINATIM = {"Wadala": ["Wadala Road railway station", "Wadala Road station", "Wadala Road"]}

# Typing mistakes in the Praja annexure, corrected here so they are visible.
SPELLING_FIXES = {"M.R.A. Mrag": "M.R.A. Marg"}

# OSM police points we know are not Mumbai Police local stations (checked by name / operator).
THANE = {"Kopri", "Naupada", "Vartak Nagar", "WAGLE", "Rabodi", "Chitalsar", "Kasarvadavali"}


def load_osm(name):
    with open(os.path.join(OSM_RAW, f"{name}.json"), encoding="utf-8") as f:
        data = json.load(f)
    items = {}
    for e in data["elements"]:
        c = e.get("center", e)
        items[f"{e['type'][0]}{e['id']}"] = dict(lat=c["lat"], lng=c["lon"], tags=e.get("tags", {}))
    return items


def nominatim(query, cache):
    """Ask Nominatim once per query (max 1 request per second, as its usage policy asks)."""
    if query in cache:
        return cache[query]
    params = urllib.parse.urlencode({
        "q": f"{query}, Mumbai", "format": "jsonv2", "limit": 1, "countrycodes": "in",
        "viewbox": "72.77,19.27,72.99,18.89", "bounded": 1,
    })
    req = urllib.request.Request(f"https://nominatim.openstreetmap.org/search?{params}",
                                 headers={"User-Agent": "GuardianX-student-project/1.0"})
    for attempt in range(4):  # the free server is sometimes busy: wait and retry
        time.sleep(1.1 if attempt == 0 else 10)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                result = json.loads(resp.read().decode("utf-8"))
            break
        except Exception as err:
            print(f"  Nominatim busy ({err}), retrying ...", flush=True)
    else:
        sys.exit("Nominatim did not answer - run again later (answers so far are cached).")
    cache[query] = result[0] if result else None
    with open(os.path.join(OSM_RAW, "nominatim_cache.json"), "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False, indent=1)  # save after every answer
    return cache[query]


def praja_station_list():
    """[(region, zone, station)] from Annexure 3, checked against Table 3 counts."""
    doc = pymupdf.open(PRAJA)
    rows = doc[39].find_tables().tables[0].extract()
    out, region, zone, text = [], None, None, ""

    def flush():
        if zone and text:
            for name in text.split(","):
                if name.strip():
                    clean_name = " ".join(name.split())
                    out.append((region, zone, SPELLING_FIXES.get(clean_name, clean_name)))

    for r in rows[1:]:
        cells = [" ".join((c or "").split()) for c in r]
        reg = next((c for c in cells if c.endswith("Region")), None)
        zon = next((c for c in cells if re.match(r"^(Zone|Port)", c)), None)
        area = next((c for c in reversed(cells) if c and c != reg and c != zon), "")
        if reg or zon:
            flush()
            text = ""
            region = reg.replace(" Region", "") if reg else region
            zone = zon or zone
        text = (text + " " + area).strip() if area else text
    flush()
    counts = {}
    for reg, _, _ in out:
        counts[reg] = counts.get(reg, 0) + 1
    expected = {"South": 16, "Central": 20, "East": 18, "West": 21, "North": 16}  # Praja Table 3
    if counts != expected:
        sys.exit(f"Annexure 3 station counts {counts} do not match Table 3 {expected} - stopping.")
    return out


def km(a, b):
    dlat = math.radians(b[0] - a[0])
    dlng = math.radians(b[1] - a[1])
    h = math.sin(dlat / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dlng / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def main():
    police = load_osm("police_stations")
    police.update(load_osm("police_named_other"))
    rail = load_osm("railway_stations")
    cache_path = os.path.join(OSM_RAW, "nominatim_cache.json")
    cache = json.load(open(cache_path, encoding="utf-8")) if os.path.exists(cache_path) else {}

    zones, used = [], set()
    stations = praja_station_list()
    names = {s for _, _, s in stations}
    unknown = (set(OSM_MATCH) | set(NOMINATIM_QUERIES)) - names
    missing = names - set(OSM_MATCH) - set(NOMINATIM_QUERIES)
    if unknown or missing:
        sys.exit(f"Name tables out of step with Annexure 3. Unknown: {unknown}  Missing: {missing}")

    for i, (region, zone, name) in enumerate(stations, 1):
        if name in OSM_MATCH:
            ref, kind = OSM_MATCH[name]
            p = police[ref]
            used.add(ref)
            lat, lng = p["lat"], p["lng"]
            source = f"OSM {ref} '{p['tags'].get('name') or p['tags'].get('name:en')}'"
            location = "exact (OSM police station)" if kind == "exact" else "approx (OSM item named after station)"
        else:
            hit, used_query = None, None
            for q in NOMINATIM_QUERIES[name]:
                hit = nominatim(q, cache)
                if hit:
                    used_query = q
                    break
            if not hit:
                print(f"  NOT FOUND: {name} police station")
                continue
            lat, lng = float(hit["lat"]), float(hit["lon"])
            is_station = hit.get("type") == "police" or "police" in hit.get("display_name", "").lower()
            source = f"Nominatim '{used_query}' -> {hit.get('osm_type', '')[:1]}{hit.get('osm_id', '')} ({hit.get('category')}/{hit.get('type')})"
            location = "exact (Nominatim police station)" if is_station else "approx (area centre, Nominatim)"
        zones.append(dict(zone_id=f"PS-{i:03d}", name=f"{name} Police Station", type="police_station",
                          region=region, police_zone=zone, lat=round(lat, 6), lng=round(lng, 6),
                          radius_m=POLICE_RADIUS_M, region_source="Praja Annexure 3 (printed p.39)",
                          location_source=location, osm_ref=source))

    # Railway stations (Praja Table 42). Their region is the region of the nearest police-station zone,
    # marked "nearest" because Praja does not give a region for railway stations.
    ps = [z for z in zones if z["type"] == "police_station"]
    for j, name in enumerate(["CST", "Dadar", "Kurla", "Wadala", "Churchgate", "MCT", "Bandra", "Andheri", "Borivali"], 1):
        if name in RAILWAY_MATCH:
            ref = RAILWAY_MATCH[name]
            p = rail[ref]
            lat, lng, source, location = p["lat"], p["lng"], f"OSM {ref} '{p['tags'].get('name')}'", "exact (OSM railway station)"
        else:
            hit, used_query = None, None
            for q in RAILWAY_NOMINATIM[name]:
                hit = nominatim(q, cache)
                if hit:
                    used_query = q
                    break
            if not hit:
                print(f"  NOT FOUND: {name} railway station")
                continue
            lat, lng = float(hit["lat"]), float(hit["lon"])
            source = f"Nominatim '{used_query}' -> {hit.get('osm_type', '')[:1]}{hit.get('osm_id', '')} ({hit.get('category')}/{hit.get('type')})"
            location = "exact (Nominatim railway station)" if hit.get("category") == "railway" else "approx (Nominatim)"
        nearest = min(ps, key=lambda z: km((lat, lng), (z["lat"], z["lng"])))
        zones.append(dict(zone_id=f"RS-{j:02d}", name=f"{name} railway station", type="railway_station",
                          region=nearest["region"], police_zone="", lat=round(lat, 6), lng=round(lng, 6),
                          radius_m=RAILWAY_RADIUS_M, region_source=f"nearest ({nearest['name']})",
                          location_source=location, osm_ref=source))

    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False, indent=1)

    # Everything from the OSM police download we did not use, with the reason.
    dropped = []
    raw_police = load_osm("police_stations")
    for ref, p in raw_police.items():
        if ref in used:
            continue
        t = p["tags"]
        name = t.get("name") or t.get("name:en") or ""
        low = name.lower()
        if any(th.lower() in low for th in THANE) or "thane" in low:
            why = "Thane police (not Mumbai Police)"
        elif "traffic" in low:
            why = "traffic police post"
        elif "chowk" in low or "beat" in low or "chouki" in low:
            why = "police chowki / beat post"
        elif not name or name.lower() in ("police station", "police chowk"):
            why = "no station name in OSM"
        elif t.get("police") in ("barracks", "academy", "checkpoint") or any(w in low for w in ("headquarters", "commis", "office", "training", "camp", "bureau", "reserve", "railway")):
            why = "office / barracks / railway police (not a local station)"
        else:
            base = re.sub(r"[^a-z]", "", re.split(r"police", low)[0])  # "Versova Police station (x)" -> "versova"
            same = [z for z in ps if re.sub(r"[^a-z]", "", z["name"].split(" Police")[0].lower()) == base]
            close = [z["name"] for z in ps if km((p["lat"], p["lng"]), (z["lat"], z["lng"])) < 0.6]
            if same:
                why = f"second OSM point for {same[0]['name']} (we used {same[0]['osm_ref'].split()[1]})"
            elif close:
                why = f"name not in the official 91-station list (lies within 600 m of {close[0]})"
            else:
                why = "name not in the official 91-station list"
        dropped.append(dict(osm_ref=ref, osm_name=name, lat=round(p["lat"], 5), lng=round(p["lng"], 5), reason=why))

    for fname, rows in (("mumbai_zones.csv", zones), ("dropped_osm_police.csv", dropped)):
        with open(os.path.join(HERE, fname), "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
        print(f"{fname}: {len(rows)} rows")


if __name__ == "__main__":
    main()
