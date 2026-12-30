"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, FormAlert, useToast } from "@/components/shared";
import { deleteScheduleException, reloadScheduleException, saveScheduleException } from "@/lib/actions/adminOperations";
import { exceptionChanges, exceptionDraft, exceptionInput, rebaseExceptionDraft } from "@/lib/dateExceptions";
import { exceptionSchema } from "@/lib/schemas/admin-operations";
import { OperationsField, OperationsPagination } from "./OperationsFields";
import { useInlineEditor } from "./useInlineEditor";

const effects = { closed: "Close for the day", modified_hours: "Change operating hours", blocked: "Close for part of the day" };
const path = "/admin/schedule";

function courtName(courts, id) {
  if (id === null) return "All courts";
  return courts.find(court => court.id === id)?.name || "Retired court";
}

function describeException(row, courts) {
  return [
    row.exception_date,
    courtName(courts, row.court_id),
    effects[row.exception_type],
    ...(row.open_time && row.close_time && row.exception_type !== "closed" ? [row.open_time + "–" + row.close_time] : []),
  ].join(" · ");
}

export function DateExceptions({ calendar, exceptions, pagination, query, filterError }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [modifiedHoursWarning, setModifiedHoursWarning] = useState(null);
  const { editor, editorId, fallbackFocus, closeEditor, toggleEditor, disclosure, canLeaveEditor } = useInlineEditor(pending);

  function openEditor(event, row = null, remove = false) {
    const key = remove ? "delete:" + row.id : "exception:" + (row?.id ?? "new");
    toggleEditor(event, { key, row, remove });
  }

  function onSaved(result) {
    setModifiedHoursWarning(result?.courts_without_full_slot?.length ? result : null);
    closeEditor({ focusSection: editor.remove });
    router.refresh();
  }

  function guardNavigation(event) {
    if (!canLeaveEditor()) event.preventDefault();
    else if (editor) closeEditor();
  }

  const form = editor && <div id={editorId}>
    <ExceptionEditor key={editor.key} editor={editor} calendar={calendar} pending={pending}
      startTransition={startTransition} onSaved={onSaved} onClose={closeEditor} />
  </div>;

  return (
    <div className="min-w-0 space-y-5 md:min-h-0 md:overflow-y-auto md:pr-2">
      <Card className="grid gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="exceptions" ref={fallbackFocus} tabIndex={-1} className="text-lg font-bold">Date exceptions</h2>
          <Button type="button" disabled={pending} {...disclosure("exception:new")} onClick={event => openEditor(event)}>Add exception</Button>
        </div>
        {editor?.key === "exception:new" && form}
        <ExceptionFilters {...{ query, courts: calendar.courts, guardNavigation }} />
        <FormAlert message={filterError} />
        {!filterError && !exceptions.length && <p className="text-sm text-muted">
          {query.court_id ? "No exceptions match the selected court and dates." : "No exceptions match these dates."}
        </p>}
        <ul className="divide-y divide-line">
          {exceptions.map(row => (
            <li key={row.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="font-semibold">{row.exception_date} · {courtName(calendar.courts, row.court_id)}</p>
                  <p className="text-sm text-muted">
                    {effects[row.exception_type]}{row.open_time && ` · ${row.open_time}–${row.close_time}`}
                  </p>
                  {row.reason && <p className="text-sm text-muted">{row.reason}</p>}
                  {modifiedHoursWarning?.id === row.id && <p role="status" className="mt-1 text-sm text-muted">
                    No full slot fits for {modifiedHoursWarning.courts_without_full_slot.map(({ court_id, slot_duration_mins }) =>
                      `${courtName(calendar.courts, court_id)} (${slot_duration_mins} min)`).join(", ")}.
                  </p>}
                </div>
                {row.exception_date >= calendar.today && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" type="button" disabled={pending} {...disclosure("exception:" + row.id)}
                      onClick={event => openEditor(event, row)}>Edit exception</Button>
                    <Button variant="ghost" type="button" disabled={pending} {...disclosure("delete:" + row.id)}
                      onClick={event => openEditor(event, row, true)}>Delete exception</Button>
                  </div>
                )}
              </div>
              {editor?.row?.id === row.id && <div className="mt-3">{form}</div>}
            </li>
          ))}
        </ul>
        <OperationsPagination path={path} query={{ ...query, tab: "exceptions" }} pagination={pagination} onNavigate={guardNavigation} />
      </Card>
    </div>
  );
}

