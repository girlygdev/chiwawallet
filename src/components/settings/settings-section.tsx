/**
 * One Settings card (settings.md §1): a `<section aria-labelledby>` with its
 * h2 (accessibility checklist). scroll-mt keeps the heading clear of the top
 * edge when the section menu jumps to it.
 */
export function SettingsSection({
  id,
  title,
  hint,
  children,
}: {
  id: string;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="flex scroll-mt-6 flex-col gap-4 rounded-[20px] border-[1.5px] border-line bg-surface p-[18px]"
    >
      <div className="flex flex-col gap-0.5">
        <h2 id={`${id}-title`} className="font-display text-xl font-semibold text-ink">
          {title}
        </h2>
        {hint && <p className="text-[13px] text-text-3">{hint}</p>}
      </div>
      {children}
    </section>
  );
}
