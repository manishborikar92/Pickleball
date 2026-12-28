"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Button, Card, FormAlert } from "@/components/shared";
import { reloadCourts, saveCourt } from "@/lib/actions/adminOperations";
import { courtStatuses } from "@/lib/schemas/admin-operations";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField } from "./OperationsFields";
import { SimpleRows } from "./SimpleRows";
import { useInlineEditor } from "./useInlineEditor";

const statusLabels = { active: "Active", maintenance: "Maintenance", offline: "Offline" };

function visibleCourtButton(button) {
  if (!button?.dataset.courtId) return null;
  // The table and mobile card have separate controls for the same court.
  const matches = document.querySelectorAll('[data-court-id]');
  return [...matches].find(item => item.dataset.courtId === button.dataset.courtId && item.getClientRects().length);
}

function courtEditorState(court) {
  return {
    key: court.id,
    court,
    draft: { name: court.name, surface_type: court.surfaceType, status: court.status },
    dirty: false,
  };
}

export function CourtsManager({ venueId, courts, activeOnly, canSchedule, canBlock }) {
  const [pending, startTransition] = useTransition();
  const { editor, setEditor, editorId, fallbackFocus, closeEditor, toggleEditor, disclosure, canLeaveEditor } = useInlineEditor(pending, visibleCourtButton);
  const [success, setSuccess] = useState("");
  const [savedCourts, setSavedCourts] = useState({});
  const [error, setError] = useState(null);
  const busy = useRef(false);
  const rememberCourt = (court) => setSavedCourts((current) => ({ ...current, [court.id]: court }));

  function execute(work) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try { await work(); }
      catch { setError({ message: "The request could not be completed. Please retry." }); }
      finally { busy.current = false; }
    });
  }

  function submit(event) {
    event.preventDefault();
    if (busy.current) return;
    const { court, draft } = editor;
    const fields = { name: draft.name.trim(), surface_type: draft.surface_type.trim() || null, status: draft.status };
    const current = { name: court.name, surface_type: court.surfaceType || null, status: court.status };
    const changes = Object.fromEntries(Object.entries(fields).filter(([key, value]) => current[key] !== value));
    if (!Object.keys(changes).length) return closeEditor();
    execute(async () => {
      const result = await saveCourt(venueId, court.id, { ...changes, expected_updated_at: court.updatedAt });
      if (!result.ok) return setError(result.error);
      rememberCourt(result.data);
      closeEditor({ focusSection: activeOnly && result.data.status !== "active" });
      setSuccess("Court details saved.");
    });
  }

  const reload = () => execute(async () => {
    const result = await reloadCourts(venueId);
    if (!result.ok) return setError(result.error);
    const current = result.data.find(({ id }) => id === editor.key);
    if (!current) return setError({ message: "This court is no longer available. Close the editor." });
    // Keep the edited row visible until the operator closes the form, including
    // a stale active-only row whose status has now changed.
    rememberCourt(current);
    setEditor(courtEditorState(current));
  });

  function leaveEditor() {
    if (!canLeaveEditor()) return false;
    if (editor) setEditor(null);
    return true;
  }

  function guardNavigation(event) {
    if (!leaveEditor()) event.preventDefault();
  }

  function changeDraft(event) {
    const { name, value } = event.target;
    if (error?.fieldErrors?.[name]) {
      const fieldErrors = { ...error.fieldErrors };
      delete fieldErrors[name];
      setError(Object.keys(fieldErrors).length ? { ...error, fieldErrors } : null);
    }
    setEditor(current => ({ ...current, draft: { ...current.draft, [name]: value }, dirty: true }));
  }

  // A revalidated page can arrive after the action result. Show the latest
  // known revision immediately, while allowing newer server reads to win.
  const rows = courts.map((court) => {
    const saved = savedCourts[court.id];
    return saved && saved.updatedAt > court.updatedAt ? saved : court;
  }).map((court) => ({
    id: court.id,
    name: court.name,
    scope: court.surfaceType || "Not specified",
    value: court.environment,
    status: court.status,
    actionLabel: "Edit",
    disabled: pending,
    disclosure: disclosure(court.id),
    action: (event) => {
      if (toggleEditor(event, courtEditorState(court))) {
        setSuccess("");
        setError(null);
      }
    },
  }));

  return (
    <ManagerSurface title="Courts" description="Manage court details and operational status.">
      <div className="min-w-0 space-y-4 md:flex-1 md:min-h-0 md:overflow-y-auto md:pr-2">
        <dl className="grid gap-3 sm:grid-cols-3">
          {Object.entries(statusLabels).map(([key, label]) => (
            <div key={key} className="flex items-center justify-between rounded-lg border border-line bg-surface p-4">
              <dt className="text-sm text-muted">{label} courts</dt>
              <dd className="text-xl font-bold">{rows.filter(row => row.status === key).length}</dd>
            </div>
          ))}
        </dl>
        <FormAlert type="success" message={success} />
        <nav ref={fallbackFocus} tabIndex={-1} aria-label="Court operations" className="horizontal-nav items-center gap-3 text-sm">
          {activeOnly && <Button href="/admin/courts" variant="secondary" onNavigate={guardNavigation}>Show all courts</Button>}
          {canSchedule && <Link className="text-accent underline" href="/admin/schedule?tab=hours" onNavigate={guardNavigation}>Weekly hours</Link>}
          {canSchedule && <Link className="text-accent underline" href="/admin/schedule?tab=exceptions" onNavigate={guardNavigation}>Date exceptions</Link>}
          {canBlock && <Link className="text-accent underline" href="/admin/bookings?tab=blocks" onNavigate={guardNavigation}>Block specific slots</Link>}
        </nav>
        <SimpleRows onViewChange={leaveEditor} rows={activeOnly ? rows.filter(row => row.status === "active" || row.id === editor?.key) : rows}
          renderDetails={(row) => editor?.key === row.id && <CourtEditor key={editor.court.updatedAt} id={editorId}
            {...{ editor, pending, error, submit, reload, changeDraft }} onClose={() => closeEditor()} />} />
      </div>
    </ManagerSurface>
  );
}

