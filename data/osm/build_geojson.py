"""
GuardianX - Step 3: turn the saved Overpass downloads (raw/*.json) into GeoJSON files.

Run from this folder:   python build_geojson.py
(First run fetch_osm.py for: police_stations railway_stations roads hospitals
 industrial_areas opening_hours_places bus_stops)

Outputs (all OpenStreetMap data, (c) OpenStreetMap contributors, ODbL licence):
  police_stations.geojson    every amenity=police point, with a simple category
  hospitals.geojson          amenity=hospital
  lit_roads.geojson          all roads, with lit = "yes" / "no" / "unknown" (no tag)
  main_roads.geojson         motorway, trunk, primary, secondary (and their slip roads)
  industrial_areas.geojson   landuse=industrial polygons
  late_open_places.geojson   shops/amenities open 24/7 or closing at/after 22:00
  railway_stations.geojson   railway=station (suburban, long-distance, metro, monorail)
  bus_stops.geojson          highway=bus_stop
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "raw")

MAIN_ROADS = {"motorway", "trunk", "primary", "secondary",
              "motorway_link", "trunk_link", "primary_link", "secondary_link"}


def load(name):
    with open(os.path.join(RAW, f"{name}.json"), encoding="utf-8") as f:
        data = json.load(f)
    stamp = data.get("osm3s", {}).get("timestamp_osm_base", "unknown")
    return data["elements"], stamp


def point(e, props):
    c = e.get("center", e)
    if "lon" not in c:  # an area saved without a centre point: cannot place it
        return None
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(c["lon"], 6), round(c["lat"], 6)]},
            "properties": {"osm_id": f"{e['type'][0]}{e['id']}", **props}}


def line_coords(geom):
    return [[round(p["lon"], 6), round(p["lat"], 6)] for p in geom]


def save(name, features, stamp, note=""):
    fc = {"type": "FeatureCollection",
          "metadata": {"source": "OpenStreetMap via Overpass API", "licence": "ODbL, (c) OpenStreetMap contributors",
                       "osm_data_as_of": stamp, "note": note},
          "features": features}
    path = os.path.join(HERE, f"{name}.geojson")
    features = [f for f in features if f]  # drop items point() could not place
    fc["features"] = features
    with open(path, "w", encoding="utf-8") as f:
        json.dump(fc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{name}.geojson: {len(features)} features ({os.path.getsize(path) // 1024} KB)")


def police_category(name):
    low = name.lower()
    if not name:
        return "unnamed"
    if any(w in low for w in ("kopri", "naupada", "vartak", "wagle", "rabodi", "chitalsar", "kasarvadavali", "thane")):
        return "thane_police"
    if "traffic" in low:
        return "traffic"
    if any(w in low for w in ("chowk", "chouki", "beat")):
        return "chowki"
    if any(w in low for w in ("headquarters", "commis", "office", "training", "camp", "bureau", "reserve", "railway")):
        return "office_or_railway"
    return "station"


# --- late-open test -------------------------------------------------------------------
# opening_hours examples: "24/7", "Mo-Sa 09:00-23:00", "10:00-01:00", "Mo-Fr 08:00-20:00; Sa off"
TIME_RANGE = re.compile(r"(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})")


def late_open_reason(hours):
    """Return why a place counts as 'late open', or None. Simple rule, easy to explain:
    open 24/7, or any time range that closes at/after 22:00 or runs past midnight."""
    h = hours.strip().lower()
    if "24/7" in h:
        return "24/7"
    for oh, om, ch, cm in TIME_RANGE.findall(h):
        open_min = int(oh) * 60 + int(om)
        close_min = int(ch) * 60 + int(cm)
        if close_min >= 22 * 60:
            return f"closes {ch}:{cm}"
        if close_min <= open_min:  # e.g. 18:00-02:00 runs past midnight
            return f"open past midnight ({oh}:{om}-{ch}:{cm})"
    return None


def main():
    # Police
    els, stamp = load("police_stations")
    feats = []
    for e in els:
        t = e.get("tags", {})
        name = t.get("name") or t.get("name:en") or ""
        feats.append(point(e, {"name": name, "category": police_category(name)}))
    save("police_stations", feats, stamp, "category: station / chowki / traffic / office_or_railway / thane_police / unnamed")

    # Hospitals
    els, stamp = load("hospitals")
    save("hospitals", [point(e, {"name": e.get("tags", {}).get("name", "")}) for e in els], stamp)

    # Roads -> lit_roads (all) + main_roads (subset)
    els, stamp = load("roads")
    roads, main = [], []
    for e in els:
        if "geometry" not in e:
            continue
        t = e.get("tags", {})
        lit = t.get("lit", "").lower()
        lit = lit if lit in ("yes", "no") else ("yes" if lit in ("24/7", "automatic", "sunset-sunrise") else "unknown")
        f = {"type": "Feature", "geometry": {"type": "LineString", "coordinates": line_coords(e["geometry"])},
             "properties": {"osm_id": f"w{e['id']}", "highway": t.get("highway", ""), "lit": lit, "name": t.get("name", "")}}
        roads.append(f)
        if t.get("highway") in MAIN_ROADS:
            main.append(f)
    save("lit_roads", roads, stamp, 'lit: "yes", "no", or "unknown" (road has no lit tag)')
    save("main_roads", main, stamp, "highway in motorway, trunk, primary, secondary (+ their _link slip roads)")

    # Industrial land (closed ways; for relations, each closed outer member)
    els, stamp = load("industrial_areas")
    feats, skipped = [], 0
    for e in els:
        rings = []
        if e["type"] == "way" and e.get("geometry"):
            rings = [e["geometry"]]
        elif e["type"] == "relation":
            rings = [m["geometry"] for m in e.get("members", []) if m.get("role") == "outer" and m.get("geometry")]
        for g in rings:
            c = line_coords(g)
            if len(c) >= 4 and c[0] == c[-1]:
                feats.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [c]},
                              "properties": {"osm_id": f"{e['type'][0]}{e['id']}", "name": e.get("tags", {}).get("name", "")}})
            else:
                skipped += 1
    save("industrial_areas", feats, stamp, f"{skipped} open (unclosed) outline pieces skipped")

    # Late-open places
    els, stamp = load("opening_hours_places")
    feats = []
    for e in els:
        t = e.get("tags", {})
        why = late_open_reason(t.get("opening_hours", ""))
        if why:
            feats.append(point(e, {"name": t.get("name", ""), "kind": t.get("amenity") or t.get("shop", ""),
                                   "opening_hours": t["opening_hours"], "why": why}))
    save("late_open_places", feats, stamp, f"kept {len(feats)} of {len(els)} places that have opening_hours")

    # Railway stations
    els, stamp = load("railway_stations")
    save("railway_stations", [point(e, {"name": e.get("tags", {}).get("name", ""),
                                        "station": e.get("tags", {}).get("station", "train"),
                                        "network": e.get("tags", {}).get("network", "")}) for e in els], stamp)

    # Bus stops (skipped with a message if the download has not succeeded yet)
    if not os.path.exists(os.path.join(RAW, "bus_stops.json")):
        print("bus_stops.geojson: SKIPPED - raw/bus_stops.json not downloaded yet (run: python fetch_osm.py bus_stops)")
        return
    els, stamp = load("bus_stops")
    save("bus_stops", [point(e, {"name": e.get("tags", {}).get("name", "")}) for e in els], stamp)


if __name__ == "__main__":
    main()
