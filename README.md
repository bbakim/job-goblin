# job-goblin

A rule-based job application assistant for software roles in the UK. It runs on your
machine, needs no AI model, and never submits an application: **you press send**.

## Status

Working today:

- **Tailored CVs.** Give it a job advert and it picks and orders the matching bullets from
  your profile, then writes a PDF of at most two pages. It never writes new claims.
- **Job collection.** `npm run jobs:fetch` reads the public Greenhouse, Lever and Ashby boards
  listed in `boards.yaml`, plus Reed and Adzuna if you add their free API keys to `.env`. It
  keeps UK developer jobs in a local SQLite file, hides copies and notices closed adverts.
  The Reed and Adzuna parts are tested with sample data only so far.
- **Privacy check.** `npm run check:private` fails if a file that git would publish
  contains your personal data or a secret.

It does not scrape LinkedIn, Indeed or other sites whose terms forbid it.

Planned: a company table with UK visa sponsor status,
salary estimates, scoring with visible reasons, cover letters from templates, and form
filling that stops before the submit button.

## Setup

Needs Node.js 24 or newer.

```bash
npm install
npx playwright install chromium
cp .env.example .env                      # contact details
cp profile.example.yaml profile.yaml      # experience and skills
```

Both copies are ignored by git.

## Use

```bash
npm run jobs:fetch                        # download open jobs
npm run jobs:list -- --search java        # mid-level jobs that mention Java
npm run jobs:show -- 42                   # print one advert
npm run cv                                # general CV -> output/cv.pdf
npm run cv -- --job jobs/advert.txt --out output/acme.pdf
```

## Development

```bash
npm test
npm run typecheck
npm run lint
npm run check:private
```
