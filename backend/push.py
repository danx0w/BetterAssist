"""Phone notifications (Web Push) for better assist installed on a home screen.

A phone turns notifications on with its TeachAssist login. The login is checked once, then kept on the Pi only,
encrypted (Fernet, key file beside the database, mode 600), and deleted when the last phone for that student turns
notifications off. A background watcher signs in to TeachAssist about every 30 minutes during the day (every 3 hours
overnight) and sends:
  marks   – a teacher posted a new mark (or marked an assignment that was blank)
  average – a course mark changed without a new mark (e.g. a mark was edited, or the final was posted)
Each event is sent once. Nothing is sent for marks that were already there when notifications were turned on.

Ad-hoc message to every phone:  .venv/bin/python push.py send "hi"
"""
import hashlib
import json
import sqlite3
import sys
import threading
import time
from contextlib import closing, contextmanager
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid, b64urlencode
from pywebpush import WebPushException, webpush

import marks
import teachassist

HERE = Path(__file__).resolve().parent
DB_PATH = HERE / ".push.sqlite3"
KEY_PATH = HERE / ".push-vapid.json"
SECRET_PATH = HERE / ".ta-secret.key"
KINDS = ("marks", "average")
PUSH_HOSTS = ("web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com", ".notify.windows.com")
TORONTO = ZoneInfo("America/Toronto")
_lock = threading.Lock()


# ------------------------------------------------------------- storage

@contextmanager
def db():
    """One connection: committed when the block ends without an error, and always closed."""
    with closing(sqlite3.connect(DB_PATH, timeout=10)) as connection, connection:
        DB_PATH.chmod(0o600)  # Holds the encrypted logins and phone addresses: this user only.
        connection.executescript(SCHEMA)
        yield connection


SCHEMA = """
    CREATE TABLE IF NOT EXISTS subs (endpoint TEXT PRIMARY KEY, info TEXT, student TEXT, kinds TEXT, ignore TEXT,
                                     origin TEXT, created REAL);
    CREATE TABLE IF NOT EXISTS accounts (student TEXT PRIMARY KEY, login BLOB, checked REAL, status TEXT);
    CREATE TABLE IF NOT EXISTS sent (key TEXT PRIMARY KEY, at REAL);
    CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value BLOB);"""


def _private_file(path, make):
    """A secret file made once, readable by this user only."""
    with _lock:
        if not path.exists():
            path.write_bytes(make())
            path.chmod(0o600)
        return path.read_bytes()


def vapid():
    """The push signing key, made once and kept beside the database."""
    def make():
        key = Vapid()
        key.generate_keys()
        return json.dumps({"private": key.private_pem().decode()}).encode()
    return Vapid.from_pem(json.loads(_private_file(KEY_PATH, make))["private"].encode())


def fernet():
    return Fernet(_private_file(SECRET_PATH, Fernet.generate_key))


def seal(value):
    return fernet().encrypt(json.dumps(value).encode())


def unseal(blob):
    try:
        return json.loads(fernet().decrypt(blob))
    except (InvalidToken, TypeError, ValueError):
        return None


def student_id(username):
    """Subscriptions are filed under a hash, so the student number isn't stored in the clear."""
    return hashlib.sha256(f"better-assist:{username.strip()}".encode()).hexdigest()


def public_key():
    raw = vapid().public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return b64urlencode(raw)


def known_push_host(endpoint):
    from urllib.parse import urlsplit
    parts = urlsplit(endpoint or "")
    host = parts.hostname or ""
    return parts.scheme == "https" and any(host == h or (h.startswith(".") and host.endswith(h)) for h in PUSH_HOSTS)


# ------------------------------------------------------- subscriptions

def subscribe(info, username, password, kinds, ignore, origin, report):
    """Save this phone's subscription and the (already checked) login. `report` primes the snapshot: no backlog."""
    student = student_id(username)
    kinds = [kind for kind in kinds if kind in KINDS]
    ignore = [code for code in ignore if isinstance(code, str)][:200]
    with db() as connection:
        connection.execute("INSERT OR REPLACE INTO subs VALUES (?,?,?,?,?,?,?)",
                           (info["endpoint"], json.dumps(info), student, json.dumps(kinds), json.dumps(ignore), origin, time.time()))
        connection.execute("INSERT OR REPLACE INTO accounts VALUES (?,?,?,?)",
                           (student, seal({"username": username.strip(), "password": password}), time.time(), "ok"))
        if not _state(connection, f"report:{student}"):
            _state(connection, f"report:{student}", seal(report))


def update_settings(endpoint, kinds, ignore):
    """Which alerts this phone wants and which courses it hid; no sign-in needed."""
    with db() as connection:
        connection.execute("UPDATE subs SET kinds = ?, ignore = ? WHERE endpoint = ?",
                           (json.dumps([k for k in kinds if k in KINDS]),
                            json.dumps([c for c in ignore if isinstance(c, str)][:200]), endpoint))


def unsubscribe(endpoint):
    """Remove this phone. When no phone is left for that student, their login and saved marks are deleted too."""
    with db() as connection:
        row = connection.execute("SELECT student FROM subs WHERE endpoint = ?", (endpoint,)).fetchone()
        connection.execute("DELETE FROM subs WHERE endpoint = ?", (endpoint,))
        if row and not connection.execute("SELECT 1 FROM subs WHERE student = ?", (row[0],)).fetchone():
            connection.execute("DELETE FROM accounts WHERE student = ?", (row[0],))
            connection.execute("DELETE FROM state WHERE key = ?", (f"report:{row[0]}",))


