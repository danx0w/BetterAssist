"""Mark alerts, the saved login and the API's safety checks. No network: TeachAssist and push sending are faked."""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import marks  # noqa: E402
import push  # noqa: E402
import server  # noqa: E402
import teachassist  # noqa: E402

APPLE = "https://web.push.apple.com/QGabc123"
ORIGIN = "https://better-assist.example.ts.net"
HOST = "better-assist.example.ts.net"


def course(code="MHF4U1-01", got=8, name="Unit 1 Test"):
    return dict(code=code, name="Advanced Functions", dropped=False, mark=None, final=None, midterm=None, format="categories",
                weights=[dict(category="K", weight=100, courseWeight=70, achievement=None),
                         dict(category="F", weight=0, courseWeight=30, achievement=None)],
                assignments=[dict(name=name, feedback="", marks=[dict(category="K", get=got, total=10, weight=1)])])


def report(*courses):
    return dict(fetchedAt="2026-12-06T12:00:00.000Z", courses=list(courses))


class Marks(unittest.TestCase):
    def test_course_mark_from_assignments(self):
        self.assertAlmostEqual(marks.display_mark(course(got=8.5)), 85.0)

    def test_new_mark_event(self):
        after = report(course())
        after["courses"][0]["assignments"].append(dict(name="Quiz 2", feedback="", marks=[dict(category="K", get=9, total=10, weight=1)]))
        [event] = marks.diff_reports(report(course()), after)
        self.assertEqual(event["kind"], "marks")
        self.assertEqual(event["title"], "New mark: Quiz 2 · Advanced Functions")
        self.assertEqual(event["body"], "Quiz 2 90% · course 80.0% → 85.0%")

    def test_changed_mark_event_and_stable_key(self):
        [event] = marks.diff_reports(report(course(got=8)), report(course(got=9)))
        self.assertEqual(event["kind"], "average")
        self.assertEqual(event["title"], "Your mark changed · Advanced Functions")
        [again] = marks.diff_reports(report(course(got=8)), report(course(got=9)))
        self.assertEqual(event["key"], again["key"])

    def test_nothing_changed(self):
        self.assertEqual(marks.diff_reports(report(course()), report(course())), [])

    def test_new_course_is_not_a_mark(self):
        self.assertEqual(marks.diff_reports(report(), report(course())), [])


class Storage(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        folder = Path(self.dir.name)
        self.patches = [mock.patch.object(push, name, folder / file) for name, file in
                        (("DB_PATH", "db.sqlite3"), ("KEY_PATH", "vapid.json"), ("SECRET_PATH", "secret.key"))]
        for patch in self.patches:
            patch.start()
        self.sent = []
        self.patches.append(mock.patch.object(push, "webpush", lambda **kw: self.sent.append(json.loads(kw["data"]))))
        self.patches[-1].start()

    def tearDown(self):
        for patch in self.patches:
            patch.stop()
        self.dir.cleanup()

    def subscribe(self, endpoint=APPLE, kinds=("marks", "average"), ignore=(), start=None):
        push.subscribe({"endpoint": endpoint, "keys": {"p256dh": "p", "auth": "a"}}, " 340000000 ", "hunter2",
                       list(kinds), list(ignore), ORIGIN, start or report(course()))

    def test_secrets_are_private_files(self):
        push.public_key()
        push.seal("x")
        self.assertEqual(push.KEY_PATH.stat().st_mode & 0o777, 0o600)
        self.assertEqual(push.SECRET_PATH.stat().st_mode & 0o777, 0o600)

    def test_login_is_stored_encrypted(self):
        self.subscribe()
        raw = push.DB_PATH.read_bytes()
        self.assertNotIn(b"hunter2", raw)
        self.assertNotIn(b"340000000", raw)
        self.assertNotIn(b"Unit 1 Test", raw)

    def test_first_look_sends_nothing_then_new_marks_once(self):
        self.subscribe()
        student = push.student_id("340000000")
        newer = report(course(got=9))
        with mock.patch.object(teachassist, "get_report", lambda u, p: copy.deepcopy(newer)) as _:
            push.check_student(student, log=lambda m: None)
            push.check_student(student, log=lambda m: None)
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.sent[0]["title"], "Your mark changed · Advanced Functions")

    def test_kind_and_hidden_courses_are_respected(self):
        self.subscribe(kinds=["marks"])
        with mock.patch.object(teachassist, "get_report", lambda u, p: report(course(got=9))):
            push.check_student(push.student_id("340000000"), log=lambda m: None)
        self.assertEqual(self.sent, [])

    def test_turning_off_erases_the_login(self):
        self.subscribe()
        push.unsubscribe(APPLE)
        with push.db() as connection:
            self.assertEqual(connection.execute("SELECT COUNT(*) FROM accounts").fetchone()[0], 0)
            self.assertEqual(connection.execute("SELECT COUNT(*) FROM state").fetchone()[0], 0)

    def test_wrong_password_pauses_alerts(self):
        self.subscribe()
        def refuse(u, p):
            raise teachassist.TeachAssistError("Your student number or password is incorrect.", 401)
        with mock.patch.object(teachassist, "get_report", refuse):
            push.check_student(push.student_id("340000000"), log=lambda m: None)
        self.assertEqual(push.subscription(APPLE)["status"], "login")
        self.assertEqual(len(self.sent), 1)


class Api(unittest.TestCase):
    def setUp(self):
        self.client = server.app.test_client()

    def post(self, path, data, host=HOST, origin=ORIGIN):
        headers = {"Origin": origin} if origin else {}
        return self.client.post(path, json=data, headers=headers, base_url=f"https://{host}")

    def test_other_sites_are_refused(self):
        self.assertEqual(self.post("/api/teachassist", {}, origin="https://evil.example").status_code, 403)
        self.assertEqual(self.post("/api/teachassist", {}, host="192.168.1.20:8081", origin=None).status_code, 403)

    def test_login_is_checked(self):
        response = self.post("/api/teachassist", {"username": "", "password": ""})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_report(self):
        with mock.patch.object(teachassist, "get_report", lambda u, p: report(course())):
            response = self.post("/api/teachassist", {"username": "340000000", "password": "pw"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["courses"][0]["code"], "MHF4U1-01")

    def test_unknown_push_service_refused(self):
        response = self.post("/api/push/subscribe", {"subscription": {"endpoint": "https://evil.example/push"}})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(push.known_push_host("https://web.push.apple.com.evil.example/x"))
        self.assertTrue(push.known_push_host("https://wns2-bl2p.notify.windows.com/w/?token=1"))
        self.assertFalse(push.known_push_host("http://web.push.apple.com/x"))

    def test_subscribe_needs_https_origin(self):
        data = {"subscription": {"endpoint": APPLE, "keys": {"p256dh": "p", "auth": "a"}}, "username": "1", "password": "p", "kinds": []}
        self.assertEqual(self.post("/api/push/subscribe", data, host="localhost:8081", origin="http://localhost:5173").status_code, 400)


if __name__ == "__main__":
    unittest.main()
