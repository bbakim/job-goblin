import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseContact } from "../src/env.ts";
import { parseProfile } from "../src/profile.ts";

const example = readFileSync("profile.example.yaml", "utf8");

describe("profile", () => {
  it("accepts the example file", () => {
    expect(parseProfile(example).experience).toHaveLength(1);
  });
  it("rejects a bullet tag that is not a known skill", () => {
    expect(() => parseProfile(example.replace("[react]", "[raect]"))).toThrow('tag "raect"');
  });
  it("rejects an unknown field, so that typos do not drop content", () => {
    expect(() => parseProfile(`${example}\nlangauges: []\n`)).toThrow("langauges");
  });
});

describe("contact", () => {
  it("names the broken variables without printing their values", () => {
    const parse = () => parseContact({ CONTACT_NAME: "Alex", CONTACT_EMAIL: "not-an-email" });
    expect(parse).toThrow("CONTACT_EMAIL, CONTACT_PHONE, CONTACT_LOCATION");
    expect(parse).not.toThrow("not-an-email");
  });
});
