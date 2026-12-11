"""
GuardianX - Step 1: extract crime numbers from the source PDFs into CSV files.

Run from this folder:   python extract_crime_data.py
Needs:                  pip install pymupdf

Every number written here is copied from a table in a PDF in ./sources/.
Each row records the file, the printed page number, the PDF page number and the table,
so any figure can be traced back. Nothing is estimated or filled in: a blank cell in the
PDF stays blank in the CSV.

The script also checks itself:
  - Mumbai Police: the crime heads must add up to the printed "Total IPC" row.
  - Praja railway table: each station's crime heads must add up to its printed "Total".
If a check fails, the script stops instead of writing wrong data.

Outputs:
  city_baseline.csv          Mumbai Police monthly reports (city-wide)
  region_crime.csv           Praja report, region-wise crimes (Annexure 1)
  railway_station_crime.csv  Praja report, station-wise railway crimes (Table 42)
"""
import csv
import os
import re
import sys

import pymupdf  # PyMuPDF: reads PDF tables, including blank cells, in their real columns

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "sources")


def num(text):
    """'1,073' -> 1073; '' -> None (blank cell in the PDF). Anything else stops the script."""
    t = (text or "").replace(",", "").strip()
    if t == "":
        return None
    if not re.fullmatch(r"\d+", t):
        sys.exit(f"Unreadable number {text!r} - stopping instead of guessing.")
    return int(t)


def clean(text):
    return " ".join((text or "").split())


def printed_page(page):
    """The page number printed in the PDF (Praja prints it near the top of each page)."""
    for line in page.get_text().splitlines()[:6]:
        if line.strip().isdigit():
            return int(line.strip())
    return None


# ---------------------------------------------------------------------------------------
# A. Mumbai Police monthly reports -> city_baseline.csv
# Page 1 = "Comparative statement of I.P.C. crime", page 2 = "Comparative statement of
# crime against women". Columns in both: current month R/D, previous month R/D,
# current year-to-date R/D, % detection, previous year (same period) R/D, % detection.
# ---------------------------------------------------------------------------------------
POLICE_REPORTS = [
    # file, report month, the four column periods exactly as printed on page 1 / page 2
    ("mumbai_police_dec-2023.pdf", "2023-12"),
    ("mumbai_police_oct-2025.pdf", "2025-10"),
    ("mumbai_police_oct-2026.pdf", "2026-10"),
]
PERIODS = ["month", "previous_month", "year_to_date", "previous_year_same_period"]

# English names for the women-safety rows (the PDF repeats the long legal sections).
CAW_NAMES = [
    (r"^Rape u/s.*Minor|^Rape u/s \(Sec", "CAW: Rape - minor"),
    (r"^\(ii\) Major$|BNS \) \(ii\) Majo", "CAW: Rape - major"),
    (r"^Total Rape", "CAW: Total rape cases"),
    (r"^Sexual Offences", "CAW: Sexual offences (Sec 69 BNS, major only)"),
    (r"^Kidnapping of Women", "CAW: Kidnapping of women - minor"),
    (r"^\(Sec\. 87.*\(ii\) Major", "CAW: Kidnapping of women - major"),
    (r"^Total Kidnapping", "CAW: Total kidnapping cases"),
    (r"^Outraging Modesty", "CAW: Outraging modesty of women (354 IPC / 74-78 BNS)"),
    (r"^Intended insult", "CAW: Insult to modesty of women (509 IPC / 79 BNS)"),
    (r"^Dowry Prohibition Act", "CAW: Dowry Prohibition Act (section heading)"),
    (r"Dowry related murder", "CAW: Dowry related murder"),
    (r"Dowry Death", "CAW: Dowry death"),
    (r"Dowry related suicides", "CAW: Dowry related suicides"),
    (r"Dowry related Mental", "CAW: Dowry related mental/physical harassment (498-A)"),
    (r"Murder due to other reasons", "CAW: Murder due to other reasons"),
    (r"Suicides due to other reasons", "CAW: Suicides due to other reasons"),
    (r"Harras.*other reasons", "CAW: Mental/physical harassment due to other reasons (498-A)"),
    (r"^Acid Attack", "CAW: Acid attack"),
    (r"Rape with POCSO", "CAW: Rape with POCSO"),
    (r"Molestation with POCSO", "CAW: Molestation with POCSO"),
    (r"Eve-Teasing with POCSO", "CAW: Eve-teasing with POCSO"),
    (r"^Other IPC with POCSO", "CAW: Other IPC with POCSO"),
    (r"^PITA With PO", "CAW: PITA with POCSO (excluding rape)"),
    (r"^Total (of )?Crime Against Women", "CAW: Total crime against women"),
]
# In the Dec-2023 report the rape/kidnapping sub-rows are just "(ii) Major".
SUBROW_PARENT = {"CAW: Total rape cases": None}


