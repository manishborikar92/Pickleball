"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export function ScrollableNav({ as: Element = "nav", activeKey, className, children, ...props }) {
  const ref = useRef(null);

  useEffect(() => {
    const row = ref.current;
    if (activeKey == null) return;
    const active = row.querySelector('[aria-selected="true"], [aria-current="page"], [aria-pressed="true"]');
    if (!active) return;

    function revealActive() {
      if (row.scrollWidth <= row.clientWidth) return;
      const left = row.getBoundingClientRect().left + row.clientLeft;
      const right = left + row.clientWidth;
      const bounds = active.getBoundingClientRect();
      const offset = bounds.left < left ? bounds.left - left : Math.max(0, bounds.right - right);
      if (offset) row.scrollBy({ left: offset, behavior: "instant" });
    }

    revealActive();
    const observer = new ResizeObserver(revealActive);
    observer.observe(row);
    observer.observe(active);
    return () => observer.disconnect();
  }, [activeKey]);

  return <Element ref={ref} className={cn("horizontal-nav", className)} {...props}>{children}</Element>;
}
