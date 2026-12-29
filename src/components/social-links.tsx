// A Member's Instagram, Facebook and YouTube as icons, each opening its page
// in a new tab (owner, 29 Dec 2026). Icons only: the link is the tooltip.

import { SOCIALS, socialUrl, type Socials } from "@/lib/domain/member-business";

export function SocialLinks({ socials }: { socials: Socials }) {
  return (
    <span className="inline-flex items-center gap-1">
      {SOCIALS.map((s) => {
        const typed = socials[s.key];
        if (!typed) return null;
        return (
          // No href when what is on file is not a link: the icon still shows it is there.
          <a
            key={s.key}
            href={socialUrl(s.key, typed) ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            title={typed}
            className="rounded-md p-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 max-md:p-1.5"
          >
            <img src={`/social/${s.key}.svg`} alt={s.label} className="h-[18px] w-[18px]" />
          </a>
        );
      })}
    </span>
  );
}
