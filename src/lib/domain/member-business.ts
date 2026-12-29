// A Member's own business — Firm Name, Deals In, Experience, social profiles. All optional,
// entered on Add Member and changed later through Edit details.

export const DEALS_IN = [
  { value: "RESIDENTIAL", label: "Residential" },
  { value: "COMMERCIAL", label: "Commercial" },
  { value: "AGRICULTURE", label: "Agriculture" },
  { value: "RENTAL", label: "Rental" },
] as const;

/** Stored as the band's value, or as the years typed under Other ("7"). */
export const EXPERIENCE_BANDS = [
  { value: "1-5", label: "1–5 years" },
  { value: "5-10", label: "5–10 years" },
  { value: "10+", label: "Above 10 years" },
] as const;

/** Only known Deals In values survive, each once, in the list's order. */
export function cleanDealsIn(values: string[]): string[] {
  return DEALS_IN.map((d) => d.value).filter((v) => values.includes(v));
}

/** A band, or Other's years (0–99); blank means not recorded. Throws on anything else. */
export function cleanExperience(band: string, years: string): string | null {
  if (!band) return null;
  if (band !== "OTHER") {
    if (!EXPERIENCE_BANDS.some((b) => b.value === band)) throw new Error("Choose an Experience from the list.");
    return band;
  }
  const typed = years.trim();
  if (!/^\d{1,2}$/.test(typed)) throw new Error("Experience under Other is years in up to two digits.");
  return String(Number(typed));
}

/** The raw form values, as Add Member and Edit details send them. */
export type MemberBusinessInput = {
  firmName: string;
  dealsIn: string[];
  experienceBand: string;
  experienceYears: string;
} & Record<keyof Socials, string>;

/** The Person columns these fields write. Throws on a social that is not a link or handle. */
export function cleanMemberBusiness(i: MemberBusinessInput) {
  const social = (key: keyof Socials) => {
    if (!i[key].trim()) return null;
    const url = socialUrl(key, i[key]);
    if (!url) throw new Error(`Paste the ${SOCIALS.find((s) => s.key === key)!.label} profile link, or leave it blank.`);
    return url;
  };
  return {
    instagram: social("instagram"),
    facebook: social("facebook"),
    youtube: social("youtube"),
    // Member details are kept in capitals (owner, 17 Nov 2026).
    firmName: i.firmName.trim().toUpperCase() || null,
    dealsIn: cleanDealsIn(i.dealsIn),
    businessExperience: cleanExperience(i.experienceBand, i.experienceYears),
  };
}

/** A Member's social profiles, in the order they are shown (owner, 29 Dec 2026). */
export const SOCIALS = [
  { key: "instagram", label: "Instagram", page: "https://www.instagram.com/", hosts: ["instagram.com"] },
  { key: "facebook", label: "Facebook", page: "https://www.facebook.com/", hosts: ["facebook.com", "fb.com", "fb.me"] },
  { key: "youtube", label: "YouTube", page: "https://www.youtube.com/@", hosts: ["youtube.com", "youtu.be"] },
] as const;

export type Socials = Record<(typeof SOCIALS)[number]["key"], string | null>;

/**
 * The page a typed link or @handle opens, or null when it is neither. Only the
 * site's own address passes, so what is on file can never send staff elsewhere.
 */
export function socialUrl(key: keyof Socials, typed: string): string | null {
  const { page, hosts } = SOCIALS.find((s) => s.key === key)!;
  const text = typed.trim();
  if (/^@?[\p{L}\p{M}\p{N}_.-]+$/u.test(text)) return page + encodeURIComponent(text.replace("@", ""));
  try {
    const url = new URL(`https://${text.replace(/^https?:\/\//i, "")}`);
    const ours = hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
    return ours && url.pathname.length > 1 ? url.href : null;
  } catch {
    return null;
  }
}

export function dealsInLabel(values: string[]): string {
  return DEALS_IN.filter((d) => values.includes(d.value)).map((d) => d.label).join(", ");
}

export function experienceLabel(value: string | null): string {
  if (!value) return "";
  const band = EXPERIENCE_BANDS.find((b) => b.value === value);
  if (band) return band.label;
  return value === "1" ? "1 year" : `${value} years`;
}
