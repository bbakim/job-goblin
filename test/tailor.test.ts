import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matchSkills, tailor } from "../src/cv/tailor.ts";
import { loadProfile } from "../src/profile.ts";

const profile = loadProfile("profile.example.yaml");
const frontendJob = readFileSync("fixtures/job-frontend.txt", "utf8");
const match = (text: string) => [...matchSkills(profile, text)];

describe("matchSkills", () => {
  it.each([
    ["We use Java.", ["java"]],
    ["JavaScript only", []],
    ["java/spring, postgres", ["java", "spring", "postgresql"]],
    ["ReactJS and React.js", ["react"]],
    ["You will react to incidents in springtime", ["react"]], // known limit: "react" as a verb
    ["", []],
  ])("%s", (text, expected) => {
    expect(match(text)).toEqual(expected);
  });
});

describe("tailor", () => {
  it("puts the bullets and skills that match the advert first", () => {
    const cv = tailor(profile, frontendJob, "2026-01");
    expect(cv.experience[0]?.bullets).toEqual([
      "Added a React dashboard for the support team.",
      "Built booking APIs with Spring Boot and PostgreSQL.",
    ]);
    expect(cv.skills.find((s) => s.group === "Languages")?.labels).toEqual(["TypeScript", "Java"]);
  });
  it("keeps the profile's order without an advert", () => {
    const cv = tailor(profile, "", "2026-01");
    expect(cv.experience[0]?.bullets[0]).toBe(
      "Built booking APIs with Spring Boot and PostgreSQL.",
    );
  });
  it("only uses sentences from the profile", () => {
    const known = profile.experience.flatMap((e) => e.bullets.map((b) => b.text));
    const used = tailor(profile, frontendJob, "2026-01").experience.flatMap((e) => e.bullets);
    expect(known).toEqual(expect.arrayContaining(used));
  });
  it("hides a title until it starts", () => {
    const titles = (asOf: string) =>
      tailor(profile, "", asOf).experience.flatMap((e) => e.titles.map((t) => t.title));
    expect(titles("2024-02")).toEqual(["Junior Software Engineer"]);
    expect(titles("2024-03")).toEqual(["Software Engineer", "Junior Software Engineer"]);
    expect(titles("2020-01")).toEqual([]);
  });
});
