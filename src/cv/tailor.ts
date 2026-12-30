import type { Profile } from "../profile.ts";

export interface TailoredCv {
  headline: string;
  summary: string;
  matched: string[];
  skills: { group: string; labels: string[] }[];
  experience: {
    company: string;
    location: string;
    end?: string | undefined;
    titles: { title: string; start: string }[];
    bullets: string[];
  }[];
  projects: { name: string; url?: string | undefined; text: string }[];
  education: Profile["education"];
  languages: string[];
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Skill = Profile["skills"][string];

function mentions(text: string, terms: string[], exact: boolean): boolean {
  // A trailing dot is allowed so that "We use Java." matches, but "Node.js" is not "Node".
  // "Go to market" and "Go live" are not about the language.
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${terms.map(escapeRegex).join("|")})(?![\\p{L}\\p{N}_+#]|\\.\\p{L}|(?<=\\bGo)[- ](?:to|live|beyond|above|further|ahead)\\b)`,
    exact ? "u" : "iu",
  );
  return pattern.test(text);
}

/** Finds the profile's skills in a job advert. "Java" must not match "JavaScript". */
export function matchSkills(profile: Profile, jobText: string): Set<string> {
  return new Set(
    Object.entries(profile.skills)
      .filter(([, s]) => mentions(jobText, [s.label, ...s.aliases], s.exact))
      .map(([tag]) => tag),
  );
}

/** The word the advert itself uses: "CI/CD", when the profile says "GitLab CI/CD". */
export const termInAdvert = (skill: Skill, jobText: string) =>
  [skill.label, ...skill.aliases].find((term) => mentions(jobText, [term], skill.exact));

export function pick<T extends { tags: string[] }>(
  items: T[],
  matched: Set<string>,
  max: number,
): T[] {
  const score = (item: T) => item.tags.filter((t) => matched.has(t)).length;
  // toSorted is stable, so ties keep the order written in the profile.
  return items.toSorted((a, b) => score(b) - score(a)).slice(0, max);
}

/**
 * Selects and orders what the profile already says. It never writes new text,
 * so a tailored CV cannot claim anything that is not in the profile.
 */
export function tailor(profile: Profile, jobText: string, asOf: string): TailoredCv {
  const matched = matchSkills(profile, jobText);

  const groups = new Map<string, { label: string; hit: boolean }[]>();
  for (const [tag, skill] of Object.entries(profile.skills)) {
    const group = groups.get(skill.group) ?? [];
    group.push({ label: skill.label, hit: matched.has(tag) });
    groups.set(skill.group, group);
  }

  return {
    headline: profile.headline,
    summary: profile.summary.trim(),
    matched: [...matched],
    skills: [...groups].map(([group, items]) => ({
      group,
      labels: items.toSorted((a, b) => Number(b.hit) - Number(a.hit)).map((i) => i.label),
    })),
    experience: profile.experience.flatMap((role) => {
      const titles = role.titles.filter((t) => t.start <= asOf);
      if (titles.length === 0) return [];
      return {
        company: role.company,
        location: role.location,
        end: role.end,
        titles,
        bullets: pick(role.bullets, matched, role.max_bullets).map((b) => b.text),
      };
    }),
    projects: pick(profile.projects, matched, profile.max_projects),
    education: profile.education,
    languages: profile.languages,
  };
}
