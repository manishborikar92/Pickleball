import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export function Metric({ label, value, href, icon: Icon }) {
  const Tag = href ? Link : "div";
  return (
    <Tag href={href} className="rounded-xl border border-line bg-surface-panel p-4 shadow-sm sm:p-5">
      <div className="flex items-center gap-2 text-xs font-medium text-muted sm:text-sm">
        {Icon && <Icon size={16} className="shrink-0 text-accent" aria-hidden="true" />}
        {label}
        {href && <ArrowUpRight size={14} aria-hidden="true" className="ml-auto shrink-0" />}
      </div>
      <p className="mt-3 text-accent text-xl font-bold tracking-tight sm:text-2xl">{value}</p>
    </Tag>
  );
}
