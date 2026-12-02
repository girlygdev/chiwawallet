"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export type SettingsLink = { id: string; label: string };

/**
 * The desktop Settings section menu (settings.md §1): anchor links to each
 * section card. The section nearest the top of the screen gets
 * aria-current="true" and the mint current style (accessibility checklist).
 * Without JavaScript the links still jump to their sections.
 */
export function SettingsNav({ links }: { links: SettingsLink[] }) {
  const [current, setCurrent] = useState(links[0]?.id);

  useEffect(() => {
    const sections = links.map((l) => document.getElementById(l.id)).filter((s): s is HTMLElement => s != null);
    // A thin band near the top of the screen: whichever section crosses it is current.
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) setCurrent(hit.target.id);
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    for (const s of sections) observer.observe(s);
    return () => observer.disconnect();
  }, [links]);

  return (
    <nav aria-label="Settings sections" className="sticky top-6 hidden w-52 shrink-0 self-start md:block">
      <ul className="flex flex-col gap-1">
        {links.map((l) => (
          <li key={l.id}>
            <a
              href={`#${l.id}`}
              aria-current={current === l.id ? "true" : undefined}
              onClick={() => setCurrent(l.id)}
              className={cn(
                "flex h-11 items-center rounded-[12px] px-3 text-[15px] font-bold text-text-2 outline-link hover:bg-bg focus-visible:outline-2",
                "aria-[current=true]:bg-mint aria-[current=true]:font-extrabold aria-[current=true]:text-link-hover",
              )}
            >
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
