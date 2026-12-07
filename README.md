# VitalTrack

**A real-time health and fitness tracker that logs sleep, activity and diet, then gives you personalized weekly insights.**

VitalTrack runs in any modern browser on phone or desktop. Everything you log appears instantly on all your signed-in devices, and each week the app tells you the single most useful thing to improve.

---

## Table of Contents

1. [Screenshots](#screenshots)
2. [Features](#features)
3. [Tech Stack](#tech-stack)
4. [Quick Start](#quick-start)
5. [Using the App](#using-the-app)
6. [Project Structure](#project-structure)
7. [Architecture](#architecture)
8. [How the Insights Engine Works](#how-the-insights-engine-works)
9. [REST API Reference](#rest-api-reference)
10. [WebSocket Protocol](#websocket-protocol)
11. [Data Model](#data-model)
12. [Configuration](#configuration)
13. [Testing](#testing)
14. [Security and Privacy](#security-and-privacy)
15. [Deployment](#deployment)
16. [Troubleshooting](#troubleshooting)
17. [Limitations](#limitations)
18. [Roadmap](#roadmap)
19. [Disclaimer](#disclaimer)

---

## Screenshots

| Sign in | Today dashboard | Live workout |
|---|---|---|
| ![Sign in](docs/screenshots/1_login.png) | ![Today](docs/screenshots/2_today.png) | ![Workout](docs/screenshots/3_workout_live.png) |

| Log a meal | Weekly insights | Profile and goals |
|---|---|---|
| ![Log](docs/screenshots/4_log_meal.png) | ![Insights](docs/screenshots/5_insights.png) | ![Profile](docs/screenshots/6_profile.png) |

---

## Features

**Tracking**
- **Sleep:** bedtime, wake time and a 1-5 "how rested do you feel" rating. Duration is calculated automatically, including sleep that crosses midnight.
- **Activity:** type (walk, run, cycle, yoga, gym, sports, other), minutes and optional steps.
- **Meals:** name, calories and time, with one-tap quick-add for common Indian foods (roti, dal, rice, poha, idli, dosa, paneer sabzi, chai, banana, egg, samosa, biryani).

**Real time**
- Instant sync over WebSocket: log on one device and every other device updates without refreshing.
- **Live workout timer** shared across devices. Start on your phone, watch it run on your laptop, and finish to save it as an activity.
- Connection badge (Live / Reconnecting) with automatic reconnect and exponential backoff.

**Insights**
- Sleep versus your goal and week-over-week change.
- Whether active days lead to longer sleep the next night.
- Whether eating late (after 9:30 pm) shortens your sleep.
- Calorie balance against your goal.
- A single **"One thing to improve this week"** card, so you get a clear action instead of a wall of charts.

**Dashboard**
- Today's sleep, steps, active minutes and calories with progress bars.
- Logging streak.
- 14-day bar charts for sleep, steps and calories with goal lines (the previous week is shown lighter).

**Account and control**
- Sign up and sign in with salted password hashing.
- Editable daily goals.
- Delete individual entries.
- Delete your account and all data permanently.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 18 or newer |
| Server | Express 4 |
| Real time | `ws` (WebSocket) |
| Storage | JSON file with atomic writes (`data.json`) |
| Frontend | Vanilla HTML, CSS and JavaScript (no build step) |
| Charts | Hand-built inline SVG |
| Auth | Random bearer tokens, scrypt password hashing |

There is no database to install and no build step. Two npm packages, `express` and `ws`, are the only dependencies.

---

## Quick Start

**Requirements:** [Node.js](https://nodejs.org) 18 or newer. Check with `node -v`.

```bash
# 1. Go to the project folder
cd vitaltrack

# 2. Install dependencies (skip if node_modules is already present)
npm install

# 3. Start the server
npm start
```

You should see:

```
VitalTrack running at http://localhost:3000
```

Open **http://localhost:3000** in your browser.

### Use it on your phone

1. Connect your phone to the same Wi-Fi as your computer.
2. Find your computer's IP address:
   - Windows: `ipconfig`, then look for "IPv4 Address"
   - Mac: `ipconfig getifaddr en0`
   - Linux: `hostname -I`
3. On your phone, open `http://YOUR-IP:3000`, for example `http://192.168.1.5:3000`.
4. If it does not load, allow Node.js through your computer's firewall.

You can add the page to your home screen from the browser menu to use it like an app.

---

## Using the App

There is no default account. Create your own:

1. Click **Create a new account**.
2. Choose a username (3-24 characters: letters, numbers, `.`, `_`, `-`) and a password (at least 6 characters).
3. Click **Create account**. You are signed in immediately.

**Tabs**

| Tab | What it does |
|---|---|
| **Today** | Dashboard, live workout timer, one-thing-to-improve card, 14-day charts |
| **Log** | Add sleep, activity or meal entries and review or delete recent entries |
| **Insights** | Full list of findings from your last 7 days |
| **Profile** | Set daily goals, sign out, delete your account |

**Tips for good insights**
- Log on at least 4 of 7 days. The app tells you when there is not enough data.
- Log every meal, including the time. Late-eating analysis needs meal times.
- Log sleep every morning for the most accurate trends.

**Try the live sync:** sign in to the same account in two browser windows (or on your computer and phone). Log a meal in one and watch it appear in the other. Start a workout timer in one and it runs in both.

---

## Project Structure

```
vitaltrack/
├── server.js            Express API, WebSocket server, insights engine, storage
├── test.js              End-to-end test suite (npm test)
├── package.json         Dependencies and scripts
├── data.json            Created on first run; holds all accounts and logs
├── README.md            This file
├── docs/
│   └── screenshots/     App screenshots used in this README
└── public/
    ├── index.html       App shell
    ├── style.css        Styles (mobile first, responsive)
    ├── app.js           Frontend: views, charts, API client, WebSocket client
    └── manifest.json    Home-screen install metadata
```

---

## Architecture

```
 ┌───────────────┐   REST (login, logs, goals)   ┌──────────────────────┐
 │  Browser /    │ ────────────────────────────▶ │  Express server      │
 │  Phone        │                               │  - auth              │
 │  (public/)    │ ◀──── WebSocket (live) ─────▶ │  - validation        │
 └───────────────┘   summary + workout events    │  - insights engine   │
        ▲                                        │  - JSON storage      │
        │ same account on other devices          └──────────────────────┘
        └──────────────── instant updates ◀────────────────┘
```

**Data flow for a new entry**
1. The browser sends `POST /api/logs/:type` with a bearer token.
2. The server validates the entry, stores it and schedules a debounced atomic write to `data.json`.
3. The server recomputes the user's summary (today's totals, 14-day series, streak, insights).
4. The summary is pushed over WebSocket to **every** connected device of that user, and each browser re-renders.

The summary is computed per connection using that device's local date, so users in different time zones always see the correct "today".

---

## How the Insights Engine Works

Insights are **rule-based**, so every message is explainable and nothing is invented. The engine looks at the last 14 days and compares the most recent 7 against the 7 before.

| Insight | Logic | Result |
|---|---|---|
| Sleep vs goal | 7-day average sleep versus goal. Within 15 minutes below goal counts as good. | Good, or a warning plus a bedtime suggestion (earlier by the gap, rounded to 15 min, max 60 min) |
| Sleep trend | Change of 0.3 h or more versus the previous week | Added to the sleep message |
| Activity consistency | Active days out of 7. 4 or more is good. | Good, or a warning plus "add a 20-minute walk on 2 more days" |
| Activity and next-night sleep | Pearson correlation between a day's active minutes and the next night's sleep (needs 5 or more data pairs, shown when the strength is 0.3 or more) | Positive: "longer sleep after active days". Negative: suggests finishing workouts earlier |
| Late eating | Compares sleep after days whose last meal was at or after 9:30 pm against earlier last meals (needs 2 or more of each; flagged when the difference is 0.4 h or more) | Warning with the number of hours lost |
| Calorie balance | 7-day average intake versus goal. Within 15% is good. | Good, or a warning (over, or under with a reminder to log every meal) |
| Logging coverage | Fewer than 4 of the last 7 days logged | Info note |

The **"One thing to improve"** card shows the action from the first warning found, in this priority order: sleep, late eating, activity, calories. If there are no warnings, it tells you to keep your routine.

---

## REST API Reference

All endpoints return JSON. Protected endpoints need the header `Authorization: Bearer <token>`.

### Auth

| Method | Endpoint | Body | Description |
|---|---|---|---|
| POST | `/api/auth/register` | `{ username, password }` | Create an account. Returns `{ token, username }`. |
| POST | `/api/auth/login` | `{ username, password }` | Sign in. Returns `{ token, username }`. |
| POST | `/api/auth/logout` | none | Invalidate the current token. |
| DELETE | `/api/account` | none | Permanently delete the account, tokens and all logs. |

Auth endpoints are limited to 30 requests per minute per IP.

### Data

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/summary?today=YYYY-MM-DD` | Today's totals, 14-day series, streak, goals, insights and recent entries |
| POST | `/api/logs/sleep` | `{ date, bed: "HH:MM", wake: "HH:MM", quality: 1-5 }` |
| POST | `/api/logs/activity` | `{ date, kind, minutes: 1-1440, steps: 0-200000 }` |
| POST | `/api/logs/meal` | `{ date, name, calories: 0-5000, time: "HH:MM" }` |
| DELETE | `/api/logs/:type/:id` | Delete an entry (`type` is `sleep`, `activity` or `meal`) |
| PUT | `/api/goals` | `{ sleep: 4-12, steps: 1000-50000, calories: 800-6000 }` |

Errors return `{ "error": "message" }` with status 400 (bad input), 401 (not signed in), 404, 409 (username taken) or 429 (too many attempts).

**Example**

```bash
# Register
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username":"demo","password":"demo123"}'

# Log a meal (replace TOKEN)
curl -X POST http://localhost:3000/api/logs/meal \
  -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" \
  -d '{"date":"2026-12-07","name":"Poha","calories":250,"time":"08:30"}'
```

---

## WebSocket Protocol

Connect to `ws://HOST/ws?token=<token>&today=YYYY-MM-DD`. An invalid token closes the connection with code 4001. The server pings every 30 seconds and drops dead connections.

**Server to client**

| Message | Payload | When |
|---|---|---|
| `{ t: "summary", data }` | Same shape as `GET /api/summary` | On connect and after every change to the account's data |
| `{ t: "workout", data }` | `{ type, startedAt }` or `null` | On connect and whenever a workout starts, stops or is discarded |

**Client to server**

| Message | Description |
|---|---|
| `{ t: "today", today }` | Tell the server the local date changed (sent automatically at midnight) |
| `{ t: "workout:start", kind }` | Start a shared workout timer (ignored if one is running) |
| `{ t: "workout:stop", today, steps }` | Finish: saves an activity entry with the elapsed minutes |
| `{ t: "workout:cancel" }` | Discard the running workout |

---

## Data Model

Stored in `data.json`:

```json
{
  "users":  { "demo": { "id": "…", "name": "demo", "salt": "…", "hash": "…",
                        "goals": { "sleep": 7.5, "steps": 8000, "calories": 2000 } } },
  "tokens": { "<token>": "<userId>" },
  "logs":   { "<userId>": {
      "sleep":    [{ "id", "date", "bed", "wake", "hours", "quality", "created" }],
      "activity": [{ "id", "date", "kind", "minutes", "steps", "created" }],
      "meal":     [{ "id", "date", "name", "calories", "time", "created" }] } }
}
```

A sleep entry's `date` is the **wake-up date**. Writes are debounced and atomic (written to a temp file, then renamed), and the file is flushed on `Ctrl+C`.

---

## Configuration

| Environment variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Port the server listens on |
| `DATA_FILE` | `./data.json` | Where data is stored |

```bash
PORT=8080 DATA_FILE=/var/lib/vitaltrack/data.json npm start     # Mac / Linux
set PORT=8080 && npm start                                       # Windows (cmd)
```

Default goals for new accounts: 7.5 h sleep, 8,000 steps, 2,000 kcal. Each user can change them in Profile.

---

## Testing

```bash
npm test
```

The test starts the server on a random port with a temporary data file and checks:

- Registration, and rejection of a wrong password
- Logging nine days of sleep, activity and meals
- Input validation (an invalid time is rejected)
- **Real-time delivery:** a change made through one connection reaches a second connection
- The shared workout timer: start, sync to another device, stop and save as an activity
- Insights are generated
- Protected endpoints reject requests without a token
- Account deletion

Expected output: `All tests passed`.

---

## Security and Privacy

- Passwords are hashed with **scrypt** and a unique random salt, and compared in constant time.
- Sessions use 192-bit random bearer tokens.
- All input is validated for type, range and format on the server. User text has angle brackets removed on the server and is escaped again when displayed.
- Request bodies are limited to 10 KB, and login and registration are rate limited.
- Data is stored only on your own server. Nothing is sent to third parties, and there are no analytics or external scripts.
- Users can delete their data at any time.

Health data is sensitive. Before sharing the app with other people, serve it over HTTPS and restrict access to the data file.

---

## Deployment

VitalTrack is a single Node process, so it runs on any host that supports Node.js (a VPS, Render, Railway, Fly.io and similar).

1. Copy the project to the server and run `npm install --omit=dev`.
2. Set `PORT` and `DATA_FILE` (use a persistent disk or volume for the data file).
3. Run `npm start`, ideally under a process manager such as `pm2` or `systemd`.
4. Put it behind an HTTPS reverse proxy (Nginx, Caddy or your host's built-in HTTPS). Forward WebSocket traffic on `/ws`. The app switches to `wss://` automatically on HTTPS.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `node` is not recognized | Install Node.js from nodejs.org, then reopen the terminal |
| `Cannot find module 'express'` | Run `npm install` in the project folder |
| `EADDRINUSE` (port already in use) | Another program is using port 3000. Run with a different port, e.g. `PORT=3001 npm start` |
| Phone cannot open the app | Use the computer's IP address, make sure both are on the same Wi-Fi, and allow Node.js through the firewall |
| Badge shows "Reconnecting" | The server stopped or the network dropped. It reconnects automatically when the server is back. |
| Forgot password | There is no reset. Create a new account, or remove the user from `data.json` while the server is stopped. |
| Start from scratch | Stop the server and delete `data.json` |

---

## Limitations

- Storage is a JSON file, which suits personal use or small groups, not thousands of users.
- Sleep, activity and meals are logged manually. There is no wearable sync, which needs a native mobile app (Google Health Connect or Apple HealthKit).
- Calorie values for quick-add foods are rough estimates for typical portions.
- The app needs a connection to the server, so there is no offline logging yet.
- No password reset or email verification.

---

## Roadmap

- Native Flutter or React Native app using this server as its backend
- Google Health Connect and Apple HealthKit integration
- PostgreSQL storage
- Offline-first logging with background sync
- Meal logging by photo or voice
- A larger Indian food database with portion sizes
- Weekly summary push notifications
- Optional AI-written summary built only from the computed statistics
- Data export (CSV)

---

## Disclaimer

VitalTrack provides general wellness suggestions based on the data you enter. It is **not a medical device** and does not diagnose, treat or prevent any condition. Talk to a qualified healthcare professional about medical concerns.
