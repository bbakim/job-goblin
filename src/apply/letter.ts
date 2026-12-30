import { esc } from "../cv/html.ts";
import { matchSkills, pick, termInAdvert } from "../cv/tailor.ts";
import type { Contact } from "../env.ts";
import type { Job } from "../jobs/job.ts";
import type { Profile } from "../profile.ts";

/**
 * Job boards often give only a handle such as "elevenlabs". Prefers the spelling the advert
 * uses, then the registered name, then the handle with a capital letter.
 */
export function displayName(company: string, description: string, legalName?: string): string {
  const name = company
    .replace(/^careers at\s+/i, "")
    .replace(/\s+-\s+external$/i, "")
    .replace(/[®™]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (name !== name.toLowerCase()) return name;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const counts = new Map<string, number>();
  for (const [word] of description.matchAll(
    new RegExp(`(?<![\\w@/.-])${escaped}(?![\\w-]|\\.\\w)`, "gi"),
  )) {
    if (word !== word.toLowerCase()) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const [best] = [...counts].sort((a, b) => b[1] - a[1]);
  if (best) return best[0];
  const registered = legalName?.replace(
    /[\s,]*(\(uk\)|\buk\b)?[\s,]*\b(ltd|limited|plc|llp)\b\.?$/i,
    "",
  );
  return registered?.trim() || name.charAt(0).toUpperCase() + name.slice(1);
}

const PLACE =
  "(?:hybrid|remote|onsite|on-site|london|manchester|birmingham|uk|united kingdom|england|[\\s,/&-])+";
/** "Java Engineer - London" -> "Java Engineer". Keeps parts that are not a place. */
export const cleanTitle = (title: string) =>
  title
    .replace(new RegExp(`\\s*\\(${PLACE}\\)`, "gi"), "")
    .replace(new RegExp(`\\s*[-–|,]\\s+${PLACE}\\.?$`, "i"), "")
    .replace(/\s+/g, " ")
    .trim();

const list = new Intl.ListFormat("en-GB", { type: "conjunction" });

export interface LetterInput {
  job: Job;
  companyName: string;
  /** An agency hides the employer, so "at <agency>" would be wrong. */
  agency: boolean;
  asOf: string;
  /** One or two own sentences about this employer. */
  note?: string | undefined;
}
export interface Letter {
  greeting: string;
  before: string[];
  points: string[];
  after: string[];
  signOff: string;
}

/** Fills a fixed frame with sentences from the profile. It makes no claims of its own. */
export function writeLetter(profile: Profile, input: LetterInput): Letter {
  const { job, companyName, agency, asOf } = input;
  const own = profile.cover_letter;
  const text = `${job.title}\n${job.description}`;
  const matched = matchSkills(profile, text);
  const core = profile.preferences.core_skills.filter((t) => matched.has(t));
  const skills = [...core, ...[...matched].filter((t) => !core.includes(t))]
    .slice(0, 5)
    .flatMap((t) => {
      const skill = profile.skills[t];
      return (skill && termInAdvert(skill, text)) ?? [];
    });
  const bullets = profile.experience
    .filter((role) => role.titles.some((t) => t.start <= asOf))
    .flatMap((role) => role.bullets);

  const role = cleanTitle(job.title);
  const opening = agency
    ? `I am applying for the ${role} role you are advertising.`
    : `I am applying for the ${role} role at ${companyName}.`;
  const skillLine =
    skills.length > 0
      ? `Your advert mentions ${list.format(skills)}, which I have worked with. Some relevant work from my CV:`
      : "Some relevant work from my CV:";
  return {
    greeting: "Dear Hiring Team,",
    before: [
      `${opening} ${own.introduction.trim()}`,
      ...(input.note ? [input.note.trim()] : []),
      skillLine,
    ],
    points: pick(bullets, matched, 3).map((b) => b.text),
    after: [own.visa, own.closing].flatMap((p) => (p?.trim() ? [p.trim()] : [])),
    signOff: "Kind regards,",
  };
}

export function letterText(letter: Letter, contact: Contact): string {
  return [
    letter.greeting,
    ...letter.before,
    letter.points.map((p) => `- ${p}`).join("\n"),
    ...letter.after,
    `${letter.signOff}\n${contact.name}`,
  ].join("\n\n");
}

const CSS = `
@page { size: A4; margin: 20mm 22mm; }
body { margin: 0; font: 10.5pt/1.5 Arial, "Liberation Sans", sans-serif; color: #1a1a1a; }
h1 { margin: 0; font-size: 17pt; line-height: 1.2; }
.contact { margin: 1mm 0 9mm; padding-bottom: 3mm; border-bottom: .3mm solid #1f4e5f; color: #444; font-size: 9.5pt; }
p { margin: 0 0 3.5mm; }
ul { margin: 0 0 3.5mm; padding-left: 5mm; }
li { margin-bottom: 1.5mm; }
`;

export function letterHtml(letter: Letter, contact: Contact): string {
  const paragraphs = (items: string[]) => items.map((p) => `<p>${esc(p)}</p>`).join("");
  const line = [contact.location, contact.phone, contact.email].map(esc).join(" | ");
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><title>${esc(contact.name)} – Cover letter</title><style>${CSS}</style></head>
<body><h1>${esc(contact.name)}</h1><p class="contact">${line}</p>
<p>${esc(letter.greeting)}</p>${paragraphs(letter.before)}
<ul>${letter.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
${paragraphs(letter.after)}<p>${esc(letter.signOff)}<br>${esc(contact.name)}</p></body></html>`;
}
