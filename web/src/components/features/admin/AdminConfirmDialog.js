"use client";

import { useCallback, useId, useRef, useState } from "react";
import { Button, Portal } from "@/components/shared";
import { useOverlay } from "@/hooks/useOverlay";

export function AdminConfirmDialog({ title, onClose, children }) {
  const id = useId();
  const close = useRef(onClose);
  const dismiss = useCallback(() => close.current(), []);
  const { containerRef, contentRef, handleBackdropClick } = useOverlay({ onClose: dismiss });
  return <Portal>
    <div ref={containerRef} onClick={handleBackdropClick} className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center">
      <div ref={contentRef} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl bg-surface-panel p-5 shadow-xl sm:p-6">
        <h2 id={id} className="text-xl font-bold">{title}</h2>
        {children}
      </div>
    </div>
  </Portal>;
}

export function useAdminConfirmation() {
  const [request, setRequest] = useState(null);
  const close = () => setRequest(null);
  const confirm = (title, message, run) => setRequest({ title, message, run });
  const dialog = request && <AdminConfirmDialog title={request.title} onClose={close}>
    <p className="my-4 text-sm">{request.message}</p>
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
      <Button type="button" onClick={() => { close(); request.run(); }}>Confirm</Button>
    </div>
  </AdminConfirmDialog>;
  return { confirm, dialog };
}
