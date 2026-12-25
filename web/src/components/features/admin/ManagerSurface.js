import { SectionHeader } from "@/components/shared";

/**
 * Shared layout wrapper for all admin manager views.
 * Provides consistent title, description, and child spacing.
 */
export function ManagerSurface({ title, description, sections = {}, children }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="px-1 sm:px-0 shrink-0">
        <SectionHeader align="left" title={title}>
          {description}
        </SectionHeader>
      </div>
      {Object.keys(sections).length > 0 && (
        <nav aria-label="On this page" className="flex flex-wrap gap-x-5 border-b border-line">
          {Object.entries(sections).map(([id, label]) => (
            <a key={id} href={`#${id}`} className="py-3 text-sm font-semibold text-accent hover:underline">{label}</a>
          ))}
        </nav>
      )}
      <div className="min-w-0 flex flex-col">
        {children}
      </div>
    </div>
  );
}