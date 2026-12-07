"""better assist on the Pi: the built web app, the TeachAssist API and phone notifications, all on one address.

Runs on 127.0.0.1 only; Tailscale serves it privately over https. Locally, `npm run dev` forwards /api here.
"""
import ipaddress
import mimetypes
import os
import socket
from pathlib import Path
from urllib.parse import urlsplit

from flask import Flask, jsonify, request, send_from_directory

import push
import teachassist

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 16384

TAILNET = ipaddress.ip_network("100.64.0.0/10")  # Tailscale device addresses.


def trusted_host(host):
    """This machine, its Tailscale https name (*.ts.net) or a Tailscale address."""
    host = (host or "").lower()
    if host in ("localhost", "127.0.0.1", "::1", socket.gethostname().lower()) or host.endswith(".ts.net"):
        return True
    try:
        return ipaddress.ip_address(host) in TAILNET
    except ValueError:
        return False


def request_allowed():
    """Only this app's own pages may call the API (a page on another site can't use it with your login)."""
    host = urlsplit(f"//{request.host}").hostname
    origin = request.headers.get("Origin")
    if not trusted_host(host):
        return False
    if not origin:
        return True
    parts = urlsplit(origin)
    return (parts.netloc == request.host
            or parts.scheme == "https" and (parts.hostname or "").endswith(".ts.net")  # Your Tailscale https address.
            or parts.hostname in ("localhost", "127.0.0.1") and host in ("localhost", "127.0.0.1"))  # npm run dev.


def body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def login_from(data):
    username, password = data.get("username"), data.get("password")
    if not isinstance(username, str) or not isinstance(password, str) or not username.strip() or not password:
        return None
    if len(username) > 32 or len(password) > 128:
        return None
    return username.strip(), password


@app.after_request
def headers(response):
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.post("/api/teachassist")
def report():
    """{ username, password } -> your TeachAssist report. The password is used for this sign-in only, never logged."""
    if not request_allowed():
        return jsonify(error="Open better assist from its own address."), 403
    login = login_from(body())
    if not login:
        return jsonify(error="Enter your student number and password."), 400
    try:
        return jsonify(teachassist.get_report(*login))
    except teachassist.TeachAssistError as error:
        return jsonify(error=str(error)), error.status
    except Exception as error:  # Never log the request: it has the password.
        app.logger.error("TeachAssist request failed: %s", type(error).__name__)
        return jsonify(error="Something went wrong talking to TeachAssist. Try again in a minute."), 502


@app.route("/api/push/<action>", methods=["GET", "POST"])
def push_route(action):
    """Phone notifications: the signing key, this phone's settings, (un)subscribing and a test buzz."""
    if not request_allowed():
        return jsonify(error="Open better assist from its own address."), 403
    data = body() if request.method == "POST" else {}
    endpoint = data.get("endpoint") or (data.get("subscription") or {}).get("endpoint") or request.args.get("endpoint", "")
    if action == "key" and request.method == "GET":
        return jsonify(key=push.public_key())
    if not isinstance(endpoint, str) or len(endpoint) > 1000 or not push.known_push_host(endpoint):
        return jsonify(error="Unknown notification service."), 400
    if action == "status" and request.method == "GET":
        return jsonify(subscription=push.subscription(endpoint))
    if action == "subscribe" and request.method == "POST":
        origin = request.headers.get("Origin", "")
        keys = (data.get("subscription") or {}).get("keys") or {}
        login = login_from(data)
        kinds, ignore = data.get("kinds"), data.get("ignore", [])
        if (not origin.startswith("https://") or not login or not isinstance(kinds, list) or not isinstance(ignore, list)
                or not all(isinstance(keys.get(k), str) and 0 < len(keys[k]) < 200 for k in ("p256dh", "auth"))):
            return jsonify(error="Invalid notification request."), 400
        try:  # Check the login works before keeping it, and note today's marks so only new ones are sent.
            current = teachassist.get_report(*login)
        except teachassist.TeachAssistError as error:
            return jsonify(error=str(error)), error.status
        push.subscribe({"endpoint": endpoint, "keys": {"p256dh": keys["p256dh"], "auth": keys["auth"]}},
                       *login, kinds, ignore, origin, current)
        return jsonify(subscription=push.subscription(endpoint))
    if action == "settings" and request.method == "POST":
        if not isinstance(data.get("kinds"), list) or not isinstance(data.get("ignore", []), list):
            return jsonify(error="Invalid notification request."), 400
        push.update_settings(endpoint, data["kinds"], data.get("ignore", []))
        return jsonify(subscription=push.subscription(endpoint))
    if action == "unsubscribe" and request.method == "POST":
        push.unsubscribe(endpoint)
        return jsonify(subscription=None)
    if action == "test" and request.method == "POST":
        if push.send_test(endpoint):
            return jsonify(sent=True)
        return jsonify(error="Couldn't reach this phone. Turn notifications off and on again."), 502
    return jsonify(error="Not found."), 404


DIST = os.environ.get("BA_DIST")
mimetypes.add_type("application/manifest+json", ".webmanifest")
if DIST and Path(DIST).is_dir():
    @app.errorhandler(404)
    def web_app(error):
        """The built web app, served only when no API route matched; other page paths get index.html."""
        path = request.path.lstrip("/")
        if request.method != "GET" or path.startswith("api/"):
            return jsonify(error="Not found."), 404
        if path and (Path(DIST) / path).is_file():
            response = send_from_directory(DIST, path)
            if path in ("sw.js", "manifest.webmanifest"):
                response.headers["Cache-Control"] = "no-cache"
            return response
        response = send_from_directory(DIST, "index.html")
        response.headers["Cache-Control"] = "no-cache"
        return response


if __name__ == "__main__":
    push.start(lambda message: app.logger.warning(message))
    app.run(host=os.environ.get("BA_HOST", "127.0.0.1"), port=int(os.environ.get("BA_PORT", "8081")), threaded=True)
