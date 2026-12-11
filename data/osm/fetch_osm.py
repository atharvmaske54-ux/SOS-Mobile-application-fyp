"""
GuardianX - download OpenStreetMap data once, using the free Overpass API.

Run:   python fetch_osm.py police_stations
Saves: raw/<name>.json  (the Overpass answer, unchanged)
       raw/<name>.source.txt  (which server answered, and the OSM data date)

Overpass usage rules we follow: one query at a time, a timeout on every request,
a clear User-Agent, and a pause before trying the next server. The app never calls
Overpass while running - it only uses the files saved here.
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BBOX = "18.89,72.77,19.27,72.99"  # south, west, north, east - Mumbai city + suburbs

QUERIES = {
    # All police features: stations, chowkis, traffic posts. Step 2 decides which to keep.
    "police_stations": f"""
        [out:json][timeout:60];
        (node["amenity"="police"]({BBOX}); way["amenity"="police"]({BBOX}); relation["amenity"="police"]({BBOX}););
        out center tags;""",
    # Anything named "... Police Station/Thane" that is not tagged amenity=police
    # (some stations are mapped only as a building or office).
    "police_named_other": f"""
        [out:json][timeout:60];
        (nwr["name"~"[Pp]olice [Ss]tation|[Pp]olice [Tt]han|[Pp]olice [Cc]howk"][!"amenity"]({BBOX});
         nwr["name"~"[Pp]olice [Ss]tation|[Pp]olice [Tt]han"]["amenity"!="police"]({BBOX}););
        out center tags;""",
    "railway_stations": f"""
        [out:json][timeout:60];
        (node["railway"="station"]({BBOX}); way["railway"="station"]({BBOX}); node["public_transport"="station"]["train"="yes"]({BBOX}););
        out center tags;""",
    # Step 3 - surroundings. Each is downloaded once; the app never calls Overpass.
    # Roads people walk or drive on (not footpaths/service lanes), with their "lit" tag if any.
    "roads": f"""
        [out:json][timeout:180][maxsize:536870912];
        way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"]({BBOX});
        out tags geom qt;""",
    "hospitals": f"""
        [out:json][timeout:90];
        (node["amenity"="hospital"]({BBOX}); way["amenity"="hospital"]({BBOX}); relation["amenity"="hospital"]({BBOX}););
        out center tags;""",
    "industrial_areas": f"""
        [out:json][timeout:120];
        (way["landuse"="industrial"]({BBOX}); relation["landuse"="industrial"]({BBOX}););
        out tags geom qt;""",
    # Places with opening hours; Step 3 keeps those open 24/7 or closing after 22:00.
    "opening_hours_places": f"""
        [out:json][timeout:120];
        (node["opening_hours"]["amenity"]({BBOX}); node["opening_hours"]["shop"]({BBOX});
         way["opening_hours"]["amenity"]({BBOX}); way["opening_hours"]["shop"]({BBOX}););
        out center tags;""",
    "bus_stops": f"""
        [out:json][timeout:90];
        node["highway"="bus_stop"]({BBOX});
        out body;""",
}

SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def fetch(name):
    query = QUERIES[name]
    body = urllib.parse.urlencode({"data": query}).encode()
    for server in SERVERS:
        print(f"{name}: asking {server} ...", flush=True)
        try:
            req = urllib.request.Request(server, data=body, headers={"User-Agent": "GuardianX-student-project/1.0"})
            with urllib.request.urlopen(req, timeout=240) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            if "elements" not in data:
                raise ValueError("no elements in answer")
        except Exception as err:  # server busy or down: wait, then try the next one
            print(f"  failed: {err}", flush=True)
            time.sleep(5)
            continue
        os.makedirs(os.path.join(HERE, "raw"), exist_ok=True)
        with open(os.path.join(HERE, "raw", f"{name}.json"), "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        stamp = data.get("osm3s", {}).get("timestamp_osm_base", "unknown")
        with open(os.path.join(HERE, "raw", f"{name}.source.txt"), "w", encoding="utf-8") as f:
            f.write(f"server: {server}\nOSM data as of: {stamp}\nquery:{query}\n")
        print(f"  saved {len(data['elements'])} elements (OSM data as of {stamp})", flush=True)
        return
    sys.exit(f"{name}: every Overpass server failed - try again later.")


if __name__ == "__main__":
    for n in sys.argv[1:] or ["police_stations"]:
        fetch(n)
