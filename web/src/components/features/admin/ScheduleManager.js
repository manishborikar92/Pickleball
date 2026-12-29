"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Card, FormAlert } from "@/components/shared";
import { saveOperatingHours } from "@/lib/actions/adminOperations";
import { useRouter } from "next/navigation";
import { AdminTabs } from "./AdminTabs";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField } from "./OperationsFields";
import { useInlineEditor } from "./useInlineEditor";
import { DateExceptions } from "./DateExceptions";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function ScheduleManager({ tabs, activeTab, ...props }) {
  const { calendar, query } = props;
  return (
    <ManagerSurface title="Schedule" description={"Venue time " + calendar.timezone + " · Booking rollover " + calendar.rollover_time}>
      <AdminTabs {...{ tabs, activeTab }} label="Schedule sections">
        {activeTab === "hours" ? <WeeklyHours calendar={calendar} /> :
          <DateExceptions key={new URLSearchParams(query).toString() + props.filterError} {...props} />}
      </AdminTabs>
    </ManagerSurface>
  );
}

function WeeklyHours({ calendar }) {
  const { schedules } = calendar;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { editor, editorId, fallbackFocus, closeEditor, toggleEditor, disclosure } = useInlineEditor(pending);
  const [success, setSuccess] = useState("");
  const openEditor = (event, row = null) => {
    if (toggleEditor(event, { key: "hours:" + (row?.id ?? "new"), row })) setSuccess("");
  };
  const onSaved = (message) => {
    closeEditor();
    setSuccess(message);
    router.refresh();
  };
  const form = editor && <div id={editorId}>
    <WeeklyHoursEditor key={editor.key} {...{ editor, calendar, onSaved, pending, startTransition }} onClose={() => closeEditor()} />
  </div>;
  const courtName = (id) => id ? calendar.courts.find((court) => court.id === id)?.name || "Retired court" : "All courts";
  return (
      <div className="min-w-0 space-y-5 md:min-h-0 md:overflow-y-auto md:pr-2">
        <FormAlert type="success" message={success} />
        <Card className="grid gap-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="hours" ref={fallbackFocus} tabIndex={-1} className="text-lg font-bold">Operating hours</h2>
            <Button onClick={(event) => openEditor(event)} type="button" disabled={pending} {...disclosure("hours:new")}>Add operating hours</Button>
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
                  <Button variant="secondary" onClick={(event) => openEditor(event, row)} type="button"
                    disabled={pending} {...disclosure("hours:" + row.id)}>Edit hours</Button>
                </div>
                {editor?.key === "hours:" + row.id && <div className="mt-3">{form}</div>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
  );
}

function WeeklyHoursEditor({ editor, calendar, onSaved, onClose, pending, startTransition }) {
  const { row } = editor;
  const title = useRef(null);
  const busy = useRef(false);
  const [error, setError] = useState(null);
  useEffect(() => { title.current?.focus(); }, []);
  const fieldError = (name) => error?.fieldErrors?.[name]?.[0];
  const heading = row ? "Edit operating hours" : "Add operating hours";

  const submit = (event) => {
    event.preventDefault();
    if (busy.current) return;
    const fields = new FormData(event.currentTarget);
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try {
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
        const result = await saveOperatingHours(calendar.venue_id, row?.id, row ? { ...changes, expected_updated_at: row.updated_at } : changes);
        if (result.ok) onSaved("Operating hours saved.");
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
          {!row && <OperationsField as="select" label="Court" name="court_id" required error={fieldError("court_id")}>
              <option value="">Select a court</option>
              {calendar.courts.map(court => <option key={court.id} value={court.id}>{court.name}</option>)}
            </OperationsField>}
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
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary">
              {pending ? "Saving…" : "Save operating hours"}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </Card>
  );
}

function HoursFields({ row, fieldError }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <OperationsField label="Opens at" name="open_time" type="time" defaultValue={row?.open_time || ""} required error={fieldError("open_time")} />
      <OperationsField label="Closes at" name="close_time" type="time" defaultValue={row?.close_time || ""} required error={fieldError("close_time")} />
    </div>
  );
}
