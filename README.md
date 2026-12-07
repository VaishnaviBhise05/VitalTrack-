# VitalTrack

**A real-time health and fitness tracker that logs sleep, activity and diet, then gives you personalized weekly insights.**

VitalTrack runs in any modern browser on phone or desktop. Everything you log appears instantly on all your signed-in devices, and each week the app tells you the single most useful thing to improve.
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

## Deployment

VitalTrack is a single Node process, so it runs on any host that supports Node.js (a VPS, Render, Railway, Fly.io and similar).

1. Copy the project to the server and run `npm install --omit=dev`.
2. Set `PORT` and `DATA_FILE` (use a persistent disk or volume for the data file).
3. Run `npm start`, ideally under a process manager such as `pm2` or `systemd`.
4. Put it behind an HTTPS reverse proxy (Nginx, Caddy or your host's built-in HTTPS). Forward WebSocket traffic on `/ws`. The app switches to `wss://` automatically on HTTPS.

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

