import { expect, it } from "vitest";
import { findLeaks } from "../src/privacy.ts";

const env = {
  CONTACT_PHONE: "+44 7700 900123",
  CONTACT_EMAIL: "alex@example.com",
  GITHUB_URL: "https://github.com/alex-example",
};

it("finds personal values in other spellings and does not repeat them", () => {
  expect(findLeaks("a.ts", "call (+44) 7700-900123", env)).toEqual(["value of CONTACT_PHONE"]);
  expect(findLeaks("a.ts", "Alex@Example.com", env)).toEqual(["value of CONTACT_EMAIL"]);
});
it("finds secrets and private files", () => {
  expect(findLeaks("a.ts", `ghp_${"a".repeat(36)}`, {})).toEqual(["GitHub token"]);
  for (const path of [".env", ".env.local", "profile.yaml", "docs/me.PDF"]) {
    expect(findLeaks(path, "", {})).toEqual(["private file type"]);
  }
});
it("allows the examples and the public GitHub account", () => {
  expect(findLeaks(".env.example", "", env)).toEqual([]);
  expect(findLeaks("profile.example.yaml", "", env)).toEqual([]);
  expect(findLeaks("README.md", "https://github.com/alex-example/job-goblin", env)).toEqual([]);
});
