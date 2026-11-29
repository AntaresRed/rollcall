#!/usr/bin/env python3
"""
Build RollCall's course catalogue from the official IIM Calcutta term
spreadsheet (Term V, then Term VI — the two lay a cell out differently).

    python3 scripts/build_catalogue.py \
        "../rollcall-resources/<Class Schedule for Term-VI ...>.xlsx" \
        src/data \
        data/overrides.json data/faculty.json 2027

Given a folder, it writes catalogue-pgp2-2027-term-vi.json there, named from
the sheet's heading (catalogue_filename). Given a file path, that path.

The workbook has three kinds of sheet:

  the weekly grid          day rows x time-slot columns ("Class Schedule
                           Term-V (AY 2026)", "Term-VI (62)")
  "Calendar (...)"         term dates and the periods with no classes
  per-course sheets        courses that run on fixed dates instead of weekly,
                           because visiting faculty teach in blocks

A per-course sheet wins over the grid: the grid shows which slots a block
course occupies, the detail sheet says which dates it actually meets.
"""

import json
import os
import re
import sys
from collections import defaultdict
from datetime import date, datetime

import openpyxl

DAYS = {
    "MONDAY": 1, "TUESDAY": 2, "WEDNESDAY": 3, "THURSDAY": 4,
    "FRIDAY": 5, "SATURDAY": 6, "SUNDAY": 7,
}
DAY_NAMES = {1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun"}

# Each slot is 90 minutes, matching the same boundaries already used by the
# institute's dated block courses (Ops Driven, Bank Management, etc.) — this
# was the actual class length all along; the weekly grid previously assumed
# 75 minutes and every stored end time was wrong by 15 minutes.
SLOT_END = {
    "08:30": "10:00", "10:15": "11:45", "12:00": "13:30",
    "14:30": "16:00", "16:15": "17:45", "18:00": "19:30",
}

# 3 credits = 20 classes at 75%; 1.5 credits = 10 classes at 80%.
CREDIT_RULES = {
    3.0: {"total_classes": 20, "min_pct": 75},
    1.5: {"total_classes": 10, "min_pct": 80},
}

# Codes this batch's earlier terms already used, by the term being built. A
# course code links a saved class row to the catalogue — its instructors, its
# room, publish_catalogue's repairs — and last term's rows outlive last term.
# Without this, Term VI's Cybersecurity for Business took "CB", which was
# Term V's Consumer Behaviour.
EARLIER_TERM_CODES = {
    "TERM-VI: AY 2026-2027": {
        "AP", "BM", "CB", "CCM", "CRA", "CMLSE", "DTDPS", "EVIB", "FRM", "FIM",
        "IASP", "ISTPCM", "IMC", "LSCM", "MSO", "MEIIP", "MDT", "MDIO", "MGC",
        "MR", "MTO", "MTISI4", "MDAA", "MTCI", "MBPC", "MEOB", "NPSM", "SNA",
        "SDSBA", "SDMIB", "ECS", "ODSHEB",
    },
}

GRID_SHEET = "Class Schedule"
CALENDAR_SHEET = "Calendar"

# Matches "(Pre Mid Term)", "(Post-Mid Term Part)", etc. — the institute has
# used both a bare phase marker and one with a trailing qualifier like
# "Part", so the word after "term" is optional rather than assumed absent.
PHASE_RE = re.compile(r"\(\s*(pre|post)[-\s]?mid[-\s]?term(?:\s+\w+)?\s*\)", re.I)
SECTION_RE = re.compile(r"-([AB])\s*$")
# Term VI writes the section as its own bracket, "Course (Sec-B) (Faculty)",
# where Term V suffixed it, "Course-B (Faculty)". Left alone, the bracket
# would be read as the instructor group and both sections merged into one.
SECTION_PAREN_RE = re.compile(r"\(\s*Sec(?:tion)?[-.\s]*([AB])\s*\)", re.I)
# "TERM-VI:  AY 2026 - 2027" in the grid's heading. The label is what
# publish_catalogue matches a term on, so it has to come from the sheet:
# a hardcoded one would file the next term's dates over this one's.
TERM_LABEL_RE = re.compile(r"\bTERM[-\s]*([IVX]+)\s*:\s*AY\s*(\d{4})\s*-\s*(\d{4})", re.I)
CREDIT_RE = re.compile(r"([\d.]+)\s*(?:Cr|Credit)", re.I)
TIME_RE = re.compile(
    r"(\d{1,2}):(\d{2})\s*(?:(am|pm))?\s*-\s*(\d{1,2}):(\d{2})\s*(am|pm)?", re.I
)


# ---------------------------------------------------------------- helpers

ROMAN = {"i": 1, "v": 5, "x": 10}


def catalogue_filename(term_label: str, cohort: int) -> str:
    """'TERM-VI: AY 2026-2027', 2027 -> 'catalogue-pgp2-2027-term-vi.json'.

    The file is what an admin picks on the upload screen and what its list of
    uploads shows, so it names the batch and the term: two years' schedules
    called catalogue.json were one wrong click apart. Terms I-III are PGP1,
    IV-VI PGP2. test/logic.mjs checks every bundled file against this rule —
    change the two together."""
    m = TERM_LABEL_RE.search(term_label or "")
    if not m:
        raise SystemExit(f"can't name a catalogue for term {term_label!r}")
    roman = m.group(1).lower()
    n = sum(-ROMAN[c] if ROMAN[c] < ROMAN.get(nxt, 0) else ROMAN[c]
            for c, nxt in zip(roman, roman[1:] + " "))
    return f"catalogue-pgp{1 if n <= 3 else 2}-{cohort}-term-{roman}.json"


def resolve_dest(dest: str, term_label, cohort: int) -> str:
    """A folder gets the file named for its term; a file path is used as given
    (a temp build to diff against, say)."""
    return os.path.join(dest, catalogue_filename(term_label, cohort)) if os.path.isdir(dest) else dest


def norm(text) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()


def acronym(name: str, taken: set) -> str:
    """A short, stable, guessable code. Students see names, not codes, but the
    code is what links a saved timetable back to the catalogue."""
    stop = {"and", "of", "in", "for", "the", "a", "an", "to", "on", "with",
            "from", "its", "at", "by", "as"}
    words = [w for w in re.findall(r"[A-Za-z0-9]+", name) if w.lower() not in stop]
    code = "".join(w[0] for w in words).upper()[:6] or "X"
    if code not in taken:
        taken.add(code)
        return code
    for n in range(2, 100):
        alt = f"{code[:5]}{n}"
        if alt not in taken:
            taken.add(alt)
            return alt
    raise SystemExit(f"could not derive a unique code for {name!r}")


def to_24h(hour, minute, meridiem):
    if meridiem:
        m = meridiem.lower()
        if m == "pm" and hour != 12:
            hour += 12
        elif m == "am" and hour == 12:
            hour = 0
    return f"{hour:02d}:{minute:02d}"


def parse_time_range(text):
    """'4:15 - 5:45 pm' -> ('16:15', '17:45'). The meridiem is usually written
    once, at the end, and applies to both halves."""
    m = TIME_RE.search(norm(text))
    if not m:
        return None
    sh, sm, s_mer, eh, em, e_mer = m.groups()
    mer = e_mer or s_mer
    start = to_24h(int(sh), int(sm), s_mer or mer)
    end = to_24h(int(eh), int(em), mer)
    if start > end:  # '12:00 - 1:30 pm' would otherwise read 12:00 -> 01:30
        start = to_24h(int(sh) % 12, int(sm), "am" if mer == "pm" else "pm")
    return start, end


def parse_cell(text):
    """Split a grid cell into (name, section, phase, venue).

    Cells look like:
        'Course Name-A (Instructor codes) Venue'
        'Course Name (Pre Mid Term) (Instructors) Venue'
    """
    raw = norm(text)
    if not raw:
        return None

    phase = "full"
    found = PHASE_RE.search(raw)
    if found:
        phase = "pre_mid" if found.group(1).lower() == "pre" else "post_mid"
        raw = norm(PHASE_RE.sub(" ", raw))

    section = "A"
    sec = SECTION_PAREN_RE.search(raw)
    if sec:
        section = sec.group(1).upper()
        raw = norm(SECTION_PAREN_RE.sub(" ", raw))

    open_idx = raw.find("(")
    if open_idx == -1:
        name, venue = raw, ""
    else:
        name = raw[:open_idx]
        depth, close_idx = 0, None
        for i in range(open_idx, len(raw)):
            if raw[i] == "(":
                depth += 1
            elif raw[i] == ")":
                depth -= 1
                if depth == 0:
                    close_idx = i
                    break
        venue = raw[close_idx + 1:] if close_idx is not None else ""

    name = norm(name)
    sec = SECTION_RE.search(name)
    if sec:
        section = sec.group(1)
        name = norm(SECTION_RE.sub("", name))

    return name, section, phase, unbracket(norm(venue).strip(" ,/"))


def unbracket(venue: str) -> str:
    """'(N-22)' -> 'N-22'. Term VI brackets every room; Term V wrote it bare.
    Only a bracket around the whole thing goes — 'Amphi (West-100)' is the
    room's name, not a wrapper.

    A run of brackets is the room last: in "Competitive Marketing Strategy
    (with simulation) (Suren) (FinLab)" the first bracket is part of the
    title, so what follows it is "(Suren) (FinLab)"."""
    groups = re.fullmatch(r"(?:\([^()]*\)\s*)+", venue) and re.findall(r"\(([^()]*)\)", venue)
    return norm(groups[-1]) if groups else venue


def match_key(name: str) -> str:
    """Grid and detail sheet spell one course differently — "Signs, Symbols"
    and "Signs,Symbols" — so names are compared on letters and digits only."""
    return re.sub(r"[^a-z0-9]", "", name.lower())


# ---------------------------------------------------------------- sheets

def parse_grid(ws):
    slots, header_row = [], None
    for i, row in enumerate(ws.iter_rows(values_only=True), start=1):
        cells = [norm(c) for c in row]
        if any(re.fullmatch(r"\d{2}:\d{2}", c) for c in cells):
            header_row, slots = i, cells
            break
    if header_row is None:
        raise SystemExit("no slot header row found in the grid sheet")

    entries, current_day = [], None
    for row in ws.iter_rows(min_row=header_row, values_only=True):
        cells = [norm(c) for c in row]
        joined = " ".join(cells).lower()

        # Below the grid sits a legend of instructor abbreviations and a
        # signature block. Everything from there on is not a class.
        if "abbreviation" in joined or "chairperson" in joined or joined.startswith("dated"):
            break

        label = cells[0].upper() if cells else ""
        if label in DAYS:
            current_day = DAYS[label]
        if any(re.fullmatch(r"\d{2}:\d{2}", c) for c in cells) and label not in DAYS:
            continue  # a repeated header mid-sheet
        if current_day is None:
            continue

        for col, cell in enumerate(cells):
            if not cell or col >= len(slots):
                continue
            slot = slots[col]
            if not re.fullmatch(r"\d{2}:\d{2}", slot):
                continue
            parsed = parse_cell(cell)
            if not parsed or not parsed[0]:
                continue
            name, section, phase, venue = parsed
            entries.append({"name": name, "section": section, "phase": phase,
                            "venue": venue, "day": current_day, "start": slot,
                            "end": SLOT_END.get(slot, slot)})
    return entries


def parse_calendar(ws):
    text = {}
    for row in ws.iter_rows(values_only=True):
        cells = [norm(c) for c in row]
        if len(cells) >= 2 and cells[0] and cells[1]:
            # "Pre-Mid Term classes" (Term VI) and "Pre Mid Term classes"
            # (Term V) are the same row.
            text[re.sub(r"[-\s]+", " ", cells[0].lower())] = cells[1]

    def span(fragment):
        for k, v in text.items():
            if fragment in k:
                return v
        return ""

    def dates_in(s):
        # Each date takes the first year written after it. One year for the
        # whole string read Term VI's "November 30, 2026 - January 03, 2027"
        # as ending in January 2026, before it began.
        years = [(m.start(), int(m.group(1))) for m in re.finditer(r"(20\d{2})", s)]
        fallback = years[-1][1] if years else date.today().year
        out = []
        for found in re.finditer(r"([A-Z][a-z]+)\s+(\d{1,2})", s):
            month_name, day = found.groups()
            year = next((y for at, y in years if at > found.start()), fallback)
            try:
                out.append(datetime.strptime(
                    f"{month_name} {day} {year}", "%B %d %Y").date().isoformat())
            except ValueError:
                continue
        return out

    breaks = []
    for label, frag in [("Mid-term exams", "mid term exam"),
                        ("Summer placement", "summer placement"),
                        ("Puja vacation", "puja vacation"),
                        ("Final placements", "final placement"),
                        ("End-term exams", "end term exam")]:
        d = dates_in(span(frag))
        if len(d) >= 2:
            breaks.append({"label": label, "from": d[0], "to": d[1],
                           "note": norm(span(frag))})

    duration = dates_in(span("duration of term"))
    pre = dates_in(span("pre mid term classes"))
    post = dates_in(span("post mid term classes"))

    return {
        "term_start": pre[0] if pre else (duration[0] if duration else None),
        "pre_mid_end": pre[1] if len(pre) > 1 else None,
        "post_mid_start": post[0] if post else None,
        "term_end": post[1] if len(post) > 1 else (duration[1] if len(duration) > 1 else None),
        "breaks": breaks,
    }


def parse_course_sheet(ws):
    header, code, credits = None, None, 3.0
    for row in ws.iter_rows(values_only=True):
        for cell in row:
            s = norm(cell)
            if not s:
                continue
            m = CREDIT_RE.search(s)
            if m and "," in s:
                code, _, rest = s.partition(",")
                code = norm(code)
                credits = float(m.group(1))
                header = norm(CREDIT_RE.sub("", rest)).strip(" -–—")
    if not header:
        return None

    venue = ""
    for row in ws.iter_rows(values_only=True):
        cells = [norm(c) for c in row]
        if any(c.lower() == "venue" for c in cells):
            venue = unbracket(next((c for c in cells if c and c.lower() != "venue"), ""))
            break

    sessions, current_date = [], None
    for row in ws.iter_rows(values_only=True):
        for cell in row:
            if isinstance(cell, datetime):
                current_date = cell.date().isoformat()
            elif isinstance(cell, date):
                current_date = cell.isoformat()
        times = None
        for cell in row:
            got = parse_time_range(norm(cell)) if cell else None
            if got:
                times = got
                break
        if times and current_date:
            sessions.append({"date": current_date, "start": times[0], "end": times[1]})

    if not sessions:
        return None

    return {"official_code": code, "name": header, "credits": credits,
            "venue": venue,
            "sessions": sorted(sessions, key=lambda s: (s["date"], s["start"]))}


# ---------------------------------------------------------------- assembly

def build(xlsx_path):
    wb = openpyxl.load_workbook(xlsx_path, data_only=True)

    cal_name = next(s for s in wb.sheetnames if s.startswith(CALENDAR_SHEET))
    # Term V called the grid "Class Schedule Term-V (AY 2026)"; Term VI calls
    # it "Term-VI (62)". Failing a name, the grid is the sheet with a row of
    # slot times as its header — no detail sheet has one.
    grid_name = next((s for s in wb.sheetnames if s.startswith(GRID_SHEET)), None) or next(
        (s for s in wb.sheetnames if s != cal_name and any(
            sum(bool(re.fullmatch(r"\d{2}:\d{2}", norm(c))) for c in row) >= 3
            for row in wb[s].iter_rows(max_row=15, values_only=True))),
        None)
    if grid_name is None:
        raise SystemExit("no weekly grid sheet found")
    detail_names = [s for s in wb.sheetnames if s not in (grid_name, cal_name)]

    term_label = None
    for row in wb[grid_name].iter_rows(max_row=10, values_only=True):
        for cell in row:
            m = TERM_LABEL_RE.search(norm(cell))
            if m and term_label is None:
                term_label = f"TERM-{m.group(1).upper()}: AY {m.group(2)}-{m.group(3)}"
    if term_label is None:
        raise SystemExit(f"no 'TERM-<n>: AY <year> - <year>' heading in {grid_name!r}")

    entries = parse_grid(wb[grid_name])
    calendar = parse_calendar(wb[cal_name])
    details = [d for d in (parse_course_sheet(wb[n]) for n in detail_names) if d]

    taken, by_name = set(EARLIER_TERM_CODES.get(term_label, ())), {}
    entries_by_name = defaultdict(list)
    for e in entries:
        entries_by_name[e["name"]].append(e)

    for name, group in entries_by_name.items():
        # A course's grid cells usually agree on one phase — but the
        # institute has started marking individual meetings ("(Post Mid Term
        # Part)"), which means the same course can carry a Thursday meeting
        # that's post-mid-only and a Saturday one that's pre-mid-only while
        # still running the whole term. "Mixed" is the signal for that: the
        # course-level phase becomes 'full' (it runs both halves) and each
        # meeting keeps its own phase instead of inheriting one.
        phases_seen = {e["phase"] for e in group}
        mixed = len(phases_seen - {"full"}) > 1 or (
            len(phases_seen) > 1 and "full" in phases_seen and phases_seen != {"full"}
        )
        # (the two clauses cover: {pre_mid, post_mid, ...} and {full, pre_mid}
        #  style mixes; a single non-full phase like {pre_mid} alone is not
        #  mixed — that's an ordinary half-term course.)

        course_phase = "full" if mixed else next(iter(phases_seen))
        credits = 1.5 if course_phase in ("pre_mid", "post_mid") else 3.0

        course = {
            "code": acronym(name, taken),
            "name": name,
            "phase": course_phase,
            "credits": credits,
            **CREDIT_RULES[credits],
            "venue": group[0]["venue"],
            "schedule_type": "weekly",
            "sections": defaultdict(list),
        }
        by_name[name] = course

        for e in group:
            meeting = {"day": e["day"], "start": e["start"], "end": e["end"]}
            if mixed and e["phase"] != "full":
                meeting["phase"] = e["phase"]
            if meeting not in course["sections"][e["section"]]:
                course["sections"][e["section"]].append(meeting)

    matched = []
    for d in details:
        target = match_key(d["name"])
        course = None
        for name, c in by_name.items():
            key = match_key(name)
            if key == target or target.startswith(key[:24]) \
               or key.startswith(target[:24]):
                course = c
                break
        if not course:
            course = {
                "code": acronym(d["name"], taken), "name": d["name"],
                "phase": "full", "credits": d["credits"],
                **CREDIT_RULES[d["credits"]], "venue": d["venue"],
                "schedule_type": "weekly", "sections": defaultdict(list),
            }
            by_name[d["name"]] = course

        course["credits"] = d["credits"]
        course.update(CREDIT_RULES[d["credits"]])
        course["official_code"] = d["official_code"]
        course["schedule_type"] = "dates"
        # The detail sheet's room wins, unless it is the grid's room spelled
        # another way ("Amphi East 150" vs "Amphi East-150"): then the grid's
        # spelling stays, so every course in that room reads the same.
        if not (d["venue"] and match_key(d["venue"]) == match_key(course.get("venue", ""))):
            course["venue"] = d["venue"] or course.get("venue", "")
        course["sections"] = {
            "A": [{"date": s["date"],
                   "day": date.fromisoformat(s["date"]).isoweekday(),
                   "start": s["start"], "end": s["end"]} for s in d["sessions"]]
        }
        matched.append((course["code"], d["official_code"], len(d["sessions"])))

    courses = []
    for c in by_name.values():
        c["sections"] = {
            k: sorted(v, key=lambda m: (m.get("date", ""), m.get("day", 0), m["start"]))
            for k, v in sorted(dict(c["sections"]).items())
        }
        courses.append(c)

    return ({"term": term_label, "slots": list(SLOT_END.keys()),
             "calendar": calendar,
             "courses": sorted(courses, key=lambda c: c["name"].lower())},
            matched)


# ---------------------------------------------------------------- faculty

def _fac_bigrams(s: str):
    return {s[i:i + 2] for i in range(len(s) - 1)}


def _fac_similarity(a: str, b: str) -> float:
    A, B = _fac_bigrams(a), _fac_bigrams(b)
    if not A or not B:
        return 1.0 if a == b else 0.0
    return 2 * len(A & B) / (len(A) + len(B))


def _fac_normalise_name(name: str) -> str:
    name = re.sub(r"\(.*?\)", "", name)
    name = re.sub(
        r"\b(Pre[- ]?Mid Term|Post[- ]?Mid Term|New Course|Credit Change|"
        r"Rename|\d(?:st|nd|rd|th) Offering|\d+ Sections?)\b",
        "", name, flags=re.I,
    )
    return re.sub(r"[^a-z0-9\s]", " ", name.lower()).strip()
    

def attach_faculty(catalogue, faculty_path):
    """Attach instructor name/role/email onto each catalogue course.

    Matched by official course code first (dated block courses already
    carry this exactly), falling back to fuzzy name matching for the
    ordinary weekly-grid courses, whose auto-derived codes don't correspond
    to the institute's official ones at all.
    """
    try:
        with open(faculty_path, encoding="utf-8") as fh:
            faculty_courses = json.load(fh)
    except FileNotFoundError:
        return [], []

    by_code = {f["official_code"]: f for f in faculty_courses if f.get("official_code")}
    fac_norm = [(f, _fac_normalise_name(f["name"])) for f in faculty_courses]

    unmatched_catalogue = []
    used_faculty_names = set()

    for course in catalogue["courses"]:
        hit = None
        if course.get("official_code") and course["official_code"] in by_code:
            hit = by_code[course["official_code"]]
        else:
            target = _fac_normalise_name(course["name"])
            best, best_score = None, 0.0
            for f, fname in fac_norm:
                score = _fac_similarity(target, fname)
                if fname.startswith(target[:20]) or target.startswith(fname[:20]):
                    score = max(score, 0.9)
                if score > best_score:
                    best, best_score = f, score
            if best_score >= 0.82:
                hit = best

        if hit:
            course["instructors"] = [
                {"name": i["name"], "role": i["role"], "email": i["email"]}
                for i in hit["instructors"]
            ]
            used_faculty_names.add(hit["name"])
        else:
            course["instructors"] = []
            unmatched_catalogue.append(course["name"])

    unmatched_faculty = [
        f["name"] for f in faculty_courses if f["name"] not in used_faculty_names
    ]
    return unmatched_catalogue, unmatched_faculty


# ---------------------------------------------------------------- overrides

def apply_overrides(catalogue, overrides_path):
    try:
        with open(overrides_path, encoding="utf-8") as fh:
            spec = json.load(fh)
    except FileNotFoundError:
        return []

    by_code = {c["code"]: c for c in catalogue["courses"]}
    by_name = {c["name"].lower(): c for c in catalogue["courses"]}
    applied = []

    def resolve(ov):
        """Codes are derived from the sheet, so a name is the more durable
        way for an override to point at a course."""
        if ov.get("code") and ov["code"] in by_code:
            return by_code[ov["code"]]
        want = norm(ov.get("name", "")).lower()
        if want:
            if want in by_name:
                return by_name[want]
            for name, c in by_name.items():
                if name.startswith(want[:28]) or want.startswith(name[:28]):
                    return c
        return None

    for ov in spec.get("overrides", []):
        op = ov["op"]

        if op == "add_course":
            sp = ov["to"]
            if sp["code"] in by_code:
                applied.append(f"{sp['code']}: already present")
                continue
            credits = float(sp.get("credits", 3.0))
            rules = dict(CREDIT_RULES[credits])
            # A scratch course for alert testing isn't a real 20-class course.
            for k in ("total_classes", "min_pct"):
                if k in sp:
                    rules[k] = sp[k]
            course = {
                "code": sp["code"], "name": sp["name"],
                "phase": sp.get("phase", "full"), "credits": credits,
                **rules, "venue": sp.get("venue", ""),
                "schedule_type": sp.get("schedule_type", "weekly"),
                "sections": {
                    letter: [
                        {
                            **({"date": m["date"],
                                "day": date.fromisoformat(m["date"]).isoweekday()}
                               if m.get("date") else {"day": m["day"]}),
                            "start": m["start"],
                            "end": m.get("end", SLOT_END.get(m["start"], m["start"])),
                            # Per-meeting phase: a course that runs the whole
                            # term but meets on different days before and
                            # after mid-terms tags each meeting individually,
                            # rather than the whole course being pre_mid or
                            # post_mid. Course-level "phase" stays 'full'.
                            **({"phase": m["phase"]} if m.get("phase") else {}),
                        }
                        for m in meetings
                    ]
                    for letter, meetings in sp["sections"].items()
                },
            }
            catalogue["courses"].append(course)
            by_code[sp["code"]] = course
            by_name[sp["name"].lower()] = course
            applied.append(f"{sp['code']}: {ov.get('note', 'added')}")
            continue

        if op == "break":
            # A calendar break, not a course, so it is matched by label. The
            # printed dates are checked like a venue's: a reissued Calendar
            # sheet that says something else is a question, not a thing to
            # overwrite.
            want, had = ov["to"], ov["from"]
            brk = next((b for b in catalogue["calendar"]["breaks"]
                        if b["label"] == ov["label"]), None)
            if brk is None:
                raise SystemExit(f"break override names {ov['label']!r}, "
                                 "which the calendar has no row for")
            now = {"from": brk["from"], "to": brk["to"]}
            if now == want:
                applied.append(f"break {ov['label']}: already applied")
                continue
            if now != had:
                raise SystemExit(
                    f"break override for {ov['label']!r} expects the sheet to say "
                    f"{had['from']}..{had['to']}, but it says {now['from']}..{now['to']}. "
                    "The calendar may have been reissued — recheck it.")
            brk.update(want)
            if ov.get("calendar_note"):
                brk["note"] = ov["calendar_note"]
            catalogue["calendar"]["breaks"].sort(key=lambda b: b["from"])
            applied.append(f"break {ov['label']}: {ov.get('note', 'dates')} "
                           f"({had['from']}..{had['to']} -> {want['from']}..{want['to']})")
            continue

        course = resolve(ov)
        if not course:
            raise SystemExit(
                "override targets a course that isn't in the sheet: "
                f"{ov.get('code') or ov.get('name')!r}"
            )
        letter = ov.get("section", "A")

        if op == "replace_schedule":
            # Wholesale replacement of one section's meetings — for when the
            # grid's pattern is wrong outright rather than off by one slot,
            # so patching meeting-by-meeting would be more fragile than just
            # stating the correct schedule directly.
            meetings_in = ov["to"]["meetings"]
            built = []
            for m in meetings_in:
                if m.get("date"):
                    built.append({
                        "date": m["date"],
                        "day": date.fromisoformat(m["date"]).isoweekday(),
                        "start": m["start"],
                        "end": m.get("end", SLOT_END.get(m["start"], m["start"])),
                    })
                else:
                    built.append({
                        "day": m["day"],
                        "start": m["start"],
                        "end": m.get("end", SLOT_END.get(m["start"], m["start"])),
                        **({"phase": m["phase"]} if m.get("phase") else {}),
                    })
            course["sections"][letter] = sorted(
                built, key=lambda x: (x.get("date", ""), x.get("day", 0), x["start"]))
            course["schedule_type"] = "dates" if any(m.get("date") for m in meetings_in) else "weekly"
            if "venue" in ov["to"]:
                course["venue"] = ov["to"]["venue"]
            applied.append(f"{course['code']}-{letter}: "
                           f"{ov.get('note', 'replace_schedule')} ({len(built)} meetings)")
            continue

        if op == "set_dates":
            sessions = ov["to"]["sessions"]
            course["schedule_type"] = "dates"
            course["sections"][letter] = [
                {"date": s["date"],
                 "day": date.fromisoformat(s["date"]).isoweekday(),
                 "start": s["start"],
                 "end": s.get("end", SLOT_END.get(s["start"], s["start"]))}
                for s in sorted(sessions, key=lambda x: (x["date"], x["start"]))
            ]
            applied.append(f"{course['code']}-{letter}: "
                           f"{ov.get('note', 'set_dates')} ({len(sessions)} sessions)")
            continue

        if op == "venue":
            want = ov["to"]["venue"]
            had = ov.get("from", {}).get("venue")
            if course["venue"] == want:
                applied.append(f"{course['code']}: venue already {want}")
                continue
            # Same discipline as the meeting overrides: an amendment that no
            # longer describes the sheet is a question, not something to apply
            # anyway. If the institute reissues the grid with a third room,
            # silently overwriting it would hide the change.
            if had is not None and course["venue"] != had:
                raise SystemExit(
                    f"venue override for {course['code']} expects the sheet to say "
                    f"{had!r}, but it says {course['venue']!r}. The grid may have "
                    "been reissued — recheck it before reapplying."
                )
            course["venue"] = want
            applied.append(
                f"{course['code']}: {ov.get('note', 'venue')} "
                f"({had or course['venue']} -> {want})")
            continue

        if op == "credits":
            credits = float(ov["to"]["credits"])
            course["credits"] = credits
            course.update(CREDIT_RULES[credits])
            applied.append(f"{course['code']}: {ov.get('note', 'credits')}")
            continue

        meetings = course["sections"].get(letter)
        if meetings is None:
            raise SystemExit(f"unknown section {course['code']}-{letter}")

        def find(target, required=True):
            for m in meetings:
                if m.get("day") == target.get("day") and m["start"] == target["start"]:
                    return m
            if not required:
                return None
            raise SystemExit(
                f"override for {course['code']}-{letter} expects a meeting on day "
                f"{target.get('day')} at {target['start']}, which no longer exists. "
                "The published grid may have changed — recheck it."
            )

        if op == "move":
            dest = {"day": ov["to"].get("day", ov["from"]["day"]), "start": ov["to"]["start"]}
            if find(ov["from"], required=False) is None and find(dest, required=False):
                applied.append(f"{course['code']}-{letter}: already applied")
                continue
            m = find(ov["from"])
            m["day"], m["start"] = dest["day"], dest["start"]
            m["end"] = SLOT_END.get(m["start"], m["start"])
        elif op == "remove":
            gone = find(ov["from"], required=False)
            if gone is None:
                applied.append(f"{course['code']}-{letter}: already applied")
                continue
            meetings.remove(gone)
        elif op == "add":
            start = ov["to"]["start"]
            slot = {"day": ov["to"]["day"], "start": start}
            if find(slot, required=False):
                applied.append(f"{course['code']}-{letter}: already applied")
                continue
            meetings.append({**slot, "end": SLOT_END.get(start, start)})
        else:
            raise SystemExit(f"unknown override op '{op}'")

        meetings.sort(key=lambda m: (m.get("date", ""), m.get("day", 0), m["start"]))
        applied.append(f"{course['code']}-{letter}: {ov.get('note', op)}")

    return applied


# ---------------------------------------------------------------- main

if __name__ == "__main__":
    src = sys.argv[1] if len(sys.argv) > 1 else "data/Class_Schedule_Term-V_AY-2026-27.xlsx"
    # A folder (the default) gets catalogue-pgp2-<year>-term-<n>.json, named
    # from the sheet's own heading — see catalogue_filename.
    dest = sys.argv[2] if len(sys.argv) > 2 else "src/data"
    overrides = sys.argv[3] if len(sys.argv) > 3 else "data/overrides.json"
    faculty = sys.argv[4] if len(sys.argv) > 4 else "data/faculty.json"
    # The batch this grid belongs to, by graduating year. Second years now;
    # bump it when the sheet you are building is for a different batch.
    cohort = int(sys.argv[5]) if len(sys.argv) > 5 else 2027

    if os.path.exists(src):
        catalogue, matched = build(src)
        dest = resolve_dest(dest, catalogue["term"], cohort)
        source_note = f"built from {src}"
    elif os.path.isdir(dest):
        # No sheet to read the term from: reapply over this batch's one file.
        import glob
        found = glob.glob(os.path.join(dest, f"catalogue-pgp*-{cohort}-term-*.json"))
        if len(found) != 1:
            raise SystemExit(f"{src} doesn't exist, and {dest} holds {len(found)} "
                             f"catalogues for {cohort} — name the one to reapply over")
        dest = found[0]
        with open(dest, encoding="utf-8") as fh:
            catalogue = json.load(fh)
        matched = []
        source_note = f"reapplied over existing {dest}"
    elif os.path.exists(dest):
        # Reapplying an amendment or a faculty match doesn't need the source
        # spreadsheet — the last build is already canonical, and both
        # overrides and faculty attachment are declarative.
        with open(dest, encoding="utf-8") as fh:
            catalogue = json.load(fh)
        matched = []
        source_note = f"reapplied over existing {dest}"
    else:
        raise SystemExit(f"neither {src} nor {dest} exists — nothing to build from")

    applied = apply_overrides(catalogue, overrides)
    unmatched_cat, unmatched_fac = attach_faculty(catalogue, faculty)

    # Who this schedule is for, and how it is picked. Both are read by the app:
    # a student is served the catalogue published for their graduating year,
    # and "electives" is what makes it show the course search rather than the
    # section picker the first-year curriculum uses.
    #
    # Stamped here rather than parsed from the sheet, which never says either.
    catalogue["cohort_year"] = cohort
    catalogue["kind"] = "electives"

    with open(dest, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(catalogue, fh, indent=2, ensure_ascii=False)

    weekly = [c for c in catalogue["courses"] if c["schedule_type"] == "weekly"]
    dated = [c for c in catalogue["courses"] if c["schedule_type"] == "dates"]
    meetings = sum(len(v) for c in catalogue["courses"] for v in c["sections"].values())
    print(f"{len(catalogue['courses'])} courses "
          f"({len(weekly)} weekly, {len(dated)} fixed-date), "
          f"{meetings} meetings -> {dest} ({source_note})")

    cal = catalogue["calendar"]
    print(f"\nterm {cal['term_start']} .. {cal['term_end']}  "
          f"(pre-mid ends {cal['pre_mid_end']}, post-mid starts {cal['post_mid_start']})")
    for b in cal["breaks"]:
        print(f"  no class  {b['from']} .. {b['to']}  {b['label']}")

    if matched:
        print("\nfixed-date courses:")
        for code, official, n in matched:
            print(f"  {code:<8} {official:<12} {n} sessions")

    if applied:
        print("\noverrides:")
        for a in applied:
            print("  ", a)

    with_faculty = sum(1 for c in catalogue["courses"] if c.get("instructors"))
    print(f"\nfaculty: {with_faculty}/{len(catalogue['courses'])} courses matched to an instructor")
    if unmatched_cat:
        print(f"  catalogue courses with no faculty match ({len(unmatched_cat)}):")
        for name in unmatched_cat:
            print(f"    {name}")
    if unmatched_fac:
        print(f"  faculty-list courses not offered on the current grid ({len(unmatched_fac)}):")
        for name in unmatched_fac:
            print(f"    {name}")

    # A session count that doesn't match the credit rule is the likeliest
    # source of a wrong attendance budget, so say so loudly.
    for c in catalogue["courses"]:
        if c["schedule_type"] != "dates":
            continue
        for letter, ms in c["sections"].items():
            if len(ms) != c["total_classes"]:
                print(f"\n  ! {c['code']}-{letter}: {len(ms)} sessions vs "
                      f"total_classes {c['total_classes']}")

    # ------------------------------------------------------------ repair SQL
    #
    # supabase/repair-stale-classes.sql carries a copy of the catalogue inline,
    # so it goes stale the moment this file is rebuilt — and a stale repair is
    # worse than none, because running it would quietly write the *previous*
    # catalogue's phases and venues over rows this one just corrected.
    #
    # Regenerating it here means the two cannot drift and there is no second
    # command to remember. A failure is fatal rather than a warning: a
    # catalogue whose repair SQL silently didn't regenerate is precisely the
    # mismatch this exists to prevent.
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    repair_script = os.path.join(repo_root, "scripts", "build_repair_sql.py")
    repair_out = os.path.join(repo_root, "supabase", "repair-stale-classes.sql")

    if not os.path.exists(repair_script):
        # A checkout without the generator should still be able to build a
        # catalogue; it just has to be told the repair SQL is now behind.
        print(f"\nnote: {repair_script} is missing, so "
              f"supabase/repair-stale-classes.sql was NOT regenerated and is "
              f"now out of date with {dest}.")
    else:
        import subprocess
        result = subprocess.run(
            [sys.executable, repair_script, dest, repair_out],
            capture_output=True, text=True,
        )
        if result.returncode != 0:
            print("\n! the repair SQL could not be regenerated, so "
                  f"supabase/repair-stale-classes.sql is now out of date with {dest}:")
            print((result.stderr or result.stdout or "").strip())
            raise SystemExit(1)
        print("\n" + (result.stdout or "").strip())