import { describe, expect, it } from "vitest";
import {
  cleanTitle,
  displayName,
  letterHtml,
  letterText,
  writeLetter,
} from "../src/apply/letter.ts";
import type { Job } from "../src/jobs/job.ts";
import { loadProfile } from "../src/profile.ts";

const profile = loadProfile("profile.example.yaml");
const contact = {
  name: "Alex Example",
  email: "alex@example.com",
  phone: "+44 7700 900123",
  location: "Leeds",
};
const job: Job = {
  source: "lever",
  board: "acme",
  externalId: "1",
  title: "Frontend Engineer - London",
  company: "acme",
  locations: ["London"],
  description: "Acme uses React and TypeScript.",
  descriptionComplete: true,
  url: "https://example.com",
};
const input = { job, companyName: "Acme", agency: false, asOf: "2026-01" };

describe("names", () => {
  it.each([
    [
      "elevenlabs",
      "Join ElevenLabs. ElevenLabs is ... see elevenlabs.io or ELEVENLABS",
      undefined,
      "ElevenLabs",
    ],
    ["octoenergy", "We make energy green", "Octopus Energy Limited", "Octopus Energy"],
    ["airwallex", "", "Airwallex (UK) Limited", "Airwallex"],
    ["zopa", "", undefined, "Zopa"],
    ["Careers at Tide", "", undefined, "Tide"],
    ["Form3 - External", "", undefined, "Form3"],
  ])("%s", (company, text, legal, name) => expect(displayName(company, text, legal)).toBe(name));

  it.each([
    ["Java/Kotlin Software Engineer - Manchester", "Java/Kotlin Software Engineer"],
    ["Software Engineer - AI Product (London, United Kingdom)", "Software Engineer - AI Product"],
    ["Software Engineer II (Full-Stack) - Growth", "Software Engineer II (Full-Stack) - Growth"],
    ["Full-Stack Engineer", "Full-Stack Engineer"],
  ])("%s", (title, clean) => expect(cleanTitle(title)).toBe(clean));
});

describe("writeLetter", () => {
  const letter = writeLetter(profile, input);
  const text = letterText(letter, contact);

  it("names the role, the employer and only matching skills", () => {
    expect(text).toContain("the Frontend Engineer role at Acme.");
    expect(text).toContain("mentions TypeScript and React, which");
    expect(letter.points[0]).toBe("Added a React dashboard for the support team.");
  });
  it("uses only bullets from the profile and keeps the visa text as written", () => {
    const known = profile.experience.flatMap((e) => e.bullets.map((b) => b.text));
    expect(known).toEqual(expect.arrayContaining(letter.points));
    expect(letter.after[0]).toBe(profile.cover_letter.visa);
  });
  it("quotes the advert's own word for a skill", () => {
    const postgres = { ...job, description: "We run Postgres." };
    expect(letterText(writeLetter(profile, { ...input, job: postgres }), contact)).toContain(
      "mentions Postgres, which",
    );
  });
  it("does not name an agency as the employer", () => {
    const agency = letterText(writeLetter(profile, { ...input, agency: true }), contact);
    expect(agency).toContain("role you are advertising.");
    expect(agency).not.toContain("Acme");
  });
  it("works for an advert without known skills and escapes HTML", () => {
    const bare = writeLetter(profile, {
      ...input,
      job: { ...job, description: "" },
      note: "I <3 maps.",
    });
    expect(letterText(bare, contact)).not.toContain("mentions");
    expect(letterHtml(bare, contact)).toContain("I &lt;3 maps.");
  });
});