def subscription(endpoint):
    with db() as connection:
        row = connection.execute("SELECT s.kinds, s.ignore, a.status, a.checked FROM subs s LEFT JOIN accounts a USING (student) "
                                 "WHERE s.endpoint = ?", (endpoint,)).fetchone()
    return row and dict(kinds=json.loads(row[0]), ignore=json.loads(row[1]), status=row[2] or "ok", checked=row[3])


# ------------------------------------------------------------- sending

def _send(endpoint, info, origin, message):
    try:
        webpush(subscription_info=json.loads(info), data=json.dumps(message), vapid_private_key=vapid(),
                vapid_claims={"sub": origin}, ttl=3600, timeout=10)
        return True
    except WebPushException as error:
        if error.response is not None and error.response.status_code in (404, 410):  # The phone turned them off.
            unsubscribe(endpoint)
        return False


def send_test(endpoint):
    with db() as connection:
        row = connection.execute("SELECT info, origin FROM subs WHERE endpoint = ?", (endpoint,)).fetchone()
    return bool(row) and _send(endpoint, row[0], row[1], dict(title="Notifications are on", body="You'll hear about new marks here.",
                                                            url="/", tag=f"test-{time.time()}"))


def send_all(title, body):
    """An ad-hoc message to every phone (a new tag each time so it doesn't replace the last one)."""
    with db() as connection:
        rows = connection.execute("SELECT endpoint, info, origin FROM subs").fetchall()
    message = dict(title=title, body=body, url="/", tag=f"note-{time.time()}")
    return sum(_send(endpoint, info, origin, message) for endpoint, info, origin in rows), len(rows)


def notify(student, kind, course_code, title, body, key):
    """Send to every phone of this student that wants this kind and hasn't hidden the course. `key` makes it once-only."""
    with db() as connection:
        if connection.execute("SELECT 1 FROM sent WHERE key = ?", (key,)).fetchone():
            return
        connection.execute("INSERT INTO sent VALUES (?, ?)", (key, time.time()))
        rows = connection.execute("SELECT endpoint, info, origin, kinds, ignore FROM subs WHERE student = ?", (student,)).fetchall()
    message = dict(title=title, body=body, url="/", tag=key[:120])
    for endpoint, info, origin, kinds, ignore in rows:
        if kind in json.loads(kinds) and course_code not in json.loads(ignore):
            _send(endpoint, info, origin, message)


def _state(connection, key, value=None):
    if value is None:
        row = connection.execute("SELECT value FROM state WHERE key = ?", (key,)).fetchone()
        return row and row[0]
    connection.execute("INSERT OR REPLACE INTO state VALUES (?, ?)", (key, value))


# ------------------------------------------------------------- watching

def interval(now=None):
    """30 minutes from 6 am to 11 pm Toronto time, 3 hours overnight."""
    hour = (now or datetime.now(TORONTO)).astimezone(TORONTO).hour
    return 30 * 60 if 6 <= hour < 23 else 3 * 3600


def check_student(student, log=print):
    with db() as connection:
        row = connection.execute("SELECT login FROM accounts WHERE student = ?", (student,)).fetchone()
        previous = unseal(_state(connection, f"report:{student}"))
    login = row and unseal(row[0])
    if not login:
        return
    try:
        report = teachassist.get_report(login["username"], login["password"])
    except teachassist.TeachAssistError as error:
        if error.status in (401, 403):  # Password changed: say so once, then stop until they turn it on again.
            with db() as connection:
                connection.execute("UPDATE accounts SET status = 'login', checked = ? WHERE student = ?", (time.time(), student))
            notify(student, "marks", "", "Sign in to better assist again",
                   "TeachAssist didn't accept your saved login, so mark alerts are paused. Open better assist and turn them on again.",
                   key=f"login:{student}:{int(time.time() // 86400)}")
        else:
            log(f"TeachAssist check failed ({error.status}); trying again next time.")
            with db() as connection:
                connection.execute("UPDATE accounts SET checked = ? WHERE student = ?", (time.time(), student))
        return

    events = marks.diff_reports(previous, report) if previous else []
    with db() as connection:
        _state(connection, f"report:{student}", seal(report))
        connection.execute("UPDATE accounts SET checked = ?, status = 'ok' WHERE student = ?", (time.time(), student))
    for event in events:
        notify(student, event["kind"], event["course"], event["title"], event["body"], key=f"{student[:16]}:{event['key']}")


def loop(log=print):
    while True:
        try:
            with db() as connection:
                due = connection.execute("SELECT student FROM accounts WHERE status = 'ok' AND (checked IS NULL OR checked < ?)",
                                         (time.time() - interval(),)).fetchall()
            for (student,) in due:
                try:
                    check_student(student, log)
                except Exception as error:  # One student's hiccup must not stop the others.
                    log(f"Push check error: {type(error).__name__}")
        except Exception as error:
            log(f"Push watcher error: {type(error).__name__}")
        time.sleep(60)


def start(log=print):
    threading.Thread(target=loop, args=(log,), name="push-watcher", daemon=True).start()


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "send":
        sent, total = send_all(" ".join(sys.argv[2:]), "")  # The message is the title (iPhone already shows the app name).
        print(f"Sent to {sent} of {total} device(s).")
    else:
        sys.exit('Usage: push.py send "message"')
