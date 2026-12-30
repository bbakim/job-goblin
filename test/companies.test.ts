import { describe, expect, it, vi } from "vitest";
import { CompaniesHouse, readEmployees, shareOf } from "../src/companies/companiesHouse.ts";
import { basisOf, companyKey, lookUp, sizeOf } from "../src/companies/company.ts";
import { compareNames, looksLikeAgency } from "../src/companies/names.ts";
import { parseSponsors, SponsorIndex } from "../src/companies/sponsors.ts";
import { CompanyStore } from "../src/companies/store.ts";

const CSV = `Organisation Name,Town/City,County,Type & Rating,Route
Monzo Bank Ltd,London,,Worker (A rating),Skilled Worker
"Smith, Jones ""SJ"" Ltd",Leeds,,Worker (A rating),Skilled Worker
Roofoods Ltd t/a Deliveroo,London,,Worker (A rating),Skilled Worker
Transfer Only Ltd,York,,Worker (A rating),Global Business Mobility: Senior or Specialist Worker
Late Payer Ltd,York,,Worker (B rating),Skilled Worker
Griffin Bank Ltd,London,,Worker (A rating),Skilled Worker
Griffin Services Ltd,Hull,,Worker (A rating),Skilled Worker
`;
const nothing = { legalNames: {}, agencies: [] };
const sponsors = new SponsorIndex(parseSponsors(CSV));

describe("names", () => {
  it.each([
    ["Monzo", "MONZO BANK LIMITED", "similar"],
    ["Snyk", "Snyk Limited", "same"],
    ["AutoTrader", "Auto Trader (UK) Ltd", "same"],
    ["Griffin", "Griffin Care Homes Limited", "different"],
    ["Tide", "Tidewater Marine UK Ltd", "different"],
    ["", "Ltd", "different"],
  ])("%s / %s: %s", (a, b, fit) => expect(compareNames(a, b)).toBe(fit));

  it("spots agencies by name or by what most adverts say", () => {
    expect(looksLikeAgency("Acme Recruitment", [])).toBe(true);
    expect(looksLikeAgency("Oscar", ["Our client is a bank", "My client needs Java"])).toBe(true);
    expect(looksLikeAgency("Acme", ["We work with our client", "We build", "Join us"])).toBe(false);
  });
});

describe("sponsor register", () => {
  it("reads quoted names and keeps only Skilled Worker sponsors", () => {
    expect(parseSponsors(CSV).map((s) => s.name)).toContain('Smith, Jones "SJ" Ltd');
    expect(sponsors.find("Transfer Only").fit).toBe("none");
  });
  it("finds trading names and does not choose between two companies", () => {
    expect(sponsors.find("Deliveroo").found[0]?.name).toContain("Roofoods");
    expect(sponsors.find("Griffin")).toMatchObject({ fit: "unclear", found: [{}, {}] });
  });
  it("fails loudly when the file format changes", () => {
    expect(() => parseSponsors("Name,Route\nA,Skilled Worker")).toThrow("Organisation Name");
  });
});

