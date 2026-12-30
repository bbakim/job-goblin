# job-goblin

A rule-based job application assistant for software roles in the UK. It runs on your
machine, needs no AI model, and never submits an application: **you press send**.

## Status

Working today:

- **Tailored CVs.** Give it a job advert and it picks and orders the matching bullets from
  your profile, then writes a PDF of at most two pages. It never writes new claims.
- **Job collection.** `npm run jobs:fetch` reads the public Greenhouse, Lever and Ashby boards
  listed in `boards.yaml`, plus Reed if you add its free API key to `.env`. It
  keeps UK developer jobs in a local SQLite file, hides copies and notices closed adverts.
  Courses sold as jobs are left out.
- **Company table.** `npm run companies:update` looks up each employer: UK visa sponsor licence
  (gov.uk register), sector, size, owners and, where the filed accounts can be read, the number
  of employees (Companies House, free API key). Names are ambiguous, so every row says how
  sure the match is, and a namesake is never presented as the employer. Confirmed names live in `companies.yaml`. Recruitment agencies are marked,
  because their adverts hide the real employer.
- **Privacy check.** `npm run check:private` fails if a file that git would publish
  contains your personal data or a secret.

It does not scrape LinkedIn, Indeed or other sites whose terms forbid it.

Planned: salary estimates, scoring with visible reasons, cover letters from templates, and form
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
npm run companies:update                  # look up their employers
npm run companies:list
npm run jobs:list -- --sponsor            # only employers with a sponsor licence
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
