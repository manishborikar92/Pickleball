"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Card, FormAlert } from "@/components/shared";
import { reloadCourts, saveCourt } from "@/lib/actions/adminOperations";
import { courtStatuses } from "@/lib/schemas/admin-operations";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField } from "./OperationsFields";
import { SimpleRows } from "./SimpleRows";

const statusLabels = { active: "Active", maintenance: "Maintenance", offline: "Offline" };

export function CourtsManager({ venueId, courts }) {
  const [editor, setEditor] = useState(null);
  const [success, setSuccess] = useState("");
  const [savedCourts, setSavedCourts] = useState({});
  const returnFocus = useRef(null);

  const closeEditor = () => {
    setEditor(null);
    requestAnimationFrame(() => returnFocus.current?.focus());
  };
  const rememberCourt = (court) => setSavedCourts((current) => ({ ...current, [court.id]: court }));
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
    disabled: Boolean(editor),
    action: (event) => {
      returnFocus.current = event.currentTarget;
      setSuccess("");
      setEditor(court);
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
        {editor && <CourtEditor key={`${editor.id}:${editor.updatedAt}`} court={editor} venueId={venueId}
          onClose={closeEditor} onReload={(current) => {
            rememberCourt(current);
            setEditor(current);
          }} onSaved={(saved) => {
            rememberCourt(saved);
            closeEditor();
            setSuccess("Court details saved.");
          }} />}
        <SimpleRows rows={rows} />
      </div>
    </ManagerSurface>
  );
}

function CourtEditor({ court, venueId, onClose, onReload, onSaved }) {
  const heading = useRef(null);
  const busy = useRef(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState(null);
  const [status, setStatus] = useState(court.status);
  useEffect(() => { heading.current?.focus(); }, []);

  const execute = (work) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try { await work(); }
      catch { setError({ message: "The request could not be completed. Please retry." }); }
      finally { busy.current = false; }
    });
  };

  const submit = (event) => {
    event.preventDefault();
    if (busy.current) return;
    const form = new FormData(event.currentTarget);
    const fields = { name: form.get("name").trim(), surface_type: form.get("surface_type").trim() || null, status };
    const current = { name: court.name, surface_type: court.surfaceType || null, status: court.status };
    const changes = Object.fromEntries(Object.entries(fields).filter(([key, value]) => current[key] !== value));
    if (!Object.keys(changes).length) return onClose();
    execute(async () => {
      const result = await saveCourt(venueId, court.id, { ...changes, expected_updated_at: court.updatedAt });
      if (result.ok) onSaved(result.data);
      else setError(result.error);
    });
  };

  const reload = () => execute(async () => {
    const result = await reloadCourts(venueId);
    if (!result.ok) return setError(result.error);
    const current = result.data.find(({ id }) => id === court.id);
    if (current) onReload(current);
    else setError({ message: "This court is no longer available. Close the editor." });
  });

  const fieldError = (name) => error?.fieldErrors?.[name]?.[0];
  const conflict = error?.bookingConflict;
  return (
    <Card className="grid gap-4 p-5 sm:p-6">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-bold focus:outline-none">Edit court</h2>
      <FormAlert message={error?.message} />
      {conflict && <p role="status" className="text-sm text-muted">
        Conflicting reservation on {conflict.date} · {conflict.start}–{conflict.end}.
      </p>}
      {error?.code === "COURT_UPDATE_CONFLICT" && <div className="space-y-2">
        <p className="text-sm text-muted">Reload the latest details, then review and re-enter your changes.</p>
        <Button type="button" variant="secondary" disabled={pending} onClick={reload}>Reload court details</Button>
      </div>}
      <form onSubmit={submit} aria-label="Edit court details">
        <fieldset disabled={pending} className="grid gap-4">
          <OperationsField label="Court name" name="name" defaultValue={court.name} required maxLength={100} error={fieldError("name")} />
          <OperationsField label="Surface type" name="surface_type" defaultValue={court.surfaceType} maxLength={50} error={fieldError("surface_type")} />
          <OperationsField as="select" label="Operational status" name="status" value={status} onChange={(event) => setStatus(event.target.value)} required error={fieldError("status")}>
            {courtStatuses.map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}
          </OperationsField>
          {status !== "active" && <p className="text-sm text-muted">This court will be unavailable for new reservations until it is active.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{pending ? "Saving…" : "Save changes"}</Button>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </Card>
  );
}
