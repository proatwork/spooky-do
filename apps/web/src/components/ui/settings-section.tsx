/**
 * One group of settings (feature 002 FR-010): its title and a short explanation on the left and
 * its controls on the right from `md` up, stacked on narrow screens.
 */
import { type ReactNode, useId } from "react";

export function SettingsSection({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="grid gap-4 border-t border-line py-8 first:border-t-0 first:pt-0 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:gap-10"
    >
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-base font-semibold text-ink">
          {title}
        </h2>
        {description ? <p className="text-sm text-muted">{description}</p> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </section>
  );
}
