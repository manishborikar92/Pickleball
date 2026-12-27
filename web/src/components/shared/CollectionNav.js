import Link from "next/link";
import { ScrollableNav } from "./ScrollableNav";

export const filterItem = "min-h-11 rounded-lg border border-line bg-surface p-2.5 text-[13px] font-medium focus-visible:outline-offset-[-2px] hover:border-accent aria-[current=page]:border-accent aria-[current=page]:bg-surface-high aria-[current=page]:text-accent sm:min-h-10 sm:px-3";

export function FilterNav({ label, activeKey, children }) {
  return (
    <ScrollableNav aria-label={label} activeKey={activeKey} className="my-3 items-center gap-1.5">
      {children}
    </ScrollableNav>
  );
}

export function CollectionNav({ path, pagination, filter = "status", value = "", options = {} }) {
  const { page, limit, total } = pagination;
  const last = Math.max(1, Math.ceil(total / limit));
  function href(target, selected = value) {
    const query = new URLSearchParams();
    if (target > 1) query.set("page", target);
    if (selected) query.set(filter, selected);
    return path + (query.size ? "?" + query : "");
  }
  return (
    <FilterNav label="Collection pages" activeKey={value}>
      {Object.keys(options).length > 0 && Object.entries({ "": "All", ...options }).map(([key, label]) =>
        <Link className={filterItem} key={key} href={href(1, key)} aria-current={key === value ? "page" : undefined}>{label}</Link>
      )}
      <span className="ml-auto text-sm text-muted">{total} {total === 1 ? "record" : "records"} · Page {page} of {last}</span>
      {page > 1 && <Link className={filterItem} href={href(Math.min(last, page - 1))}>Previous</Link>}
      {page < last && <Link className={filterItem} href={href(page + 1)}>Next</Link>}
    </FilterNav>
  );
}
