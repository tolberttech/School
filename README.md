# Rollbook

School management for Liberia: students, attendance, marks, report cards and fees, from nursery to Grade 12.
"Rollbook" is a working name. Change it in `shared/domain.ts`, `web/index.html` and `web/public/manifest.webmanifest`.

## Run it on your computer

Needs Node 22. No database to install: an embedded Postgres keeps its files in `.data/`.

```sh
npm install
npm run seed     # optional: a made-up school with 127 students
npm run dev      # http://localhost:5173
```

The demo accounts are `admin@demo.school`, `registrar@demo.school`, `bursar@demo.school` and `teacher@demo.school`,
all with the password `demo-school-1`. Never seed a database that real schools use.
Stop `npm run dev` before running `seed` or `reset-password`: the embedded database allows one program at a time.

## What it does

| Area | Detail |
|---|---|
| Schools | A new school signs up with an invite code. Every record belongs to one school and every lookup checks it. |
| Marks | Six periods and two exams. Semester = periods averaged, blended with the exam by a weight you set. Year = mean of both semesters. Administrators open and close periods. |
| Attendance | Works offline on a device that has opened it before. Saved rolls wait on the device and send themselves. |
| Fees | Billed in USD or LRD, paid in either. The day's rate is fixed on each receipt. Receipts are voided, never edited. |
| Year end | Opening a year copies classes, subjects, teachers and fees. Students are then promoted, retained or graduated by class. |
| Roles | Administrator, registrar, business office, teacher. |

## How it is built

- `shared/` Liberian school facts, money and grading rules, used by both sides
- `server/` Fastify API, Drizzle ORM, Postgres. `schema.ts` is the data model
- `web/` React app, installable to a phone. `styles.css` is the design system; `ui/` the shared pieces

After changing `schema.ts`, run `npm run db:generate`. Migrations apply when the server starts.

```sh
npm test            # embedded Postgres; set TEST_DATABASE_URL to use a real, empty one
npm run typecheck
```

## Put it online

### The owner's page

Set `OWNER_PASSWORD` (at least 12 characters) and open `/owner`. There you make invite codes, each good for one school,
and see every school with its totals. It never shows student names, marks or payments. You can also reset the password of a
school administrator who is locked out. Changing the password signs
the owner out everywhere. `INVITE_CODES` can also hold codes that work until removed; most sites do not need it.
Without either setting, a live site takes no new schools.

### Render (simplest)

`render.yaml` describes the website and database. In Render choose New, then Blueprint, pick this repository and
approve. Every push to the chosen branch then goes live. To add your own domain, use Settings, Custom Domains.

### Your own server

It needs Node 22, a Postgres database and an **https** address (sign-in and offline use depend on https).

```sh
DB_PASSWORD=... docker compose up -d --build
```

Without Docker: `npm ci && npm run build`, set the variables in `.env.example`, then `npm start`.
Set `TRUST_PROXY=1` when a reverse proxy sits in front. Back up the database daily with `pg_dump`.

If an administrator is locked out, use the owner's page, or the command line: `npm run reset-password -- 0770123456`, or in Docker
`docker compose exec app node dist/server/reset-password.js 0770123456`.
