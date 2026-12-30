import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "use YYYY-MM");
const bullet = z.strictObject({ text: z.string().min(1), tags: z.array(z.string()).default([]) });

const profileSchema = z
  .strictObject({
    headline: z.string().min(1),
    summary: z.string().min(1),
    preferences: z.strictObject({
      years_of_experience: z.number().nonnegative(),
      /** Skill tags that matter most. */
      core_skills: z.array(z.string()).min(1),
      regions: z.array(z.enum(["London area", "Manchester area", "Birmingham area"])),
      /** Yearly salary in pounds. The visa minimum applies on top of this. */
      salary: z
        .strictObject({ min: z.number().positive(), max: z.number().positive() })
        .refine((s) => s.min <= s.max, "min must not be above max"),
    }),
    cover_letter: z.strictObject({
      /** Follows "I am applying for the ... role at ...". */
      introduction: z.string().min(1),
      /** What to say about the right to work. */
      visa: z.string().optional(),
      closing: z.string().min(1),
    }),
    /** Facts for application forms. A question about a missing one is left to the user. */
    application: z
      .strictObject({
        needs_sponsorship: z.boolean(),
        /** Other names of the home country that forms may list, such as Turkey and Türkiye. */
        country_names: z.array(z.string()).default([]),
        start: z.string().optional(),
        heard_about: z.string().optional(),
        gender: z.string().optional(),
        ethnicity: z.string().optional(),
      })
      .optional(),
    notice_weeks: z.number().int().nonnegative().optional(),
    /** tag -> how to print it, and other spellings that job adverts use */
    skills: z.record(
      z.string(),
      z.strictObject({
        label: z.string(),
        group: z.string(),
        aliases: z.array(z.string()).default([]),
        /** Match upper and lower case exactly: Go is a language, "go" is a verb. */
        exact: z.boolean().default(false),
      }),
    ),
    experience: z.array(
      z.strictObject({
        company: z.string(),
        location: z.string(),
        end: month.optional(),
        /** Newest first. A title appears once its start month is reached. */
        titles: z.array(z.strictObject({ title: z.string(), start: month })).min(1),
        /** How many bullets a tailored CV may show for this role. */
        max_bullets: z.number().int().positive().default(4),
        bullets: z.array(bullet),
      }),
    ),
    projects: z
      .array(z.strictObject({ name: z.string(), url: z.url().optional(), ...bullet.shape }))
      .default([]),
    max_projects: z.number().int().positive().default(2),
    education: z.array(
      z.strictObject({
        school: z.string(),
        degree: z.string(),
        start: month,
        end: month,
        details: z.string().optional(),
      }),
    ),
    languages: z.array(z.string()).default([]),
  })
  .superRefine((profile, ctx) => {
    const tagged = [...profile.experience.flatMap((e) => e.bullets), ...profile.projects];
    const used = [...tagged.flatMap((b) => b.tags), ...profile.preferences.core_skills];
    for (const tag of new Set(used)) {
      if (!Object.hasOwn(profile.skills, tag)) {
        ctx.addIssue({ code: "custom", message: `tag "${tag}" is not defined under skills` });
      }
    }
  });

export type Profile = z.infer<typeof profileSchema>;

export function parseProfile(yamlText: string): Profile {
  const result = profileSchema.safeParse(parse(yamlText));
  if (!result.success) throw new Error(`Invalid profile:\n${z.prettifyError(result.error)}`);
  return result.data;
}

export const loadProfile = (path: string): Profile => parseProfile(readFileSync(path, "utf8"));
