import { expect, it } from "vitest";
import { renderCv } from "../src/cv/html.ts";
import { htmlToPdf } from "../src/cv/pdf.ts";
import { tailor } from "../src/cv/tailor.ts";
import { loadProfile } from "../src/profile.ts";

const contact = {
  name: "Şule <b>Işık</b>",
  email: "sule@example.com",
  phone: "+44 7700 900123",
  location: "Leeds, UK",
};
const cv = tailor(loadProfile("profile.example.yaml"), "", "2026-01");

it("escapes text and joins the dates of a promotion", () => {
  const html = renderCv(contact, cv);
  expect(html).toContain("Şule &lt;b&gt;Işık&lt;/b&gt;");
  expect(html).toContain("Mar 2024 – Present");
  expect(html).toContain("Sep 2022 – Mar 2024");
});

it("counts the pages of a real PDF", { timeout: 60_000 }, async () => {
  const one = await htmlToPdf(renderCv(contact, cv));
  expect(one.pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(one.pages).toBe(1);
  const three = await htmlToPdf('<p style="break-after:page">1<p style="break-after:page">2<p>3');
  expect(three.pages).toBe(3);
});
