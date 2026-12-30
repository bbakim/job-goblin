import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "use YYYY-MM");
const bullet = z.strictObject({ text: z.string().min(1), tags: z.array(z.string()).default([]) });

const profileSchema = z
  .strictObject({
    headline: z.string().min(1),
    summary: z.string().min(1),
    notice_weeks: z.number().int().nonnegative().optional(),
    /** tag -> how to print it, and other spellings that job adverts use */
    skills: z.record(
      z.string(),
      z.strictObject({
        label: z.string(),
        group: z.string(),
        aliases: z.array(z.string()).default([]),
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
    for (const tag of new Set(tagged.flatMap((b) => b.tags))) {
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
