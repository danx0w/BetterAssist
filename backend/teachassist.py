"""Logs into YRDSB TeachAssist (ta.yrdsb.ca) for a student and reads their courses and marks out of the HTML pages.

TeachAssist has no official API, so this follows the same pages a browser would. The output matches the web app's
types in server/types.ts. Credentials are only sent to ta.yrdsb.ca: never logged or returned.
"""
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import urljoin, urlsplit

import requests
from bs4 import BeautifulSoup

BASE = "https://ta.yrdsb.ca/live/"
LOGIN_URL = BASE + "index.php"
STUDENTS_URL = BASE + "students/"
TIMEOUT = 15
HOST = "ta.yrdsb.ca"

# TeachAssist colours each mark category's cells.
COLOR_TO_CATEGORY = {"ffffaa": "K", "c0fea4": "T", "afafff": "C", "ffd490": "A", "eeeeee": "O", "dedede": "F", "cccccc": "F"}


class TeachAssistError(Exception):
    def __init__(self, message, status):
        super().__init__(message)
        self.status = status


def is_teachassist(url):
    parts = urlsplit(url)
    return parts.scheme == "https" and parts.hostname == HOST


# ------------------------------------------------------------------ http

def request(url, session, method="GET", data=None):
    """Fetch a page, following redirects by hand so every hop stays on ta.yrdsb.ca (cookies live in `session`)."""
    current = url
    for _ in range(8):
        if not is_teachassist(current):
            raise TeachAssistError("TeachAssist sent us somewhere unexpected.", 502)
        try:
            response = session.request(method, current, data=data, timeout=TIMEOUT, allow_redirects=False,
                                        headers={"User-Agent": "Mozilla/5.0 (compatible; BetterAssist)",
                                                 "Accept": "text/html,application/xhtml+xml"})
        except requests.RequestException:
            raise TeachAssistError("Could not reach TeachAssist. Check your connection and try again.", 502) from None
        location = response.headers.get("Location")
        if 300 <= response.status_code < 400 and location:
            current, method, data = urljoin(current, location), "GET", None
            continue
        if not response.ok:
            raise TeachAssistError(f"TeachAssist returned an error ({response.status_code}). Try again later.", 502)
        if not response.encoding or "charset" not in response.headers.get("Content-Type", "").lower():
            response.encoding = "utf-8"
        return response.text, current
    raise TeachAssistError("TeachAssist redirected too many times.", 502)


def new_session():
    session = requests.Session()
    session.trust_env = False  # No proxies or .netrc: talk to TeachAssist directly.
    return session


# --------------------------------------------------------------- helpers

def clean(text):
    return re.sub(r"\s+", " ", (text or "").replace("&nbsp;", " ").replace(" ", " ")).strip()


def num(text):
    if text is None:
        return None
    match = re.match(r"\s*[-+]?(\d+\.?\d*|\.\d+)", text)
    return float(match.group(0)) if match else None


def color(el):
    return (el.get("bgcolor") or "").replace("#", "").lower()


def text_of(el):
    return el.get_text() if el is not None else ""


def rows_of(table):
    """Direct <tr> children of a table (skipping rows of nested tables)."""
    rows = []
    for child in table.find_all(recursive=False):
        if child.name == "tr":
            rows.append(child)
        elif child.name in ("tbody", "thead", "tfoot"):
            rows.extend(c for c in child.find_all(recursive=False) if c.name == "tr")
    return rows


def cells_of(row):
    return [c for c in row.find_all(recursive=False) if c.name in ("td", "th")]


def soup(html):
    doc = BeautifulSoup(html, "html.parser")
    for br in doc.find_all("br"):  # A line break separates words ("English<br>Block: P2").
        br.replace_with("\n")
    return doc


def clean_num(value):
    """Whole numbers as ints so the JSON matches what JavaScript would send (90, not 90.0)."""
    return int(value) if isinstance(value, float) and value.is_integer() else value


# ------------------------------------------------------------ login page

def is_reports_page(html):
    title = soup(html).find("title")
    return bool(re.search(r"student reports", clean(text_of(title)), re.I))


def login(username, password, session):
    html, url = request(LOGIN_URL, session, "POST", {"username": username, "password": password, "subject_id": "0", "submit": "Login"})
    if is_reports_page(html):
        return html
    if re.search(r"access denied", clean(soup(html).get_text()), re.I):
        raise TeachAssistError("TeachAssist denied access to this account.", 403)
    raise TeachAssistError("Your student number or password is incorrect.", 401)


# ------------------------------------------------------ course list page

def _search(pattern, text, group=1, flags=re.I):
    match = re.search(pattern, text, flags)
    return match.group(group) if match else None


