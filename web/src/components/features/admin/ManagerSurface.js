import { SectionHeader } from "@/components/shared";

/**
 * Shared layout wrapper for all admin manager views.
 * Provides consistent title, description, and child spacing.
 */
export function ManagerSurface({ title, description, children }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="px-1 sm:px-0 shrink-0">
        <SectionHeader align="left" title={title}>
          {description}
        </SectionHeader>
      </div>
      <div className="min-w-0 flex flex-col">
        {children}
      </div>
    </div>
  );
}