describe("Companies House", () => {
  it("reads employees and share ranges", () => {
    const tag = (v: string) =>
      `<ix:nonFraction contextRef="C" name="core:AverageNumberEmployeesDuringPeriod">${v}</ix:nonFraction>`;
    expect(readEmployees(tag("1,204") + tag("990"))).toBe(1204);
    expect(readEmployees(tag("-"))).toBeUndefined();
    expect(readEmployees("<p>28 employees</p>")).toBeUndefined();
    expect(
      shareOf(["voting-rights-25-to-50-percent", "ownership-of-shares-75-to-100-percent"]),
    ).toBe("75-100%");
  });

  const house = (routes: Record<string, unknown>) => {
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const { pathname } = new URL(String(input));
      return pathname in routes
        ? Response.json(routes[pathname])
        : new Response("", { status: 404 });
    });
    return new CompaniesHouse("key", fetcher);
  };
  const item = (title: string, company_number: string, company_status = "active") => ({
    title,
    company_number,
    company_status,
  });
  const routes = {
    "/search/companies": {
      items: [item("MONZO BANK LIMITED", "1", "dissolved"), item("MONZO BANK LIMITED", "2")],
    },
    "/company/2": {
      company_name: "MONZO BANK LIMITED",
      sic_codes: ["64191"],
      accounts: { last_accounts: { type: "full" } },
    },
    "/company/2/persons-with-significant-control": {
      items: [
        { name: "Old", ceased: true },
        { name: "Parent Ltd", natures_of_control: ["ownership-of-shares-75-to-100-percent"] },
      ],
    },
  };
  const ad = (company: string, description = "We build", board = "search") => ({
    company,
    description,
    board,
  });

  it("joins the licence with the active company and its owners", async () => {
    const company = await lookUp(
      "monzo",
      [ad("Monzo", "", "monzo")],
      { legalNames: { monzo: "Monzo Bank Ltd" }, agencies: [] },
      sponsors,
      house(routes),
    );
    expect(company).toMatchObject({
      match: "confirmed",
      sponsor: "yes",
      record: { number: "2", owners: ["Parent Ltd (75-100%)"], directors: [] },
    });
    expect(sizeOf(company.record)).toBe("medium or large");
  });
  it("calls a match by name only likely", async () => {
    expect((await lookUp("monzo", [ad("Monzo")], nothing, sponsors, house(routes))).match).toBe(
      "likely",
    );
  });
  it("does not trust a namesake without a licence", async () => {
    const routes = { "/search/companies": { items: [item("ORBITAL LIMITED", "9")] } };
    const company = await lookUp("orbital", [ad("Orbital")], nothing, sponsors, house(routes));
    expect(company).toMatchObject({
      match: "unclear",
      sponsor: "not-found",
      candidates: ["ORBITAL LIMITED 9"],
    });
    expect(company.record).toBeUndefined();
  });
  it("recognises an agency by its sector even without a licence", async () => {
    const routes = {
      "/search/companies": { items: [item("PROFILE 29 LTD", "7")] },
      "/company/7": { company_name: "PROFILE 29 LTD", sic_codes: ["78109"] },
    };
    const company = await lookUp(
      "profile 29",
      [ad("Profile 29")],
      nothing,
      sponsors,
      house(routes),
    );
    expect(company.match).toBe("agency");
  });
  it("does not take a small firm from another trade for a software employer", async () => {
    const shop = {
      ...routes,
      "/company/2": {
        company_name: "M",
        sic_codes: ["46310"],
        accounts: { last_accounts: { type: "micro-entity" } },
      },
    };
    expect(await lookUp("monzo", [ad("Monzo")], nothing, sponsors, house(shop))).toMatchObject({
      match: "unclear",
      sponsor: "unclear",
    });
  });
  it("uses the list of known agencies", async () => {
    const facts = { legalNames: {}, agencies: ["noir"] };
    expect((await lookUp("noir", [ad("Noir")], facts, sponsors, house({}))).match).toBe("agency");
  });
  it("lists candidates instead of guessing", async () => {
    const company = await lookUp("griffin", [ad("Griffin")], nothing, sponsors, house({}));
    expect(company).toMatchObject({ match: "unclear", sponsor: "unclear" });
    expect(company.candidates).toHaveLength(2);
  });
  it("marks a rating other than A, a missing licence and an agency", async () => {
    expect(
      (await lookUp("late payer", [ad("Late Payer")], nothing, sponsors, house({}))).sponsor,
    ).toBe("not-a-rated");
    expect(await lookUp("nobody", [ad("Nobody")], nothing, sponsors, house({}))).toMatchObject({
      match: "none",
      sponsor: "not-found",
    });
    expect((await lookUp("x", [ad("X Staffing")], nothing, sponsors, house({}))).match).toBe(
      "agency",
    );
    const sic78 = { ...routes, "/company/2": { company_name: "M", sic_codes: ["78109"] } };
    expect((await lookUp("monzo", [ad("Monzo")], nothing, sponsors, house(sic78))).match).toBe(
      "agency",
    );
  });
  it("reports a refused key instead of an unknown company", async () => {
    const refused = new CompaniesHouse("bad", async () => new Response("", { status: 401 }));
    await expect(refused.findByName("Acme")).rejects.toThrow("HTTP 401");
  });
});

it("sizes a company by its employees first, but ignores zero", () => {
  const record = {
    number: "1",
    legalName: "A",
    sic: [],
    owners: [],
    directors: [],
    accountsType: "micro-entity",
  };
  expect(sizeOf({ ...record, employees: { count: 60, date: "2026" } })).toBe("medium");
  expect(sizeOf({ ...record, employees: { count: 0, date: "2026" } })).toBe("micro");
  expect(sizeOf(undefined)).toBe("unknown");
});

it("stores companies and lets both lists expire", () => {
  const store = new CompanyStore(":memory:");
  const day = 86_400_000;
  expect(store.sponsors(7)).toBeUndefined();
  store.saveSponsors(parseSponsors(CSV), 100 * day);
  expect(store.sponsors(7, 101 * day)).toHaveLength(6);
  expect(store.sponsors(7, 108 * day)).toBeUndefined();
  store.save(
    { key: "a", name: "A", match: "none", sponsor: "not-found", candidates: [] },
    100 * day,
  );
  expect(store.companies(30, 101 * day).has("a")).toBe(true);
  expect(store.companies(30, 131 * day).has("a")).toBe(false);
});

it("keys boards by board and job sites by company name", () => {
  expect(companyKey({ board: "monzo", company: "Monzo" })).toBe("monzo");
  expect(companyKey({ board: "search", company: "AJ Bell Ltd" })).toBe("aj bell");
});

it("notices when companies.yaml changes for one employer", () => {
  const facts = { legalNames: { citi: "Citigroup Global Markets Limited" }, agencies: ["noir"] };
  expect(basisOf("citi", facts)).not.toBe(basisOf("citi", { legalNames: {}, agencies: [] }));
  expect(basisOf("noir", facts)).toBe("agency");
  expect(basisOf("monzo", facts)).toBe("");
});
