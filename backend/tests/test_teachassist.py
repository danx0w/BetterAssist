"""The TeachAssist reader: same results as the web version's parser, and safe sign-in. Run: .venv/bin/python -m unittest"""
import json
import sys
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, urlsplit

import requests
from requests.adapters import BaseAdapter

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import teachassist  # noqa: E402

FIXTURES = Path(__file__).with_name("fixtures")
html = lambda name: (FIXTURES / name).read_text()  # noqa: E731
EXPECTED = json.loads((FIXTURES / "expected.json").read_text())


class Parsing(unittest.TestCase):
    """Fixtures and expected results come from the Node parser (server/teachassist.ts), so both stay identical."""

    def test_course_list(self):
        self.assertEqual(teachassist.parse_course_list(html("list.html")), EXPECTED["list"])

    def test_course_report(self):
        self.assertEqual(teachassist.parse_course_report(html("report.html")), EXPECTED["report"])

    def test_expectation_report(self):
        self.assertEqual(teachassist.parse_expectation_report(html("oe.html")), EXPECTED["oe"])
        self.assertEqual(teachassist.parse_course_report(html("oe.html")), EXPECTED["oeViaReport"])

    def test_empty_report(self):
        self.assertEqual(teachassist.parse_course_report(html("empty_report.html")), EXPECTED["empty"])

    def test_decimals_are_kept(self):
        self.assertEqual(teachassist.parse_course_list(html("list.html"))[0]["mark"], 87.4)

    def test_unreadable_page(self):
        with self.assertRaises(teachassist.TeachAssistError):
            teachassist.parse_course_list("<html><body>Maintenance</body></html>")


class FakeTeachAssist(BaseAdapter):
    """Stands in for ta.yrdsb.ca (and any other site) inside a real requests.Session, so cookies work for real."""

    def __init__(self, password, report_href=None, newer=False):
        super().__init__()
        self.password, self.report_href, self.newer, self.calls = password, report_href, newer, []

    def reply(self, request, status=200, text="", headers=()):
        response = requests.Response()
        response.status_code, response._content, response.url, response.request = status, text.encode(), request.url, request
        response.headers.update({"Content-Type": "text/html; charset=UTF-8", **dict(headers)})
        for name, value in headers:
            if name == "Set-Cookie":
                key, _, rest = value.partition("=")
                response.cookies.set(key, rest.split(";")[0], domain="ta.yrdsb.ca", path="/")
        return response

    def send(self, request, **kwargs):
        body = request.body.decode() if isinstance(request.body, bytes) else request.body
        self.calls.append(dict(url=request.url, method=request.method, cookie=request.headers.get("Cookie"), body=body))
        url = request.url
        if url == "https://ta.yrdsb.ca/live/index.php" and request.method == "POST":
            if parse_qs(body)["password"][0] != self.password:
                return self.reply(request, text=html("login_failed.html"))
            response = self.reply(request, 302, headers=[("Location", "students/listReports.php?student_id=999")])
            response.cookies.set("session_token", "abc123", domain="ta.yrdsb.ca", path="/")
            response.cookies.set("student_id", "999", domain="ta.yrdsb.ca", path="/")
            return response
        if url.startswith("https://ta.yrdsb.ca/live/students/listReports.php"):
            page = html("list.html")
            if self.report_href:
                page = page.replace("viewReport.php?subject_id=123456&amp;student_id=999", self.report_href)
            return self.reply(request, text=page)
        if url.startswith("https://ta.yrdsb.ca/live/students/viewReport.php"):
            return self.reply(request, text=html("empty_report.html" if self.newer else "report.html"))
        if url.startswith("https://ta.yrdsb.ca/live/students/viewReportOE.php"):
            return self.reply(request, text=html("oe.html"))
        return self.reply(request, 404, "not found")

    def close(self):
        pass


def fake_site(**options):
    site = FakeTeachAssist(**options)

    def session():
        real = teachassist_new_session()
        real.mount("https://", site)
        real.mount("http://", site)
        # requests only copies cookies from Set-Cookie headers on real responses; carry the fake ones across.
        original = real.request

        def request(method, url, **kwargs):
            response = original(method, url, **kwargs)
            real.cookies.update(response.cookies)
            return response
        real.request = request
        return real
    return site, session


teachassist_new_session = teachassist.new_session


class SignIn(unittest.TestCase):
    def run_with(self, username, typed, **options):
        site, session = fake_site(**options)
        with mock.patch.object(teachassist, "new_session", session):
            return site, teachassist.get_report(username, typed)

    def test_logs_in_keeps_cookies_and_loads_reports(self):
        site, report = self.run_with("340000000", "correct horse", password="correct horse")
        self.assertEqual(len(report["courses"]), 4)
        math = report["courses"][0]
        self.assertEqual(math["mark"], 87.4)
        self.assertEqual(len(math["assignments"]), 3)
        self.assertEqual(len(math["weights"]), 6)
        self.assertIsNone(report["courses"][1]["assignments"])

        login, listing, course = site.calls[:3]
        self.assertEqual(login["method"], "POST")
        self.assertEqual(parse_qs(login["body"])["username"], ["340000000"])
        self.assertNotIn("password", login["url"])
        self.assertIn("session_token=abc123", listing["cookie"])
        self.assertEqual(course["url"], "https://ta.yrdsb.ca/live/students/viewReport.php?subject_id=123456&student_id=999")
        self.assertIn("session_token=abc123", course["cookie"])
        self.assertNotIn("correct horse", json.dumps(report))

    def test_newer_courses_fall_back_to_oe_page(self):
        site, report = self.run_with("340000000", "pw", password="pw", newer=True)
        self.assertEqual(report["courses"][0]["format"], "expectations")
        self.assertEqual(len(report["courses"][0]["assignments"]), 3)
        oe = next(call for call in site.calls if "viewReportOE.php" in call["url"])
        self.assertEqual(oe["url"], "https://ta.yrdsb.ca/live/students/viewReportOE.php?subject_id=123456&student_id=999")
        self.assertIn("session_token=abc123", oe["cookie"])

    def test_wrong_password_is_401(self):
        with self.assertRaises(teachassist.TeachAssistError) as caught:
            self.run_with("340000000", "wrong", password="right")
        self.assertEqual(caught.exception.status, 401)
        self.assertIn("incorrect", str(caught.exception))

    def test_never_visits_another_site(self):
        site, report = self.run_with("340000000", "pw", password="pw", report_href="https://evil.example/steal?subject_id=1")
        self.assertTrue(all(urlsplit(call["url"]).hostname == "ta.yrdsb.ca" for call in site.calls))
        self.assertIsNone(report["courses"][0]["assignments"])


if __name__ == "__main__":
    unittest.main()
