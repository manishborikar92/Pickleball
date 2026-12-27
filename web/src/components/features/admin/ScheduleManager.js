"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Button, Card, FormAlert } from "@/components/shared";
import { deleteScheduleException, saveOperatingHours, saveScheduleException } from "@/lib/actions/adminOperations";
import { useRouter } from "next/navigation";
import { AdminTabs } from "./AdminTabs";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField, OperationsPagination } from "./OperationsFields";
import { useInlineEditor } from "./useInlineEditor";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const exceptionTypes = { closed: "Full-day closure", modified_hours: "Modified operating hours", blocked: "Timed closure" };

export function ScheduleManager({ tabs, activeTab, ...props }) {
  const { calendar, query } = props;
  return (
    <ManagerSurface title="Schedule" description={"Venue time " + calendar.timezone + " · Booking rollover " + calendar.rollover_time}>
      <AdminTabs {...{ tabs, activeTab }} label="Schedule sections">
        <SchedulePanel key={activeTab + new URLSearchParams(query).toString()} activeTab={activeTab} {...props} />
      </AdminTabs>
    </ManagerSurface>
  );
}

function SchedulePanel({ calendar, exceptions, pagination, query, filterError, activeTab, canBlock }) {
  const { schedules } = calendar;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { editor, editorId, fallbackFocus, closeEditor, toggleEditor, disclosure, canLeaveEditor } = useInlineEditor(pending);
  const [success, setSuccess] = useState("");
  const openEditor = (event, kind, row = null) => {
    if (toggleEditor(event, { key: kind + ":" + (row?.id ?? "new"), kind, row })) setSuccess("");
  };
  const onSaved = (message) => {
    closeEditor({ focusSection: editor.kind === "delete" });
    setSuccess(message);
    router.refresh();
  };
  const form = editor && <div id={editorId}>
    <CalendarEditor key={editor.key} {...{ editor, calendar, onSaved, pending, startTransition }} onClose={() => closeEditor()} />
  </div>;
  const guardNavigation = (event) => {
    if (!canLeaveEditor()) event.preventDefault();
    else if (editor) closeEditor();
  };
  const courtName = (id) => id ? calendar.courts.find((court) => court.id === id)?.name || "Retired court" : "All courts";
  const allDates = new URLSearchParams({ tab: "exceptions", history: "1", ...(query.court_id && { court_id: query.court_id }), ...(query.limit && { limit: query.limit }) });

  return (
      <div className="min-w-0 space-y-5 md:min-h-0 md:overflow-y-auto md:pr-2">
        <FormAlert type="success" message={success} />
        {activeTab === "hours" ? <Card className="grid gap-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="hours" ref={fallbackFocus} tabIndex={-1} className="text-lg font-bold">Operating hours</h2>
            <Button onClick={(event) => openEditor(event, "hours")} type="button" disabled={pending} {...disclosure("hours:new")}>Add operating hours</Button>
          </div>
          {calendar.overlapping_schedule_ids.length > 0 && (
            <FormAlert message="Some active templates cover the same weekdays. Edit or deactivate the overlapping entries." />
          )}
          {editor?.key === "hours:new" && form}
          {!schedules.length && <p className="text-sm text-muted">No operating hours have been configured.</p>}
          <ul className="divide-y divide-line">
            {schedules.map((row) => (
              <li key={row.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold [overflow-wrap:anywhere]">{courtName(row.court_id)}{!row.is_active && " · Inactive"}</p>
                    <p className="text-sm text-muted">
                      {row.day_of_week.map((day) => weekdays[day]).join(", ")} · {row.open_time}–{row.close_time} · {row.slot_duration_mins} min
                    </p>
                  </div>
                  <Button variant="secondary" onClick={(event) => openEditor(event, "hours", row)} type="button"
                    disabled={pending} {...disclosure("hours:" + row.id)}>Edit hours</Button>
                </div>
                {editor?.key === "hours:" + row.id && <div className="mt-3">{form}</div>}
              </li>
            ))}
          </ul>
        </Card> : <Card className="grid gap-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="exceptions" ref={fallbackFocus} tabIndex={-1} className="text-lg font-bold">Date exceptions</h2>
            <Button onClick={(event) => openEditor(event, "exception")} type="button" disabled={pending} {...disclosure("exception:new")}>Add exception</Button>
          </div>
          <p className="text-sm text-muted">A timed closure removes every slot it overlaps. {canBlock && <Link className="text-accent underline" href="/admin/bookings?tab=blocks" onNavigate={guardNavigation}>Reserve specific slots with court blocks</Link>}</p>
          {editor?.key === "exception:new" && form}
          <form method="get" onSubmit={guardNavigation} aria-label="Daily exception filters" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="tab" value="exceptions" />
            <OperationsField label="From" name="from" type="date" defaultValue={query.from || ""} />
            <OperationsField label="Through" name="to" type="date" defaultValue={query.to || ""} />
            <CourtField courts={calendar.courts} value={query.court_id} />
            {query.limit && <input type="hidden" name="limit" value={query.limit} />}
            <Button type="submit" variant="secondary">Filter exceptions</Button>
            {(query.from || query.to) && <Button href={`/admin/schedule?${allDates}`} variant="ghost" onNavigate={guardNavigation}>All dates</Button>}
          </form>
          <FormAlert message={filterError} />
          {!filterError && !exceptions.length && <p className="text-sm text-muted">{query.court_id ? "No exceptions match the selected court and dates." : "No exceptions match these dates."}</p>}
          <ul className="divide-y divide-line">
            {exceptions.map((row) => (
              <li key={row.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold [overflow-wrap:anywhere]">{row.exception_date} · {courtName(row.court_id)}</p>
                    <p className="text-sm text-muted">
                      {exceptionTypes[row.exception_type]}{row.open_time && ` · ${row.open_time}–${row.close_time}`}
                    </p>
                    {row.reason && <p className="text-sm text-muted [overflow-wrap:anywhere]">{row.reason}</p>}
                  </div>
                  {row.exception_date >= calendar.today && (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" type="button" disabled={pending} {...disclosure("exception:" + row.id)}
                        onClick={(event) => openEditor(event, "exception", row)}>Edit exception</Button>
                      <Button variant="ghost" type="button" disabled={pending} {...disclosure("delete:" + row.id)}
                        onClick={(event) => openEditor(event, "delete", row)}>Delete exception</Button>
                    </div>
                  )}
                </div>
                {editor?.row?.id === row.id && <div className="mt-3">{form}</div>}
              </li>
            ))}
          </ul>
          <OperationsPagination path="/admin/schedule" query={{ ...query, tab: "exceptions" }} pagination={pagination} onNavigate={guardNavigation} />
        </Card>}
      </div>
  );
}

function CalendarEditor({ editor, calendar, onSaved, onClose, pending, startTransition }) {
  const { row, kind } = editor;
  const title = useRef(null);
  const busy = useRef(false);
  const [error, setError] = useState(null);
  const [exceptionType, setExceptionType] = useState(row?.exception_type || "closed");
  useEffect(() => { title.current?.focus(); }, []);
  const fieldError = (name) => error?.fieldErrors?.[name]?.[0];
  const heading = kind === "hours" ? (row ? "Edit operating hours" : "Add operating hours")
    : kind === "delete" ? "Delete exception" : (row ? "Edit daily exception" : "Add daily exception");

  const submit = (event) => {
    event.preventDefault();
    if (busy.current) return;
    const fields = new FormData(event.currentTarget);
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try {
        let result;
        if (kind === "hours") {
          const input = {
            day_of_week: fields.getAll("day_of_week").map(Number), open_time: fields.get("open_time"),
            close_time: fields.get("close_time"), slot_duration_mins: Number(fields.get("slot_duration_mins")),
            is_active: fields.get("is_active") === "on",
            ...(!row ? { court_id: fields.get("court_id") } : {}),
          };
          const changes = row ? Object.fromEntries(Object.entries(input).filter(([key, value]) => (
            JSON.stringify(value) !== JSON.stringify(row[key])
          ))) : input;
          if (!Object.keys(changes).length) {
            onClose();
            return;
          }
          result = await saveOperatingHours(calendar.venue_id, row?.id, row ? { ...changes, expected_updated_at: row.updated_at } : changes);
        } else if (kind === "delete") {
          result = await deleteScheduleException(calendar.venue_id, row.id, row.updated_at);
        } else {
          result = await saveScheduleException(calendar.venue_id, row?.id, {
            ...(row && { expected_updated_at: row.updated_at }),
            court_id: fields.get("court_id") || null, exception_date: fields.get("exception_date"),
            exception_type: exceptionType, reason: fields.get("reason")?.trim() || null,
            ...(exceptionType === "closed" ? {} : { open_time: fields.get("open_time"), close_time: fields.get("close_time") }),
          });
        }
        if (result.ok) {
          const message = kind === "hours" ? "Operating hours saved." : kind === "delete" ? "Exception deleted." : "Exception saved.";
          onSaved(message);
        }
        else setError(result.error);
      } catch {
        setError({ message: "The request could not be completed. Please retry." });
      } finally {
        busy.current = false;
      }
    });
  };

  return (
    <Card className="grid gap-4 bg-surface-soft/30 p-4">
      <h2 ref={title} tabIndex={-1} className="text-lg font-bold focus:outline-none">{heading}</h2>
      <FormAlert message={error?.message} />
      {error?.bookingConflict && <p role="status">{calendar.courts.find(court => court.id === error.bookingConflict.courtId)?.name}
        {" · "}{error.bookingConflict.date} · {error.bookingConflict.start}–{error.bookingConflict.end}</p>}
      {error?.code === "STALE_ADMIN_EDIT" && <Button type="button" variant="secondary" onClick={() => window.location.reload()}>Reload latest schedule</Button>}
      <form onChange={event => { event.currentTarget.dataset.adminDirty = "true"; }} onSubmit={submit} aria-label={heading}>
        <fieldset disabled={pending} className="grid gap-4">
          {kind === "hours" && (
            <>
              {!row && <CourtField courts={calendar.courts} required error={fieldError("court_id")} />}
              <fieldset aria-describedby={fieldError("day_of_week") ? "hours-day-error" : undefined}>
                <legend className="mb-2 text-sm font-bold text-muted">Weekdays</legend>
                <div className="flex flex-wrap gap-3">
                  {weekdays.map((name, day) => (
                    <label key={name} className="flex min-h-10 items-center gap-1.5 text-sm">
                      <input type="checkbox" name="day_of_week" value={day} defaultChecked={row?.day_of_week.includes(day) ?? true} /> {name}
                    </label>
                  ))}
                </div>
                {fieldError("day_of_week") && <p id="hours-day-error" role="alert" className="text-sm text-danger">{fieldError("day_of_week")}</p>}
              </fieldset>
              <HoursFields row={row} fieldError={fieldError} />
              <OperationsField as="select" label="Slot duration" name="slot_duration_mins" defaultValue={row?.slot_duration_mins || 60}>
                {[30, 60, 90, 120].map((duration) => <option key={duration} value={duration}>{duration} minutes</option>)}
              </OperationsField>
              <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={row?.is_active ?? true} /> Active template</label>
            </>
          )}
          {kind === "exception" && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <OperationsField label="Date" name="exception_date" type="date" defaultValue={row?.exception_date || calendar.today} min={calendar.today} required error={fieldError("exception_date")} />
                <CourtField courts={calendar.courts} value={row?.court_id} error={fieldError("court_id")} />
              </div>
              <OperationsField as="select" label="Exception type" value={exceptionType} onChange={(event) => setExceptionType(event.target.value)} required>
                {Object.entries(exceptionTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </OperationsField>
              {exceptionType !== "closed" && <HoursFields row={row} fieldError={fieldError} isBlock={exceptionType === "blocked"} />}
              <OperationsField as="textarea" label="Reason" name="reason" defaultValue={row?.reason || ""} maxLength={500} rows={2} error={fieldError("reason")} />
            </>
          )}
          {kind === "delete" && <p className="text-sm text-muted">Remove the {exceptionTypes[row.exception_type].toLowerCase()} exception on {row.exception_date} for {calendar.courts.find(c => c.id === row.court_id)?.name || "all courts"}? The remaining schedule will apply.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant={kind === "delete" ? "danger" : "primary"}>
              {pending ? "Saving…" : kind === "delete" ? "Confirm deletion" : kind === "hours" ? "Save operating hours" : "Save exception"}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </Card>
  );
}

function CourtField({ courts, required, value, error }) {
  return (
    <OperationsField as="select" label="Court" name="court_id" defaultValue={value || ""} required={required} error={error}>
      <option value="">{required ? "Select a court" : "All courts"}</option>
      {value && !courts.some((court) => court.id === value) && <option value={value}>Unavailable court</option>}
      {courts.map((court) => <option key={court.id} value={court.id}>{court.name}</option>)}
    </OperationsField>
  );
}

function HoursFields({ row, fieldError, isBlock }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <OperationsField label={isBlock ? "Start time" : "Opens at"} name="open_time" type="time" defaultValue={row?.open_time || ""} required error={fieldError("open_time")} />
      <OperationsField label={isBlock ? "End time" : "Closes at"} name="close_time" type="time" defaultValue={row?.close_time || ""} required error={fieldError("close_time")} />
    </div>
  );
}
