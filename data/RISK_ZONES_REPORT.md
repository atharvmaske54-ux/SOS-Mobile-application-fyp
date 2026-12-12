# GuardianX – Mumbai Risk Zones Module: Report

## 1. What this module does
It gives every part of Mumbai a **risk score (0–100)** and a **level (Low / Medium / High / Critical)** using only **free, public data**. The app uses these zones to:
- colour the risk circles on the Map tab, with a popup explaining each score
- choose the **Safest / Fastest / Recommended** walking or driving route
- warn the user when they are within 200 m of a High or Critical zone

The scoring is **rule-based**: fixed formulas, with no machine learning. Every crime number can be traced back to a file and a page.

## 2. Data sources (all free)
| Source | What we took | Where |
|---|---|---|
| Praja Foundation, *Mumbai Policing Report* | Crime by police region (2021–2022), stations per region (Table 3), list of all 91 police stations by region (Annexure 3), railway-station crime 2017–2022 (Table 42) | `data/crime/sources/praja_mumbai_policing_report.pdf`, printed pages 8, 31–39 |
| Mumbai Police monthly crime reports | City-wide crime, year to date, used for the city trend | `mumbai_police_oct-2025.pdf`, `mumbai_police_oct-2026.pdf` (page 1); `mumbai_police_dec-2023.pdf` kept for reference |
| OpenStreetMap (via Overpass API) | Police stations, roads and lighting tags, industrial land, places with opening hours, railway stations, hospitals, bus stops | `data/osm/*.geojson` (OSM data of 11 Dec 2026) |
| Nominatim (OpenStreetMap search) | Area centres for stations missing from OSM | `data/osm/raw/nominatim_cache.json` |

No paid API is used. The app never calls Overpass or Nominatim while running: the data was downloaded once and saved.

## 3. How it was built (6 steps)
| Step | What | Output |
|---|---|---|
| 1. Extract PDFs | Python + PyMuPDF read the tables. Built-in checks stop the script if a table is unreadable, and each table's crime heads must add up to its printed total. | `city_baseline.csv` (491 rows), `region_crime.csv` (105), `railway_station_crime.csv` (378), each row with file and page |
| 2. Zone list | 91 official police stations (Praja Annexure 3) matched to OSM points by hand, plus 9 railway stations | `mumbai_zones.csv` (99 zones), `dropped_osm_police.csv` (72 OSM points not used, each with a reason) |
| 3. Surroundings | One Overpass query at a time, saved once, converted to GeoJSON | 8 GeoJSON files in `data/osm/` |
| 4. Scoring | Formulas in `backend/src/services/riskScoring.js`; `backend/scripts/importZones.js` measures each zone and saves the scores to MongoDB | 99 scored zones in MongoDB (`riskzones`), copy in `zones_scored.json` |
| 5. App popup | The zone popup shows the score breakdown, a short reason, the source line, and an "approximate location" note where it applies | `mobile/src/components/map/ZoneDetails.tsx` |
| 6. Validation | Zone table (10 highest and 10 lowest), five test trips at 21:00 | `backend/scripts/testRoutes.js` |

## 4. The formula
**a) Weighted crime:**
W = 3 × crimes against women + 2 × (robbery + chain snatching + snatching + theft) + 1 × other crimes
- Crimes against women = Rape + Molestation, plus Sexual Offences (Sec 69 BNS) where the report lists it separately.

**b) City trend:** T = W (Jan–Oct 2026) ÷ W (Jan–Oct 2025), kept between 0.8 and 1.2.
- 80,603 ÷ 65,196 = 1.236, so **T = 1.2** (the cap).

**c) Crime score:**
- Police-station zone: crime = min(100, 50 × (W_region ÷ stations in region) ÷ average) × T
- Railway zone: crime = min(100, 50 × W_station ÷ average station W) × T, where W_station is the average of 2021 and 2022.

**d) Surroundings (0–100),** measured inside each zone's circle:
| Factor | Max | How it is measured |
|---|---|---|
| Poor lighting | 30 | Share of road length not tagged lit=yes; roads with no tag count as half-lit |
| No police station within 1 km | 25 | 0 stations → 25, 3 or more → 0 |
| Industrial land | 20 | Share of the circle that is industrial land |
| Narrow lanes | 15 | Share of road length that is not a main road (motorway, trunk, primary, secondary) |
| Few late-open places | 10 | Places open 24/7 or after 22:00; 0 places → 10, 20 or more → 0 |

