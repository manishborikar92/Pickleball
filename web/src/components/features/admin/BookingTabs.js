"use client";

import { cn } from "@/lib/utils";

export function BookingTabs({ tabs, activeTab, id, tabButtons, selectTab }) {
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

  return (
    <div role="tablist" aria-label="Booking operations" className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-line bg-surface-panel p-1">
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
            "min-h-10 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-4",
            activeTab === tab ? "bg-accent text-black" : "text-muted hover:bg-surface-high hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
