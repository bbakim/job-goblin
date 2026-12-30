import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { z } from "zod";

const optionalUrl = z.preprocess((v) => (v === "" ? undefined : v), z.url().optional());

const contactSchema = z.object({
  CONTACT_NAME: z.string().trim().min(1),
  CONTACT_EMAIL: z.email(),
  CONTACT_PHONE: z.string().trim().min(5),
  CONTACT_LOCATION: z.string().trim().min(1),
  LINKEDIN_URL: optionalUrl,
  GITHUB_URL: optionalUrl,
});

export interface Contact {
  name: string;
  email: string;
  phone: string;
  location: string;
  linkedin?: string | undefined;
  github?: string | undefined;
}

export function parseContact(env: Record<string, string | undefined>): Contact {
  const result = contactSchema.safeParse(env);
  if (!result.success) {
    // Name the variables only: their values are personal data.
    const names = [...new Set(result.error.issues.map((i) => i.path.join(".")))];
    throw new Error(`Missing or invalid in .env: ${names.join(", ")} (see .env.example)`);
  }
  const e = result.data;
  return {
    name: e.CONTACT_NAME,
    email: e.CONTACT_EMAIL,
    phone: e.CONTACT_PHONE,
    location: e.CONTACT_LOCATION,
    linkedin: e.LINKEDIN_URL,
    github: e.GITHUB_URL,
  };
}

export function loadContact(path = ".env"): Contact {
  if (existsSync(path)) loadEnvFile(path);
  return parseContact(process.env);
}