**e) Risk** = 0.7 × crime + 0.3 × surroundings (+ news adjustment), capped at 100.

**f) Time of day,** applied when the app asks: day ×1.0, sunset–21:00 ×1.15, 21:00–05:00 ×1.3 (capped at 100). Sunset is calculated for the date.

**g) Levels:** 0–34 Low, 35–59 Medium, 60–74 High, 75–100 Critical.

**h) News (optional):** +5 per incident in the last 24 months, maximum +15. This uses `data/crime/news_hotspots.csv`, which is empty for now, and every row must have a news link.

## 5. Results
**Crime score by region (Praja 2022):**
| Region | Crime score |
|---|---|
| North | 78 |
| West | 74 |
| Central | 55 |
| East | 50 |
| South | 43 |

**Railway stations:**
| Station | Crime score |
|---|---|
| Kurla | 87 |
| Borivali | 82 |
| Dadar | 79 |
| Wadala | 60 |
| CST | 56 |
| Andheri | 52 |
| MCT | 51 |
| Bandra | 49 |
| Churchgate | 24 |

**Daytime levels:** 2 Critical, 36 High, 60 Medium, 1 Low.
- Highest: Malvani 75, Kurla station 75, Charkop 73, Gorai 73, Dahisar 73, Borivali station 73.
- Lowest: Churchgate station 25, then the South Mumbai police zones at 38–40.

**At 21:00:** 41 Critical, 40 High, 17 Medium, 1 Low.

**Test trips (walking, 21:00):**
| Trip | Result |
|---|---|
| Wadala → Atharva College, Malad | Safest route goes east (Kurla–Sahar–Aarey): risk 1,446, 18 zones, versus the fastest western route: risk 2,267, 28 zones. Only +7 min. |
| Dadar stn → Bandra stn | 1 route, 4.9 km, risk 493, worst: Dadar station (Critical) |
| Andheri stn → Powai | Safest 8.4 km (risk 603) vs fastest 8.3 km (risk 670) |
| CST → Colaba | 1 route, 3.3 km, risk 430, mostly Medium zones |
| Kurla stn → Ghatkopar stn | 1 route, 6.2 km, risk 645, worst: Kurla station (Critical) |

## 6. Approximations and limitations (stated honestly)
- **Region-level crime.** Praja publishes crime by region, not by police station, so every station in a region gets the same crime score. The data is from 2022, the latest station-region data available for free.
- **42 of 99 zone centres are approximate.** OSM has no point for those stations, so the centre is the area centre (36 zones) or a nearby item named after the station (6 zones). The app popup says "Zone location is approximate".
- **Railway zones' region** is taken from the nearest police zone and marked "nearest (…)".
- **Nirmal Nagar police station is missing.** It is in no free map data. There are 90 of 91 stations.
- **Thin OSM data.** 97% of roads have no lighting tag, and only 1,206 places in Mumbai have opening hours. Lighting and late-open scores are therefore similar across zones.
- **The trend factor is at its cap (1.2).** This raises every crime score by 20%, which is why most zones show High or Critical at night.
- **Zones overlap.** 1.5 km circles cover most of the city, so a long route crosses many zones and route risk grows with distance.
- **Matunga and Sion police stations are 40 m apart in OSM,** so one point is probably misplaced.

## 7. How to rebuild or update
```
cd data/crime && python extract_crime_data.py        # Step 1: PDFs -> CSV
cd data/crime && python build_zones.py               # Step 2: zone list
cd data/osm && python fetch_osm.py <query>           # Step 3: download (one query at a time)
cd data/osm && python build_geojson.py               # Step 3: GeoJSON
cd backend && node scripts/importZones.js            # Step 4: dry run, prints the table
cd backend && node scripts/importZones.js --write    # Step 4: replace zones in MongoDB
cd backend && node scripts/testRoutes.js             # Step 6: five test trips at 21:00
cd backend && npm test                               # 66 automated tests
```

## 8. Status
- **Done:**
  - Steps 1–6
  - 99 zones live in MongoDB (`women_safety_db`)
  - backend scoring code pushed to GitHub (Render redeploys from it)
  - 66 of 66 backend tests pass
- **Still to do:**
  - Build a new APK so the phone shows the new popup (Step 5)
  - Change the MongoDB password before submission, and update it on Render too
  - Compare the results with local knowledge using the checklist
