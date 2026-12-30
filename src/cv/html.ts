import type { Contact } from "../env.ts";
import type { TailoredCv } from "./tailor.ts";

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
export function formatMonth(value: string): string {
  const [year, month] = value.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

const link = (url: string) =>
  `<a href="${esc(url)}">${esc(url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""))}</a>`;

const CSS = `
@page { size: A4; margin: 14mm 16mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 10pt/1.38 Arial, "Liberation Sans", sans-serif; color: #1a1a1a; }
h1 { margin: 0; font-size: 20pt; line-height: 1.15; }
.headline { margin: 1mm 0; font-size: 11.5pt; color: #1f4e5f; }
.contact { color: #444; }
h2 { margin: 4.5mm 0 1.5mm; padding-bottom: .7mm; border-bottom: .3mm solid #1f4e5f; font-size: 11.5pt; color: #1f4e5f; break-after: avoid; }
h3 { margin: 2.5mm 0 0; font-size: 10.5pt; break-after: avoid; }
.row { display: flex; justify-content: space-between; gap: 6mm; break-after: avoid; }
.row span:last-child { white-space: nowrap; color: #444; }
p { margin: 0 0 1mm; }
ul { margin: 1mm 0 0; padding-left: 4.5mm; }
li { margin-bottom: .7mm; break-inside: avoid; }
a { color: inherit; text-decoration: none; }
`;

export function renderCv(contact: Contact, cv: TailoredCv): string {
  const contactLine = [
    esc(contact.location),
    esc(contact.phone),
    `<a href="mailto:${esc(contact.email)}">${esc(contact.email)}</a>`,
    ...[contact.linkedin, contact.github].flatMap((url) => (url ? [link(url)] : [])),
  ].join(" | ");

  const experience = cv.experience.map((role) => {
    const titles = role.titles.map((t, i) => {
      const next = role.titles[i - 1];
      const end = next ? next.start : role.end;
      const until = end ? formatMonth(end) : "Present";
      return `<div class="row"><span>${esc(t.title)}</span><span>${formatMonth(t.start)} – ${until}</span></div>`;
    });
    const bullets = role.bullets.map((b) => `<li>${esc(b)}</li>`).join("");
    return `<h3>${esc(role.company)}, ${esc(role.location)}</h3>${titles.join("")}<ul>${bullets}</ul>`;
  });

  const projects = cv.projects.map(
    (p) => `<li><b>${esc(p.name)}</b>${p.url ? ` (${link(p.url)})` : ""}: ${esc(p.text)}</li>`,
  );

  const education = cv.education.map(
    (e) =>
      `<h3>${esc(e.school)}</h3><div class="row"><span>${esc(e.degree)}</span><span>${formatMonth(e.start)} – ${formatMonth(e.end)}</span></div>${e.details ? `<p>${esc(e.details)}</p>` : ""}`,
  );

  const section = (title: string, body: string) => (body ? `<h2>${title}</h2>${body}` : "");

  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><title>${esc(contact.name)} – CV</title><style>${CSS}</style></head>
<body>
<h1>${esc(contact.name)}</h1>
<p class="headline">${esc(cv.headline)}</p>
<p class="contact">${contactLine}</p>
${section("Profile", `<p>${esc(cv.summary)}</p>`)}
${section("Technical skills", cv.skills.map((s) => `<p><b>${esc(s.group)}:</b> ${s.labels.map(esc).join(", ")}</p>`).join(""))}
${section("Experience", experience.join(""))}
${section("Personal projects", projects.length ? `<ul>${projects.join("")}</ul>` : "")}
${section("Education", education.join(""))}
${section("Languages", cv.languages.length ? `<p>${cv.languages.map(esc).join(" | ")}</p>` : "")}
</body></html>`;
}