def caw_name(label, previous_name):
    if label == "(ii) Major" and previous_name:
        return previous_name.replace("Rape - minor", "Rape - major").replace("- minor", "- major")
    if label.startswith("Rape u/s 376 IPC (i) Minor"):
        return "CAW: Rape - minor"
    if label.startswith("Kidnapping of Women (i) Minor"):
        return "CAW: Kidnapping of women - minor"
    for pattern, name in CAW_NAMES:
        if re.search(pattern, label):
            return name
    sys.exit(f"Unknown crime-against-women row {label!r} - stopping.")


def header_periods(table_rows):
    """The four 'from - to' periods printed in the header, read top-to-bottom down each
    period's column (columns 2, 4, 6 and 9: current month, previous month, year, previous year)."""
    periods = []
    for col in (2, 4, 6, 9):
        text = " ".join(clean(r[col]) for r in table_rows[:9] if len(r) > col and r[col])
        dates = [d.replace("/", ".") for d in re.findall(r"\d{2}[./]\d{2}[./]\d{4}", text)]
        if len(dates) != 2:
            sys.exit(f"Could not read the period dates in header column {col}: {text!r} - stopping.")
        periods.append((dates[0], dates[1]))
    return periods


def police_rows():
    out = []
    for fname, month in POLICE_REPORTS:
        doc = pymupdf.open(os.path.join(SRC, fname))
        for pno, table_name in [(0, "IPC crime"), (1, "Crime against women")]:
            tab = doc[pno].find_tables().tables[0].extract()
            periods = header_periods(tab)
            prev_name = None
            sums = [0] * 8  # for the self-check on the IPC page
            total = None
            for row in tab:
                cells = [clean(c) for c in row]
                # Data rows: crime head is in column 1 (or column 0 for the merged "Total" row).
                label = cells[1] or cells[0]
                values = cells[2:12]
                # Header rows: titles, "Crime Heads", or value cells holding dates / "To" / "REG.".
                if not label or label.startswith(("Sr.", "BRIHAN", "COMPARATIVE", "Crime Heads")):
                    continue
                if any(re.search(r"[A-Za-z]|\d{2}[./]\d{2}", v) for v in values):
                    continue
                if table_name == "IPC crime":
                    head = re.sub(r"\.$", "", label).strip()
                else:
                    head = caw_name(label, prev_name)
                    prev_name = head
                # columns: [R,D] month, [R,D] prev month, [R,D] YTD, %det, [R,D] prev year, %det
                pairs = [(values[0], values[1]), (values[2], values[3]), (values[4], values[5]), (values[7], values[8])]
                nums = [(num(r), num(d)) for r, d in pairs]
                if all(r is None and d is None for r, d in nums):
                    out.append(dict(report_month=month, table=table_name, crime_head=head, crime_head_original=label,
                                    period="(all blank in source)", period_from="", period_to="",
                                    registered="", detected="", source_file=fname,
                                    page=pno + 1, note="row present in PDF with no figures"))
                    continue
                for (r, d), period, (pfrom, pto) in zip(nums, PERIODS, periods):
                    out.append(dict(report_month=month, table=table_name, crime_head=head, crime_head_original=label,
                                    period=period, period_from=pfrom, period_to=pto,
                                    registered="" if r is None else r, detected="" if d is None else d,
                                    source_file=fname, page=pno + 1, note=""))
                if table_name == "IPC crime":
                    flat = [x or 0 for pair in nums for x in pair]
                    if head == "Total IPC":
                        total = flat
                    else:
                        sums = [a + b for a, b in zip(sums, flat)]
            if table_name == "IPC crime":
                if total is None or sums != total:
                    sys.exit(f"{fname}: crime heads {sums} do not add up to Total IPC {total} - stopping.")
    return out


