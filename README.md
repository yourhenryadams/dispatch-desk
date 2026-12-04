# Dispatch Desk

Dispatch Desk is the bot operations and outreach desk from [Columbia Trade Desk](https://columbiatradedesk.com). It is the daily cockpit for follow-ups, bot health, and the sales pipeline. It is not the full CRM. The repo ships with fictional Clark County shops and no live customer records.

Initial setup is $500 and includes 30 days of tuning. Optional Ongoing Care is $300 a month. Shops pay their own software.

## Live Demo

The static build is published at [https://yourhenryadams.github.io/dispatch-desk/](https://yourhenryadams.github.io/dispatch-desk/).

Vite writes relative asset paths (`base: './'`), so the same `dist/` folder loads at the site root or under `/dispatch-desk/`. A push to `main` runs the tests, builds, and deploys that folder. In the repo settings, set Pages to deploy from GitHub Actions.

## Run it

Requires Node 22.

```bash
npm install
npm test
npm run dev
```

The dev server is [http://127.0.0.1:43123](http://127.0.0.1:43123).

```bash
npm run build
npm run preview
```

`dist/` is a static site. Demo mode needs no API key and no database.

## What you can do

- See bot health, follow-ups due, today's video and phone appointments, setup cash, monthly recurring revenue, net margin, and hours shops got back.
- Opening a warning or failed bot shows that status and the same failure reason in a banner over the top of the shop drawer. A long reason stays inside the banner, and the shop details stay put underneath. Hide clears the banner. The status tile tooltip still shows the reason.
- Open a bot with `grokbot://app/v1/agent?id=<bot-id>`, or ping its webhook. An empty webhook stays a demo ping and does not leave the browser.
- Filter the pipeline by stage, trade, and due date. Search shops, people, and towns.
- Log an attempt, a reply, a note, or a stage change. The third attempt closes the cadence. Opt-out is a permanent lock.
- Copy a three-line ROI summary for a shop.
- Import or export `outreach.csv`. Reset demo data when you want the fictional shops back.

## Architecture

```mermaid
flowchart TD
  desk[Dispatch Desk]
  rules[src/domain rules]
  store[localStorage]
  csv[outreach.csv on this machine]
  bridge[scripts/local-bridge.mjs]
  db[outreach.db on this machine]
  desk --> rules
  desk --> store
  desk --> csv
  desk --> bridge
  bridge --> db
```

| Path | Role |
| --- | --- |
| `src/domain` | Pure rules: cadence, the 3-attempt cap, the opt-out lock, margin, ROI, and the CSV parser. No React. |
| `src/adapters` | Integration providers for the calendar, outreach, the bot fleet, and receivables. |
| `src/config/fleetMetrics.ts` | Which shop metrics the fleet cards show, and how each number is formatted. |
| `src/data` | Fictional seed and `localStorage`. |
| `src/components` | The desk UI. |
| `src/desk` | View state and the bridge client. |
| `scripts/local-bridge.mjs` | Optional local process for `outreach.db` and the calendar feed. |
| `scripts/ics.mjs` | Dependency-free iCalendar parser used only by the bridge. |
| `scripts/schema.sql` | The column contract. |

Cold outreach is three touches across two weeks.

| Touch | When it is due |
| --- | --- |
| Intro | Day 0 |
| Follow-up | Day 5 |
| Final note | Day 12 through day 14 |

The final note becomes due on day 12, the first day of that window. After attempt 3, or after an opt-out, the desk will not schedule another touch. A reply or a later commercial stage also closes the cadence. Logging a touch early is allowed. The cap and the lock are not.

The desk has four tabs: Today, Fleet, Pipeline, and Data.

Net margin for the month is setup cash plus care revenue, minus delivery time. Delivery time is counted at 3 hours for each setup paid that month and 1 hour for each care client, at $80 an hour. Software the shop pays itself is not in this number. Today shows collected, pending, and overdue receivables for the month, not this margin.

## Privacy

Demo data is the default. The top bar says **Demo data**. The shops, people, phones, and emails are fictional (`.example` addresses and `555` numbers). Reset demo data rebuilds that set. It does not delete a database on disk.

Local CSV mode replaces the shops on screen with a file you pick. Export downloads `outreach.csv` to your machine. That filename is gitignored, along with `*.db`, `*.sqlite`, `*.sqlite3`, and `.env*`.

Local bridge mode reads a SQLite file you already have. The process binds to `127.0.0.1` and is read-only unless you pass `--write`. Writes still refuse to clear an opt-out, lower an attempt count, or drop an opted-out row that the payload omitted.

```bash
node scripts/local-bridge.mjs --db /workspace/columbia-trade-desk/outreach.db --init
node scripts/local-bridge.mjs --db /workspace/columbia-trade-desk/outreach.db --port 8787
node scripts/local-bridge.mjs --db /workspace/columbia-trade-desk/outreach.db --port 8787 --write
```

Then open Data in the desk, set the bridge URL to `http://127.0.0.1:8787`, and load it. `--init` creates the tables from `scripts/schema.sql` in a new database. It does not alter a table that already has different columns. If your file is missing a column, the process stops and names the column.

`examples/sample-outreach.csv` uses the same columns as `outreach_contacts`. Email is the key. `pending_draft` is a new lead. `contacted` plus `sales_tone_stage` 1, 2, or 3 is the intro, follow-up, or final note. `replied` is a reply. `client` is a paid shop (30-day tuning, unless the notes or events say Ongoing Care). `opted_out`, or `opt_out_requested` of 1, is the permanent lock. `skipped` stays skipped. `outreach_events` becomes the shop timeline.

Node's built-in SQLite may print an experimental warning. That warning is from Node, not from a failed start.

## Integration adapters and security model

Real calendar, billing, and bot telemetry plug in behind `src/adapters`. Demo mode still reads the fictional snapshot, so Today does not change. Bridge mode calls the local process. The browser never receives a feed URL, a database path, or a server credential.

| Provider | Demo | Bridge |
| --- | --- | --- |
| `CalendarProvider` | Today's seeded calls, including bot assignment in `localStorage` | `GET /api/appointments`, `PUT /api/appointments/assignment` |
| `OutreachProvider` | The shops already on screen | `GET /api/outreach`, and `PUT /api/snapshot` for attempts, replies, and opt-outs |
| `BotFleetProvider` | The in-browser fleet. An empty webhook does not leave the browser | `GET /api/bots`, `PUT /api/bots/dispatch` |
| `ReceivablesProvider` | Collected, pending, and overdue from the snapshot | `GET /api/receivables?month=YYYY-MM` |

`CALENDAR_ICS_URL` is read only by `scripts/local-bridge.mjs`, from the environment on that machine. Copy `.env.example` to `.env` and leave the file there. `.env` and `.env.*` are gitignored. `.env.example` is the only env file in Git, and it has empty values.

The bridge accepts the feed only when the URL is `https`, has no username or password, and is not a local, private, or link-local host. It does not follow redirects. The request times out after 8 seconds and stops after 512 KB. Failures return an empty appointment list and a short warning. The warning never includes the URL. The process does not print the URL.

In-person events are dropped. A video, Zoom, Meet, Teams, or FaceTime location becomes `Video`. Anything else remote becomes `Phone`. `Demo` and `Setup` come from the summary. Other calls are `Check-in`. A bot assignment is stored in a local JSON file beside `outreach.db`, not written back to the feed, and only when the bridge was started with `--write`.

`outreach.db` has no invoice table. Receivables use the same $500 setup and $300 care figures as the desk, from the shop stage and dates the bridge already maps. The fleet is not in that database. Dispatch refuses any webhook URL sent by the browser, so the bridge cannot be turned into an open proxy.

`OUTREACH_DB_PATH` and `BRIDGE_PORT` are optional stand-ins for `--db` and `--port`.

## Fleet metrics

Data adapters fetch raw telemetry. The fleet metric registry decides what a shop owner sees.

`src/adapters` returns bags of numbers (leads emailed, estimates sent, reply time, and so on) from demo data or the local bridge. It does not choose labels or which numbers land on a card.

`src/config/fleetMetrics.ts` is the only file that defines a tracked metric. Each entry has an id, a label, a format (`count`, `duration`, `currency`, or `percentage`), whether it shows by default, an optional `adapterField` or `extractor` that names the raw value, and a short description. Add, rename, or remap a metric there. The Fleet cards and the Tracked metrics picker read that list. They do not hard-code it.

The picker keeps 2 to 4 metrics on each card, in two columns. The choice, including a custom label, is saved in this browser. Reset restores Leads emailed, Estimates sent, and Overnight replies. A custom label shows "Not yet" until an adapter maps a number to its id.

## Tests

`npm test` runs Vitest for the domain rules and Node's test runner for the bridge.

Covered on purpose:

- Day 0, day 5, and the day 12 to day 14 window, including the day before and the day after
- The hard stop at 3 attempts
- Opt-out as a permanent lock, including a later reply, a stage change, and a CSV that tries to clear it
- CSV quotes, commas, newlines, bad stages, and a round trip
- Bridge refusal of a cleared opt-out, a lower attempt count, and a read-only save
- iCalendar folding, UTC and named time zones, missing fields, empty feeds, and feed URL checks that do not echo the URL
- Demo adapter assignment and the receivables contract

## Roadmap

- Bind a custom Fleet metric to a live data adapter field, so a label added in Tracked metrics can read a number from the bridge instead of staying at "Not yet".
