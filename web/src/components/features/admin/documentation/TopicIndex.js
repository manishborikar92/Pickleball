"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Search, X } from "lucide-react";
import { Input, Button } from "@/components/shared";
import { searchTopics } from "@/lib/admin-documentation/search";

export function TopicIndex({ index, current }) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(!current);
  const matches = searchTopics(index, query);
  const groups = [...new Set(matches.map(item => item.group))];

  return (
    <nav aria-label="Documentation topics" className="min-w-0 xl:sticky xl:top-24 xl:max-h-[calc(100dvh-7rem)] xl:overflow-y-auto xl:pr-3">
      <button type="button" aria-expanded={expanded} aria-controls="guide-index"
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-line bg-surface-panel px-4 text-sm font-bold xl:hidden"
        onClick={() => setExpanded(!expanded)}>
        Browse and search topics <ChevronDown aria-hidden="true" size={18} className={expanded ? "rotate-180" : ""} />
      </button>
      <div id="guide-index" className={expanded ? "mt-3 xl:mt-0" : "hidden xl:block"}>
        <Input type="search" aria-label="Search documentation" placeholder="Search documentation" icon={Search}
          value={query} onChange={event => setQuery(event.target.value)} maxLength={100} autoComplete="off" />
        <div className="mt-2 flex items-center justify-between gap-2 text-sm text-muted">
          <span role="status">{matches.length === 0 ? "No matching topics" : matches.length + (matches.length === 1 ? " topic" : " topics")}</span>
          {query && <Button variant="ghost" className="px-2" onClick={() => setQuery("")}>
            <X size={16} aria-hidden="true" />Clear
          </Button>}
        </div>
        {groups.map(group => (
          <section key={group} className="mt-5">
            <h2 className="mb-1 text-sm font-bold text-muted">{group}</h2>
            <ul className="space-y-0.5">
              {matches.filter(item => item.group === group).map(({ id, title }) => (
                <li key={id}>
                  <Link href={"/admin/documentation?topic=" + id} prefetch={false}
                    aria-current={current === id ? "page" : undefined}
                    className="flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-medium hover:bg-surface-high aria-[current=page]:bg-surface-high aria-[current=page]:text-accent">
                    {title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
}