def parse_course_rows(html):
    """Course rows plus the link to each course's report (kept server-side only)."""
    table = next((t for t in soup(html).find_all("table") if t.get("width") == "85%"), None)
    if table is None:
        raise TeachAssistError("Could not read your course list from TeachAssist.", 502)

    rows = []
    for row in rows_of(table):
        cells = cells_of(row)
        if len(cells) < 3 or row.find("th"):
            continue
        info = clean(text_of(cells[0]))
        if not info or re.search(r"course name", info, re.I):
            continue
        dates = clean(text_of(cells[1]))
        mark_cell = cells[2]
        mark_text = clean(text_of(mark_cell))
        link = next((a for a in mark_cell.find_all("a") if "subject_id=" in (a.get("href") or "")), None)
        href = (link.get("href") if link else "") or ""
        found = re.findall(r"\d{4}-\d{2}-\d{2}", dates)

        mark = num(_search(r"current mark\s*=\s*([\d.]+)\s*%", mark_text))
        midterm = num(_search(r"midterm mark\s*:?\s*([\d.]+)\s*%", mark_text))
        final = num(_search(r"final mark\s*:?\s*([\d.]+)\s*%", mark_text))
        name = _search(r"^[^:]*:\s*(?!\s|Block:)(.+?)(?:\s+Block:|\s+rm\.|$)", info)

        rows.append((href, {
            "id": _search(r"subject_id=(\d+)", href),
            "code": _search(r"[A-Z0-9.]{5,6}-\d{2}", info, 0, 0) or info.split(":")[0].strip(),
            "name": name.strip() if name else "",
            "block": _search(r"Block:\s*(\S+)", info) or "",
            "room": (_search(r"rm\.\s*(.+)$", info) or "").strip(),
            "start": found[0] if len(found) > 0 else None,
            "end": found[1] if len(found) > 1 else None,
            "dropped": bool(re.search(r"dropped", dates, re.I)),
            "mark": clean_num(mark),
            "midterm": clean_num(midterm),
            "final": clean_num(final),
            "markNote": mark_text if mark is None and midterm is None and final is None else "",
            "assignments": None,
            "weights": None,
        }))
    return rows


def parse_course_list(html):
    return [course for _, course in parse_course_rows(html)]


# --------------------------------------------------- course report page

def parse_mark(category, text):
    t = clean(text)
    if not t or re.fullmatch(r"no mark", t, re.I):
        return None
    match = re.search(r"([\d.]*)\s*/\s*([\d.]+)", t)
    if not match:
        return None
    total = num(match.group(2))
    if total is None:
        return None
    if re.search(r"no weight", t, re.I):
        weight = 0
    else:
        weight = num(_search(r"weight\s*=\s*([\d.]+)", t))
        weight = 1 if weight is None else weight
    return {"category": category, "get": clean_num(num(match.group(1) or None)), "total": clean_num(total), "weight": clean_num(weight)}


def table_after_heading(html, heading):
    """The first table after an <h2> heading, or None if the heading isn't there."""
    match = re.search(heading, html)
    if not match:
        return None
    start = html.find("<table", match.start())
    end = html.find("</table>", start)
    if start < 0 or end < 0:
        return None
    return soup(html[start:end + len("</table>")]).find("table")


def parse_expectation_report(html):
    """Newer TeachAssist courses ("Overall Expectation" reports, viewReportOE.php).

    One row per task and expectation: Task | Expectation | Mark | / Out of | Weight | Feedback.
    A task assessed on several expectations has several rows with the same name.
    """
    table = table_after_heading(html, re.compile(r"<h2[^>]*>\s*Assessment Tasks\s*</h2>", re.I))
    if table is None:
        return None

    by_name = {}
    for row in rows_of(table):
        cells = cells_of(row)
        if len(cells) < 5 or row.find("th"):
            continue
        name_cell, exp_cell, mark_cell, out_of_cell, weight_cell = cells[:5]
        feedback_cell = cells[5] if len(cells) > 5 else None
        name = clean(text_of(name_cell))
        if not name:
            continue
        total = num(_search(r"([\d.]+)", clean(text_of(out_of_cell))))
        if not total:
            continue
        task = by_name.setdefault(name, {"name": name, "feedback": "", "marks": []})
        mark = {
            "category": "O",
            "get": clean_num(num(_search(r"([\d.]+)", clean(text_of(mark_cell))))),
            "total": clean_num(total),
            "weight": clean_num(num(_search(r"([\d.]+)", clean(text_of(weight_cell)))) or 0),
        }
        expectation = re.sub(r"\.$", "", clean(text_of(exp_cell)))
        if expectation:
            mark["expectation"] = expectation
        task["marks"].append(mark)
        feedback = clean(text_of(feedback_cell)) if feedback_cell is not None else ""
        if feedback and feedback not in task["feedback"]:
            task["feedback"] = f"{task['feedback']} {feedback}" if task["feedback"] else feedback

    # "Term Work {65} = 87.4%": the term mark and the term's share of the course.
    term = re.search(r"Term Work\s*\{\s*([\d.]+)\s*\}\s*=\s*([\d.]+)\s*%", clean(soup(html).get_text()), re.I)
    term_share = num(term.group(1)) if term else None
    term_share = 70 if term_share is None else term_share
    weights = [
        {"category": "O", "weight": 100, "courseWeight": clean_num(term_share), "achievement": clean_num(num(term.group(2)) if term else None)},
        {"category": "F", "weight": None, "courseWeight": clean_num(round((100 - term_share) * 10) / 10), "achievement": None},
    ]

    assignments, seen = [], {}
    for task in by_name.values():
        seen[task["name"]] = seen.get(task["name"], 0) + 1
        count = seen[task["name"]]
        assignments.append({**task, "name": f"{task['name']} ({count})"} if count > 1 else task)
    return {"assignments": assignments, "weights": weights, "format": "expectations"}


