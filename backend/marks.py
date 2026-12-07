"""Course marks and "what changed" — the same rules as src/teachassist.ts and src/notifications.ts."""
import hashlib

TERM = ("K", "T", "C", "A", "O")


def percent(mark):
    return None if mark.get("get") is None or not mark.get("total") else mark["get"] / mark["total"] * 100


def category_average(course, category):
    earned = possible = 0.0
    for assignment in course.get("assignments") or []:
        for m in assignment["marks"]:
            if m["category"] != category or m.get("get") is None or not m.get("total") or (m.get("weight") or 0) <= 0:
                continue
            earned += m["get"] / m["total"] * m["weight"]
            possible += m["weight"]
    return earned / possible * 100 if possible else None


def category_mark(course, weight):
    if not course.get("assignments"):
        return weight.get("achievement")
    if course.get("format") == "expectations":
        achievement = weight.get("achievement")
        return achievement if achievement is not None else category_average(course, weight["category"])
    return category_average(course, weight["category"])


def calculated_mark(course):
    weights = course.get("weights")
    if not weights or not course.get("assignments"):
        return None
    total = summed = 0.0
    for w in weights:
        if w["category"] not in TERM or not w.get("weight"):
            continue
        average = category_mark(course, w)
        if average is None:
            continue
        summed += average * w["weight"]
        total += w["weight"]
    term = summed / total if total else None
    final = category_average(course, "F")
    share = next((w.get("courseWeight") for w in weights if w["category"] == "F"), None)
    share = 30 if share is None else share
    if final is None:
        return term
    if term is None:
        return final
    return term * (1 - share / 100) + final * (share / 100)


def display_mark(course):
    calculated = None if course.get("dropped") else calculated_mark(course)
    for value in (calculated, course.get("mark"), course.get("final"), course.get("midterm")):
        if value is not None:
            return value
    return None


def _assignment_percent(marks):
    got = total = 0.0
    for m in marks:
        if m.get("get") is None or not m.get("total"):
            continue
        got += m["get"]
        total += m["total"]
    return got / total * 100 if total else None


def _is_marked(assignment):
    return any(percent(m) is not None for m in assignment["marks"])


def _short(n):
    return f"{round(n * 10) / 10:g}%"


def diff_reports(before, after):
    """Events for newly marked assignments and course mark changes: one per course.

    Each event: kind ("marks" when there's a new mark, else "average"), course code, title, body, and a key that is the
    same for the same change, so a change is only ever sent once.
    """
    events = []
    old = {course["code"]: course for course in before.get("courses", [])}
    for course in after.get("courses", []):
        prev = old.get(course["code"])
        if course.get("dropped") or not prev:
            continue  # A new course appearing isn't a mark.
        was_marked = {a["name"] for a in prev.get("assignments") or [] if _is_marked(a)}
        fresh = [a for a in course.get("assignments") or [] if _is_marked(a) and a["name"] not in was_marked]

        old_mark, new_mark = display_mark(prev), display_mark(course)
        change = new_mark - old_mark if old_mark is not None and new_mark is not None and abs(new_mark - old_mark) >= 0.05 else None
        posted = old_mark is None and new_mark is not None
        if not fresh and change is None and not posted:
            continue

        parts = []
        for a in fresh[:3]:
            p = _assignment_percent(a["marks"])
            parts.append(a["name"] if p is None else f"{a['name']} {_short(p)}")
        if len(fresh) > 3:
            parts.append(f"+{len(fresh) - 3} more")
        if new_mark is not None:
            parts.append(f"course {old_mark:.1f}% → {new_mark:.1f}%" if change is not None else f"course {new_mark:.1f}%")

        name = course.get("name") or course["code"]
        if len(fresh) == 1:
            title = f"New mark: {fresh[0]['name']}"
        elif fresh:
            title = f"{len(fresh)} new marks"
        else:
            title = "Your mark is posted" if posted else "Your mark changed"

        what = "|".join(sorted(a["name"] for a in fresh)) if fresh else f"{new_mark:.1f}"
        key = f"{course['code']}:{'new' if fresh else 'mark'}:{hashlib.sha256(what.encode()).hexdigest()[:16]}"
        events.append(dict(kind="marks" if fresh else "average", course=course["code"],
                           title=f"{title} · {name}", body=" · ".join(parts), key=key))
    return events