# ---------------------------------------------------------------------------------------
# B. Praja report -> region_crime.csv
# Annexure 1 has one table per region ("Reporting of Major Crimes from 2013 to 2022").
# Table 3 gives the number of police stations per region and total reported crime in 2022.
# ---------------------------------------------------------------------------------------
PRAJA = "praja_mumbai_policing_report.pdf"
REGION_TABLES = {  # pdf page index -> (region, table number), checked against page headings
    31: ("Central", "Table 31"),
    32: ("East", "Table 33"),
    33: ("North", "Table 35"),
    34: ("South", "Table 37"),
    35: ("West", "Table 39"),
}
YEARS_WANTED = ["2021", "2022"]  # latest year and the year before


def region_rows():
    doc = pymupdf.open(os.path.join(SRC, PRAJA))
    out = []

    # Table 3 (police stations per region, total reported crime 2022)
    t3_page = 8
    stations = {}
    t3 = doc[t3_page].find_tables().tables[0].extract()
    for row in t3:
        cells = [clean(c) for c in row]
        m = re.match(r"^(Central|East|North|South|West) Region$", cells[0])
        if m:
            stations[m.group(1)] = num(cells[1])
            out.append(dict(region=m.group(1), year=2022, crime_head="Total reported crime (all heads)",
                            cases=num(cells[2]), police_stations_in_region=num(cells[1]), source_file=PRAJA,
                            page=printed_page(doc[t3_page]), pdf_page=t3_page + 1, table="Table 3"))
    if len(stations) != 5:
        sys.exit("Table 3: expected 5 regions - stopping.")

    for pidx, (region, table) in REGION_TABLES.items():
        page = doc[pidx]
        if f"{region} Region" not in page.get_text():
            sys.exit(f"PDF page {pidx + 1} is not the {region} Region annexure - stopping.")
        tab = page.find_tables().tables[0].extract()
        header = [clean(c) for c in tab[0]]
        for row in tab[1:]:
            cells = [clean(c) for c in row]
            if not cells[0] or not re.search(r"\d", cells[1] or ""):
                continue
            for year in YEARS_WANTED:
                out.append(dict(region=region, year=int(year), crime_head=cells[0], cases=num(cells[header.index(year)]),
                                police_stations_in_region=stations[region], source_file=PRAJA,
                                page=printed_page(page), pdf_page=pidx + 1, table=table))
    return out


# ---------------------------------------------------------------------------------------
# C. Praja report -> railway_station_crime.csv  (Table 42, two stations side by side)
# ---------------------------------------------------------------------------------------
RAIL_YEARS = [2017, 2018, 2019, 2020, 2021, 2022]
RAIL_HEADS = ["Murder", "Dacoity/ Robbery", "All Thefts", "Rape", "Molestation", "Other IPC", "Total"]


def railway_rows():
    doc = pymupdf.open(os.path.join(SRC, PRAJA))
    out = []
    for pidx in (37, 38):
        page = doc[pidx]
        for t in page.find_tables().tables:
            rows = [[clean(c) for c in r] for r in t.extract()]
            # station names: the distinct non-empty header words in the first row(s)
            names = []
            for r in rows[:2]:
                for c in r:
                    if c and c != "Major Crimes" and c not in names and not c.isdigit():
                        names.append(c)
            data = {}
            for r in rows:
                head = r[0] or r[1]
                if head not in RAIL_HEADS and head.replace("/", "/ ") not in RAIL_HEADS:
                    continue
                head = "Dacoity/ Robbery" if head.startswith("Dacoity") else head
                values = [num(c) for c in r[1:] if c and c != head]
                if len(values) != 6 * len(names):
                    sys.exit(f"{names} {head}: expected {6 * len(names)} numbers, got {len(values)} - stopping.")
                data[head] = values
            for si, station in enumerate(names):
                for yi, year in enumerate(RAIL_YEARS):
                    col = si * 6 + yi
                    heads_sum = sum(data[h][col] for h in RAIL_HEADS[:-1])
                    if heads_sum != data["Total"][col]:
                        sys.exit(f"{station} {year}: heads add to {heads_sum}, Total says {data['Total'][col]} - stopping.")
                    for h in RAIL_HEADS:
                        out.append(dict(station_name=station, year=year,
                                        crime_head="Dacoity/Robbery" if h.startswith("Dacoity") else h,
                                        cases=data[h][col], source_file=PRAJA, page=printed_page(page),
                                        pdf_page=pidx + 1, table="Table 42"))
    return out


def write(name, rows):
    path = os.path.join(HERE, name)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print(f"{name}: {len(rows)} rows")


if __name__ == "__main__":
    write("city_baseline.csv", police_rows())
    write("region_crime.csv", region_rows())
    write("railway_station_crime.csv", railway_rows())
