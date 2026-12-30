import type { Contact } from "../env.ts";
import type { Profile } from "../profile.ts";

export interface Facts {
  contact: Contact;
  profile: Profile;
  /** Month that decides which job title is current. */
  asOf: string;
  /** Yearly salary to ask for. */
  ask?: number | undefined;
}

export interface Answer {
  text: string;
  /** What to type into a search list, in order. */
  searches?: string[];
  /** For questions with options. Exactly one option must fit, otherwise the user chooses. */
  fits: (option: string) => boolean;
}

const yes: Answer = { text: "Yes", fits: (o) => /^yes\b/i.test(o) };
const no: Answer = { text: "No", fits: (o) => /^no\b/i.test(o) };
const exactly = (text: string): Answer => ({
  text,
  fits: (o) => o.toLowerCase() === text.toLowerCase(),
});

/** Statements and consent that only the applicant can give. */
const PERSONAL_STATEMENT =
  /\b(consent|acknowledge|certify|agree|agreement|privacy|gdpr|policy|declare|i confirm|i understand)\b/i;

/** "İstanbul" and "Istanbul" are the same place. */
const plain = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i").toLowerCase().trim();

export const cleanLabel = (label: string) =>
  label
    .replace(/[*✱]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[\s:]+$/, "")
    .trim();

function workAnswer(label: string, needsSponsorship: boolean): Answer | undefined {
  // These are about another country, or about a visa the applicant already holds.
  if (/\b(current location|remain in|continue or extend|which countr|what countr)/i.test(label)) {
    return undefined;
  }
  const conditional = /^if\b/i.test(label);
  if (/\b(visa|sponsor)/i.test(label) && /\bdetails\b/i.test(label)) {
    const text = "I need employer sponsorship for a Skilled Worker visa.";
    return needsSponsorship ? { text, fits: () => false } : undefined;
  }
  if (conditional) return undefined;

  const aboutRight =
    /\b(right[ -]to[ -]work|authori[sz]ed to work|authori[sz]ation to work)\b/i.test(label);
  const without = /\bwithout\b.*\b(sponsor|restriction|visa)/i.test(label);
  if (aboutRight || without) {
    // "Are you authorised to work in Bulgaria?" is not covered by what we know.
    if (!/\b(uk|united kingdom|countr(y|ies)|locations?|role|job)\b/i.test(label)) return undefined;
    if (/\bstatus\b/i.test(label)) {
      const negative = /\b(no|not|don.?t|without|never)\b/i;
      const fits = (o: string) =>
        /\b(require|need)\b.*\b(sponsor|visa)/i.test(o) && !negative.test(o);
      return needsSponsorship
        ? { text: "I need visa sponsorship to work in the UK.", fits }
        : undefined;
    }
    return needsSponsorship
      ? { ...no, text: "No, I need visa sponsorship to work in the UK." }
      : { ...yes, text: "Yes" };
  }
  if (/\bsponsor/i.test(label) && /\b(require|need)\b/i.test(label)) {
    return needsSponsorship
      ? { ...yes, text: "Yes, I need visa sponsorship to work in the UK." }
      : { ...no, text: "No" };
  }
  return undefined;
}

/**
 * The answer to one form question, or undefined when it is not certain. A wrong answer in an
 * application is worse than an empty one, so unknown questions are left to the user.
 */
