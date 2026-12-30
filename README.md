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
  Courses sold as jobs are left out.
- **Company table.** `npm run companies:update` looks up each employer: UK visa sponsor licence
  (gov.uk register), sector, size, owners and, where the filed accounts can be read, the number
  of employees (Companies House, free API key). Names are ambiguous, so every row says how
  sure the match is, and a namesake is never presented as the employer. Confirmed names live in `companies.yaml`. Recruitment agencies are marked,
  because their adverts hide the real employer.
- **Ranking.** `npm run jobs:rank` scores each job from 0 to 100 and prints the reasons: skills
  (40), years of experience (25), place (15), salary (10) and visa (10). It also says whether the
  job can work with visa sponsorship now or only later with a partner's visa, and what salary to
  ask for. Missing salaries are estimated from the adverts that do name one. Nothing is hidden:
  jobs that ask for much more experience just rank low.
- **Cover letters.** `npm run apply:prepare -- <id>` writes a tailored CV, a one-page letter and
  a summary with the salary to ask for. The letter is a fixed frame filled with sentences from
  your profile, so add something about the employer with `--note`. It sends nothing.
- **Application forms.** `npm run apply:open -- <id>` opens the form of a Greenhouse, Lever or
  Ashby advert in a browser window, attaches the CV and the letter and fills in the facts from
  your profile. It fills in only what it is sure of, lists the questions that are left, and
  **never presses submit**: you check the form and send it. Consent boxes, statements and
  questions such as "why us?" are always yours. The site may upload the attached files at once,
  before you submit. Reed and Adzuna adverts need an account there, so apply to those by hand.
- **Privacy check.** `npm run check:private` fails if a file that git would publish
  contains your personal data or a secret.

It does not scrape LinkedIn, Indeed or other sites whose terms forbid it.

The visa rules in `src/visa.ts` are a reading aid, not legal advice. Check gov.uk.

Planned: a list of the applications you sent and their status.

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
npm run jobs:rank                         # best matches first
npm run jobs:show -- 42                   # print one advert
npm run apply:prepare -- 42               # CV and cover letter for that advert
npm run apply:open -- 42 --check          # which questions would be left? Sends nothing
npm run apply:open -- 42                  # fill in the form, then you submit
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
