# better assist

A cleaner, phone-friendly way to check your YRDSB TeachAssist marks. Not affiliated with YRDSB or TeachAssist.

<p align="center">
  <img src="docs/screenshots/home.png" width="200" alt="Home screen with course marks">
  <img src="docs/screenshots/course.png" width="200" alt="A course with category marks and a chart">
  <img src="docs/screenshots/home-dark.png" width="200" alt="Home screen in dark mode">
  <img src="docs/screenshots/settings-dark.png" width="200" alt="Settings in dark mode">
</p>
<p align="center"><sub>Screenshots use made-up marks.</sub></p>

- Course marks, category breakdowns and charts, worked out the same way TeachAssist does
- Works on iPhone as a home-screen app, in light or dark
- Optional phone notifications when a new mark is posted or a course mark changes

## How it works

- `src/`: the web app (React, TypeScript, Vite).
- `backend/`: a small Flask server that signs in to TeachAssist for you and reads your report. It serves the built app
  and the API from one address. Your password is sent only to ta.yrdsb.ca and is never logged.
- Notifications use Web Push. If you turn them on, the server keeps your login encrypted (Fernet) so it can check for new
  marks about every 30 minutes. Turning notifications off erases it.

It's meant to run privately, for example on a Raspberry Pi shared over [Tailscale](https://tailscale.com) with
`tailscale serve`, which gives it the https address that iPhone notifications need. The server only listens on
127.0.0.1.

## Run it locally

```bash
npm install
python3 -m venv backend/.venv && backend/.venv/bin/pip install -r backend/requirements.txt
npm run api   # the backend on http://127.0.0.1:8081
npm run dev   # the web app; /api is forwarded to the backend
```

Tests: `npm test` (web app) and `npm run test:api` (backend).

## Deploy to a Pi

Put your Pi's SSH address and the app's https address in `.env.local` (not committed):

```bash
BA_PI=user@pi-host
VITE_APP_URL=https://better-assist.your-tailnet.ts.net
```

Then run `./deploy-pi`. On the Pi, run `backend/server.py` from the venv as a service with `BA_DIST` pointing at the
built `dist/` folder. The Pi makes its own push key, encryption key and database the first time it runs. They are
never copied from or to your computer.

## License

[MIT](LICENSE)