export function answerFor(rawLabel: string, facts: Facts): Answer | undefined {
  const label = cleanLabel(rawLabel);
  const { contact, profile, asOf, ask } = facts;
  const own = profile.application;
  if (!label || PERSONAL_STATEMENT.test(label)) return undefined;

  const words = contact.name.trim().split(/\s+/);
  const last = words.at(-1) ?? "";
  const first = words.slice(0, -1).join(" ") || last;
  if (/^(full |legal |your )*name$/i.test(label)) return exactly(contact.name);
  if (/^(legal )?first name$/i.test(label)) return exactly(first);
  if (/^(legal )?(last name|surname)( ?\/ ?(surname|last name))?$/i.test(label))
    return exactly(last);
  if (/^e-?mail( address)?$/i.test(label)) return exactly(contact.email);
  if (/^(mobile |tele)?(phone)( number)?$/i.test(label)) return exactly(contact.phone);

  const [city = "", ...rest] = contact.location.split(",").map((p) => p.trim());
  const countries = [
    ...(rest.length > 0 ? [rest.at(-1) ?? ""] : []),
    ...(own?.country_names ?? []),
  ];
  const country: Answer = {
    text: countries.at(-1) ?? "",
    // Phone fields print the dialling code next to the country.
    fits: (o) => {
      const name = o.replace(/\s*\(?\+[\d ]+\)?$/, "").toLowerCase();
      return countries.some((c) => c.toLowerCase() === name);
    },
  };
  if (/^(current )?location( \(city\))?$|^(current )?city$/i.test(label)) {
    // Some lists hold cities ("İstanbul, TUR"), others only countries.
    return {
      text: city,
      searches: [city, ...countries],
      fits: (o) => {
        const parts = o.split(",").map(plain);
        const inCountry = countries.some((c) => plain(c) === parts.at(-1));
        return inCountry && (parts.length === 1 || parts[0] === plain(city));
      },
    };
  }
  if (countries.length > 0) {
    if (
      /^country( of residence)?$|\bcountry\b.*\b(currently )?reside|current country of residence/i.test(
        label,
      )
    ) {
      return country;
    }
    if (
      /^are you (currently )?(located|based|living|resident) in (the )?(uk|united kingdom)\b/i.test(
        label,
      )
    ) {
      return countries.some((c) => /^(uk|united kingdom|england|scotland|wales)$/i.test(c))
        ? yes
        : no;
    }
  }

  // Before the links: "How did you hear about us? (LinkedIn, ...)".
  if (/\bhear (about|of)\b/i.test(label)) {
    if (
      !own?.heard_about ||
      /\b(employees?|who|additional)\b/i.test(label) ||
      /^if\b/i.test(label)
    ) {
      return undefined;
    }
    return {
      text: own.heard_about,
      fits: (o) =>
        /\bcareers? ?(web)?(page|site)\b|^(company|our) (careers? )?(website|site)$/i.test(o),
    };
  }
  if (label.length < 60 && /\blinked ?in\b/i.test(label) && contact.linkedin) {
    return exactly(contact.linkedin);
  }
  if (label.length < 60 && /\bgithub\b/i.test(label) && contact.github)
    return exactly(contact.github);

  const job = profile.experience.find((e) => !e.end);
  const title = job?.titles.find((t) => t.start <= asOf)?.title;
  if (
    job &&
    /^(who is your |what is your )?current( or (previous|most recent))? (company|employer)\??$/i.test(
      label,
    )
  ) {
    return exactly(job.company);
  }
  if (
    title &&
    /^(what is your )?current( or (previous|most recent))? (job )?title\??$/i.test(label)
  ) {
    return exactly(title);
  }

  if (own) {
    const work = workAnswer(label, own.needs_sponsorship);
    if (work) return work;
  }
  if (/^if\b/i.test(label)) return undefined;

  if (
    ask &&
    /\b(salary|compensation)\b/i.test(label) &&
    /\b(expect|looking|desired|require)/i.test(label)
  ) {
    if (!/\bcurrent (salary|compensation)\b/i.test(label)) {
      return exactly(`£${ask.toLocaleString("en-GB")}`);
    }
  }
  const notice =
    profile.notice_weeks !== undefined && /\bnotice period\b/i.test(label)
      ? `${profile.notice_weeks} weeks' notice`
      : undefined;
  const start =
    own?.start && /\b(earliest|start date|availability|when (can|could|would) you)\b/i.test(label)
      ? own.start
      : undefined;
  if (notice || start) return exactly([notice, start].filter(Boolean).join(". "));

  if (
    own?.gender &&
    /\bgender\b/i.test(label) &&
    !/\b(pronouns?|trans|birth|same|different)\b/i.test(label)
  ) {
    const same = { male: /^(male|man)$/i, female: /^(female|woman)$/i }[own.gender.toLowerCase()];
    return same ? { text: own.gender, fits: (o) => same.test(o) } : exactly(own.gender);
  }
  if (
    own?.ethnicity &&
    /\b(ethnicity|ethnic|race)\b/i.test(label) &&
    !/\bhispanic\b/i.test(label)
  ) {
    const wanted = new RegExp(`\\b${RegExp.escape(own.ethnicity)}\\b`, "i");
    return { text: own.ethnicity, fits: (o) => wanted.test(o) };
  }
  return undefined;
}