function ExceptionFilters({ query, courts, guardNavigation }) {
  const allDates = new URLSearchParams({
    tab: "exceptions", history: "1",
    ...(query.court_id && { court_id: query.court_id }), ...(query.limit && { limit: query.limit }),
  });

  return (
    <form method="get" onSubmit={guardNavigation} aria-label="Daily exception filters" className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="tab" value="exceptions" />
      <OperationsField label="From" name="from" type="date" defaultValue={query.from || ""} />
      <OperationsField label="Through" name="to" type="date" defaultValue={query.to || ""} />
      <OperationsField as="select" label="Court" name="court_id" defaultValue={query.court_id || ""}>
        <option value="">All courts</option>
        {query.court_id && !courts.some(court => court.id === query.court_id) &&
          <option value={query.court_id}>Unavailable court</option>}
        {courts.map(court => <option key={court.id} value={court.id}>{court.name}</option>)}
      </OperationsField>
      {query.limit && <input type="hidden" name="limit" value={query.limit} />}
      <Button type="submit" variant="secondary">Filter exceptions</Button>
      {(query.from || query.to) && <Button href={path + "?" + allDates} variant="ghost" onNavigate={guardNavigation}>All dates</Button>}
    </form>
  );
}

function ExceptionEditor({ editor, calendar, pending, startTransition, onSaved, onClose }) {
  const router = useRouter();
  const { courts, today, venue_id: venueId } = calendar;
  const { remove } = editor;
  const beginConfirmation = useToast();
  const [row, setRow] = useState(editor.row);
  const [draft, setDraft] = useState(() => exceptionDraft(editor.row, today));
  const [error, setError] = useState(null);
  const [needsReview, setNeedsReview] = useState(false);
  const [latest, setLatest] = useState(undefined);
  const title = useRef(null);
  const latestTitle = useRef(null);
  const busy = useRef(false);
  const summaryId = useId();
  const heading = remove ? "Delete exception" : row ? "Edit daily exception" : "Add daily exception";
  const initial = exceptionDraft(row, today);
  const dirty = !remove && Object.keys(initial).some(key => draft[key] !== initial[key]);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => { if (latest !== undefined) latestTitle.current?.focus(); }, [latest]);

  function run(work) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try {
        await work();
      } catch {
        setError({ message: "The request could not be completed. Please retry." });
      } finally {
        busy.current = false;
      }
    });
  }

  function close() {
    onClose();
    if (needsReview || row !== editor.row) router.refresh();
  }

  function submit(event) {
    event.preventDefault();
    if (needsReview || busy.current) return;
    const showSuccess = beginConfirmation();
    let input;
    if (!remove) {
      const parsed = exceptionSchema.safeParse(exceptionInput(draft));
      if (!parsed.success) {
        setError({ message: "Check the highlighted fields.", fieldErrors: parsed.error.flatten().fieldErrors });
        return;
      }
      const changes = row ? exceptionChanges(parsed.data, row) : parsed.data;
      if (!Object.keys(changes).length) {
        close();
        return;
      }
      input = row ? { ...changes, expected_updated_at: row.updated_at } : changes;
    }
    run(async () => {
      const result = remove ? await deleteScheduleException(venueId, row.id, row.updated_at)
        : await saveScheduleException(venueId, row?.id, input);
      if (result.ok) {
        showSuccess(remove ? "Exception deleted." : "Exception saved.");
        onSaved(result.data);
      } else {
        setError(result.error);
        if (row && (result.error.code === "STALE_ADMIN_EDIT" || result.error.status === 404)) {
          setNeedsReview(true);
          if (result.error.status === 404) setLatest(null);
        }
      }
    });
  }

  function reviewLatest() {
    run(async () => {
      const result = await reloadScheduleException(venueId, row.id, row.exception_date);
      if (result.ok) setLatest(result.data);
      else setError(result.error);
    });
  }

  function useLatestRevision() {
    if (!remove) setDraft(rebaseExceptionDraft(draft, row, latest));
    setRow(latest);
    setLatest(undefined);
    setNeedsReview(false);
    setError(null);
    title.current?.focus();
  }

  const fieldError = name => error?.fieldErrors?.[name]?.[0];
  const change = (name, value) => setDraft(previous => ({ ...previous, [name]: value }));
  const timed = draft.exception_type === "blocked";
  const modified = draft.exception_type === "modified_hours";
  const summary = remove ? describeException(row, courts)
    : draft.exception_date && draft.court_id !== undefined && draft.exception_type ? describeException(draft, courts) : "";

  return (
    <Card className="grid gap-4 bg-surface-soft/30 p-4">
      <h2 ref={title} tabIndex={-1} className="text-lg font-bold focus:outline-none">{heading}</h2>
      <FormAlert message={error?.code === "CALENDAR_BUSY" ? "The venue calendar is busy. Please retry." : error?.message} />
      {error?.bookingConflict && <p role="status" className="text-sm [overflow-wrap:anywhere]">
        {courtName(courts, error.bookingConflict.courtId)} · {error.bookingConflict.date} · {error.bookingConflict.start}–{error.bookingConflict.end}
      </p>}
      {needsReview && latest === undefined && (
        <Button type="button" variant="secondary" className="w-fit" disabled={pending} onClick={reviewLatest}>Review latest exception</Button>
      )}
      {latest !== undefined && (
        <section className="grid gap-2 rounded-lg border border-line p-3">
          <h3 ref={latestTitle} tabIndex={-1} className="font-semibold">Latest exception</h3>
          {latest ? <>
            <p className="text-sm [overflow-wrap:anywhere]">{describeException(latest, courts)}</p>
            {latest.reason && <p className="text-sm text-muted [overflow-wrap:anywhere]">Internal note: {latest.reason}</p>}
            {latest.exception_date < today ? <p className="text-sm text-muted">Past exceptions can only be viewed.</p> :
              <Button type="button" variant="secondary" className="w-fit" onClick={useLatestRevision}>
                {remove ? "Use latest exception" : "Apply my changes to latest"}
              </Button>}
          </> : <p className="text-sm text-muted">This exception is no longer available.</p>}
        </section>
      )}
      <form onSubmit={submit} aria-label={heading} data-admin-dirty={dirty ? "true" : undefined}>
        <fieldset disabled={pending} className="grid gap-4">
          {!remove && <>
            <div className="grid gap-4 sm:grid-cols-2">
              <OperationsField label="Date" name="exception_date" type="date" value={draft.exception_date}
                min={today} required error={fieldError("exception_date")} onChange={event => change("exception_date", event.target.value)} />
              <OperationsField as="select" label="Applies to" name="court_id" required error={fieldError("court_id")}
                value={draft.court_id === null ? "all" : draft.court_id ?? ""}
                onChange={event => change("court_id", event.target.value === "all" ? null : event.target.value || undefined)}>
                <option value="">Select a scope</option>
                <option value="all">All courts</option>
                {draft.court_id && !courts.some(court => court.id === draft.court_id) &&
                  <option value={draft.court_id}>Unavailable court</option>}
                {courts.map(court => <option key={court.id} value={court.id}>{court.name}</option>)}
              </OperationsField>
            </div>
            <OperationsField as="select" label="What changes?" name="exception_type" required error={fieldError("exception_type")}
              value={draft.exception_type} onChange={event => change("exception_type", event.target.value)}>
              <option value="">Select a change</option>
              {Object.entries(effects).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </OperationsField>
            {(timed || modified) && <div className="grid gap-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <OperationsField label={timed ? "Start time" : "Opens at"} name="open_time" type="time" value={draft.open_time}
                  required error={fieldError("open_time")} onChange={event => change("open_time", event.target.value)} />
                <OperationsField label={timed ? "End time" : "Closes at"} name="close_time" type="time" value={draft.close_time}
                  required error={fieldError("close_time")} onChange={event => change("close_time", event.target.value)} />
              </div>
              <p className="text-sm text-muted">
                {timed ? "Any slot that overlaps this time becomes unavailable."
                  : "Leave time for at least one full slot. Each court keeps its own slot duration."}
              </p>
            </div>}
            <details open={initial.reason || fieldError("reason") ? true : undefined}>
              <summary className="w-fit cursor-pointer rounded px-2 py-2 text-sm font-semibold text-foreground">Internal note (optional)</summary>
              <div className="mt-2">
                <OperationsField as="textarea" label="Internal note" name="reason" value={draft.reason}
                  maxLength={500} rows={2} error={fieldError("reason")} onChange={event => change("reason", event.target.value)} />
              </div>
            </details>
          </>}
          {summary && <div id={summaryId} className="grid gap-1 rounded-lg border border-line p-3 text-sm [overflow-wrap:anywhere]">
            <p className="font-semibold">{summary}</p>
            <p className="text-muted">{remove ? "The remaining schedule will apply." : "Times are in the venue’s time zone."}</p>
          </div>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant={remove ? "danger" : "primary"} disabled={needsReview}
              aria-describedby={summary ? summaryId : undefined}>
              {remove ? "Confirm deletion" : "Save exception"}
            </Button>
            <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </Card>
  );
}