function CourtEditor({ id, editor, pending, error, submit, reload, changeDraft, onClose }) {
  const { draft, dirty } = editor;
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);

  const fieldError = (name) => error?.fieldErrors?.[name]?.[0];
  const conflict = error?.bookingConflict;
  return (
    <div id={id} className="grid gap-4 rounded-xl border border-line bg-surface-soft/30 p-4">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-bold focus:outline-none">Edit court</h2>
      <FormAlert message={error?.message} />
      {conflict && <p role="status" className="text-sm text-muted">
        Conflicting reservation on {conflict.date} · {conflict.start}–{conflict.end}.
      </p>}
      {error?.code === "COURT_UPDATE_CONFLICT" && <div className="space-y-2">
        <p className="text-sm text-muted">Reload the latest details, then review and re-enter your changes.</p>
        <Button type="button" variant="secondary" disabled={pending} onClick={reload}>Reload court details</Button>
      </div>}
      <form onSubmit={submit} aria-label="Edit court details" data-admin-dirty={dirty ? "true" : undefined}>
        <fieldset disabled={pending} className="grid gap-4">
          <OperationsField label="Court name" name="name" value={draft.name} onChange={changeDraft} required maxLength={100} error={fieldError("name")} />
          <OperationsField label="Surface type" name="surface_type" value={draft.surface_type} onChange={changeDraft} maxLength={50} error={fieldError("surface_type")} />
          <OperationsField as="select" label="Operational status" name="status" value={draft.status} onChange={changeDraft} required error={fieldError("status")}>
            {courtStatuses.map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}
          </OperationsField>
          {draft.status !== "active" && <p className="text-sm text-muted">This court will be unavailable until reactivated. Existing schedules and court blocks still apply after reactivation.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{pending ? "Saving…" : "Save changes"}</Button>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}
