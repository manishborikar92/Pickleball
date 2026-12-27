import { Button, FormField, Input, Select, Textarea } from "@/components/shared";

export function OperationsField({ label, error, as = "input", children, ...props }) {
  const Control = { input: Input, select: Select, textarea: Textarea }[as];
  return (
    <FormField label={label} error={error} required={props.required}>
      {(id, errorId) => (
        <Control id={id} error={Boolean(error)} aria-invalid={Boolean(error)} aria-describedby={errorId} {...props}>
          {children}
        </Control>
      )}
    </FormField>
  );
}

export function OperationsPagination({ path, query, pagination, onNavigate }) {
  if (!pagination?.hasNextPage && !pagination?.hasPreviousPage) return null;
  const url = (page) => {
    const params = new URLSearchParams(query);
    params.set("page", String(page));
    return `${path}?${params}`;
  };
  return (
    <nav aria-label="Results pages" className="horizontal-nav items-center gap-3">
      {pagination.hasPreviousPage && <Button variant="secondary" href={url(pagination.page - 1)} onNavigate={onNavigate}>Previous</Button>}
      <span className="text-sm text-muted">Page {pagination.page} of {Math.max(1, pagination.totalPages)}</span>
      {pagination.hasNextPage && <Button variant="secondary" href={url(pagination.page + 1)} onNavigate={onNavigate}>Next</Button>}
    </nav>
  );
}