def parse_course_report(html):
    tables = soup(html).find_all("table")

    # Assignments: the big bordered table whose name cells span two rows (mark row + feedback row).
    eval_table = next((t for t in tables if t.get("border") == "1" and t.get("cellpadding") == "3" and t.get("width") == "100%"
                       and t.find("td", attrs={"rowspan": "2"})), None)

    assignments, seen = [], {}
    if eval_table is not None:
        rows = rows_of(eval_table)
        for i, row in enumerate(rows):
            cells = cells_of(row)
            name_cell = next((c for c in cells if c.get("rowspan") == "2"), None)
            if name_cell is None:
                continue
            name = clean(text_of(name_cell)) or "Untitled"
            seen[name] = seen.get(name, 0) + 1
            if seen[name] > 1:
                name = f"{name} ({seen[name]})"

            marks = []
            for cell in cells:
                category = COLOR_TO_CATEGORY.get(color(cell))
                if not category:
                    continue
                # A category cell holds a small table with one row per mark.
                inner = cell.find_all("tr")
                for part in ([text_of(r) for r in inner] if inner else [text_of(cell)]):
                    mark = parse_mark(category, part)
                    if mark:
                        marks.append(mark)

            following = rows[i + 1] if i + 1 < len(rows) else None
            feedback = ""
            if following is not None and not any(c.get("rowspan") == "2" for c in cells_of(following)):
                feedback = re.sub(r"^feedback:\s*", "", clean(text_of(following)), flags=re.I)
            assignments.append({"name": name, "feedback": feedback, "marks": marks})

    # Category weighting table (rows coloured like the categories).
    weights = []
    weight_table = next((t for t in tables if t.get("cellpadding") == "3" and t.get("border") == "1" and t is not eval_table
                         and any(COLOR_TO_CATEGORY.get(color(r)) for r in rows_of(t))), None)
    if weight_table is not None:
        for row in rows_of(weight_table):
            category = COLOR_TO_CATEGORY.get(color(row))
            if not category or any(w["category"] == category for w in weights):
                continue
            values = [clean_num(num(_search(r"([\d.]+)\s*%", clean(text_of(c))))) for c in cells_of(row)[1:]]
            # Normal rows: W, CW, SA. The Final row only has CW, SA.
            if len(values) >= 3:
                weight, course_weight, achievement = values[:3]
            else:
                weight, course_weight, achievement = None, values[0] if values else None, values[1] if len(values) > 1 else None
            weights.append({"category": category, "weight": weight, "courseWeight": course_weight, "achievement": achievement})

    if not assignments:
        newer = parse_expectation_report(html)
        if newer:
            return newer
    return {"assignments": assignments, "weights": weights, "format": "categories"}


# ---------------------------------------------------------------- public

def _load_detail(course, href, session):
    url = urljoin(STUDENTS_URL, href)
    if not href or not is_teachassist(url):
        return
    try:
        detail = parse_course_report(request(url, session)[0])
        # Newer courses leave viewReport.php empty and keep their tasks on viewReportOE.php.
        parts = urlsplit(url)
        if not detail["assignments"] and re.search(r"/viewReport\.php$", parts.path, re.I):
            oe = parts._replace(path=re.sub(r"viewReport\.php$", "viewReportOE.php", parts.path, flags=re.I)).geturl()
            newer = parse_expectation_report(request(oe, session)[0])
            if newer:
                detail = newer
        course["assignments"], course["weights"], course["format"] = detail["assignments"], detail["weights"], detail["format"]
    except Exception:  # Keep the course with its overall mark even if its report can't be read.
        pass


def get_report(username, password):
    session = new_session()
    rows = parse_course_rows(login(username, password, session))
    # Course reports load in parallel, like the browser version (a requests.Session is safe for this use).
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda row: _load_detail(row[1], row[0], session), rows))
    fetched = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    return {"fetchedAt": fetched, "courses": [course for _, course in rows]}
