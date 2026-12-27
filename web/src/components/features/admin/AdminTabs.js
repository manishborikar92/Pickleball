"use client";

import { useId, useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { ScrollableNav } from "@/components/shared/ScrollableNav";

export function AdminTabs({ tabs, activeTab, label, children, onSelect }) {
  const id = useId();
  const tabButtons = useRef({});
  const router = useRouter();
  const pathname = usePathname();
  const [pending, navigate] = useTransition();
  function selectTab(tab, focus = false) {
    if (tab === activeTab || pending) return;
    if (document.querySelector("form[data-admin-dirty]:not(details:not([open]) form)") && !window.confirm("Discard unsaved changes?")) {
      tabButtons.current[activeTab]?.focus();
      return;
    }
    if (focus) tabButtons.current[tab]?.focus();
    navigate(() => {
      if (onSelect) onSelect(tab);
      else router.push(pathname + "?tab=" + tab);
    });
  }
  function handleTabKey(event, index) {
    let next;
    switch (event.key) {
      case "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break;
      case "ArrowRight": next = (index + 1) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    selectTab(tabs[next].id, true);
  }

  if (tabs.length === 1) return children;
  return (
    <div className="min-w-0 space-y-4" aria-busy={pending}>
      <ScrollableNav as="div" role="tablist" aria-label={label} activeKey={activeTab} className="w-fit gap-1 rounded-xl border border-line bg-surface-panel p-1">
        {tabs.map(({ id: tab, label }, index) => (
          <button
            key={tab}
            ref={(element) => { tabButtons.current[tab] = element; }}
            id={`${id}-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            aria-controls={`${id}-panel-${tab}`}
            tabIndex={activeTab === tab ? 0 : -1}
            onClick={() => selectTab(tab)}
            onKeyDown={(event) => handleTabKey(event, index)}
            className={cn(
              "min-h-11 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent sm:px-4",
              activeTab === tab ? "bg-accent text-black" : "text-muted hover:bg-surface-high hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </ScrollableNav>
      {pending && <p role="status" className="text-sm text-muted">Loading…</p>}
      {tabs.map(({ id: tab }) => (
        <section key={tab} id={id + "-panel-" + tab} role="tabpanel" aria-labelledby={id + "-tab-" + tab}
          hidden={activeTab !== tab} tabIndex={0} className="min-w-0">
          {activeTab === tab && children}
        </section>
      ))}
    </div>
  );
}
