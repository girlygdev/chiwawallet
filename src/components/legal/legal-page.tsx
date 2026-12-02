import { ArrowLeft, ChevronDown } from "lucide-react";
import Link from "next/link";
import { Logo, Wordmark } from "@/components/auth/logo";
import { lastUpdated } from "@/lib/legal";
import type { LegalBlock, LegalDoc } from "@/lib/legal-content";
import { cn } from "@/lib/utils";

const DOCS = [
  { href: "/privacy", label: "Privacy Notice" },
  { href: "/terms", label: "Terms of Use" },
] as const;

// Body text: 15px, line height 1.6 (legal.md §5).
const TEXT = "text-[15px] leading-[1.6] text-text-2";

/**
 * The Privacy Notice and Terms pages (legal.md §1, task 8d). Public: no login.
 * Phones: a back arrow, the short version, then numbered <details> sections,
 * closed. Desktop: a top bar with Privacy | Terms, a sticky "On this page"
 * list, and every section open. Both layouts are in the HTML; CSS shows one,
 * and the hidden one is out of the accessibility tree (display: none).
 * The logo and back arrow go to `/`, which sends people to Log in or the
 * Dashboard.
 */
export function LegalPage({ doc, href }: { doc: LegalDoc; href: (typeof DOCS)[number]["href"] }) {
  const other = DOCS.find((d) => d.href !== href)!;
  const updated = `Last updated ${lastUpdated()}`;

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      {/* Desktop top bar */}
      <header className="hidden items-center justify-between gap-4 border-b border-line bg-surface px-8 py-4 md:flex">
        <Link href="/" className="flex items-center gap-2 rounded-md outline-link focus-visible:outline-2">
          <Logo size={36} decorative />
          <Wordmark className="text-xl leading-none" />
        </Link>
        <nav aria-label="Legal">
          <ul className="flex gap-1">
            {DOCS.map((d) => (
              <li key={d.href}>
                <Link
                  href={d.href}
                  aria-current={d.href === href ? "page" : undefined}
                  className="flex h-11 items-center rounded-[12px] px-3.5 text-[15px] font-bold text-text-2 outline-link hover:bg-bg focus-visible:outline-2 aria-[current=page]:bg-mint aria-[current=page]:font-extrabold aria-[current=page]:text-link-hover"
                >
                  {d.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      {/* Phones */}
      <main className="flex flex-col gap-4 px-4 py-4 md:hidden">
        <div className="flex flex-col gap-1">
          <Link
            href="/"
            aria-label="Back to Chiwawallet"
            className="-ml-2.5 flex size-11 items-center justify-center rounded-md text-ink outline-link focus-visible:outline-2"
          >
            <ArrowLeft aria-hidden size={24} />
          </Link>
          <h1 className="font-display text-[28px] leading-[1.15] font-semibold text-ink">{doc.title}</h1>
          <p className="text-[13px] text-text-3">{updated}</p>
        </div>
        <ShortVersion items={doc.short} />
        <div className="flex flex-col gap-2">
          {doc.sections.map((s, i) => (
            <details key={s.id} className="group rounded-2xl border-[1.5px] border-line bg-surface">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-extrabold text-ink outline-link focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                {i + 1}. {s.title}
                <ChevronDown aria-hidden size={20} className="shrink-0 text-text-3 transition-transform group-open:rotate-180" />
              </summary>
              <div className="flex flex-col gap-3 px-4 pb-4">
                <Blocks body={s.body} />
              </div>
            </details>
          ))}
        </div>
        <OtherDoc other={other} />
      </main>

      {/* Desktop */}
      <main className="mx-auto hidden w-full max-w-6xl gap-10 px-8 py-10 md:flex">
        <nav aria-label="On this page" className="sticky top-10 w-56 shrink-0 self-start">
          <p className="mb-2 text-[13px] font-extrabold tracking-wide text-text-3 uppercase">On this page</p>
          <ol className="flex flex-col gap-0.5">
            {doc.sections.map((s, i) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="flex min-h-11 items-center rounded-[12px] px-3 text-sm font-bold text-text-2 outline-link hover:bg-surface focus-visible:outline-2"
                >
                  {i + 1}. {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <article className="flex max-w-[720px] min-w-0 flex-1 flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-[36px] leading-[1.1] font-semibold text-ink">{doc.title}</h1>
            <p className="text-sm text-text-3">{updated}</p>
          </div>
          <ShortVersion items={doc.short} />
          {doc.sections.map((s, i) => (
            // tabIndex -1: the "On this page" links move focus to the section (legal.md §5).
            <section key={s.id} id={s.id} tabIndex={-1} aria-labelledby={`${s.id}-title`} className="flex scroll-mt-10 flex-col gap-3 outline-none">
              <h2 id={`${s.id}-title`} className="font-display text-[22px] font-semibold text-ink">
                {i + 1}. {s.title}
              </h2>
              <Blocks body={s.body} />
            </section>
          ))}
          <OtherDoc other={other} />
        </article>
      </main>
    </div>
  );
}

function ShortVersion({ items }: { items: string[] }) {
  return (
    <section aria-label="The short version" className="flex items-start gap-4 rounded-[20px] bg-mint p-4 md:p-5">
      <Logo size={48} decorative className="hidden sm:inline-flex" />
      <div className="flex flex-col gap-2">
        <h2 className="font-display text-lg font-semibold text-ink">The short version</h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-[15px] leading-[1.6] text-ink">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Blocks({ body }: { body: LegalBlock[] }) {
  return body.map((block, i) =>
    typeof block === "string" ? (
      <p key={i} className={TEXT}>
        {block}
      </p>
    ) : (
      <ul key={i} className={cn(TEXT, "flex list-disc flex-col gap-1 pl-5")}>
        {block.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    ),
  );
}

function OtherDoc({ other }: { other: (typeof DOCS)[number] }) {
  return (
    <p className="pt-2 text-[15px] text-text-2">
      Also read the{" "}
      <Link href={other.href} className="font-extrabold text-link underline-offset-2 hover:underline">
        {other.label}
      </Link>
      .
    </p>
  );
}
