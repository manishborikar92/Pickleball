"use client";

import { CheckCircle, X } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "./Button";

const ToastContext = createContext(null);
const DISPLAY_MS = 6000;

// Keep confirmations through router.refresh() and pagination after a deletion.
function ClearOnNavigation({ clear }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = params.get("tab");
  const venue = params.get("venue");
  useLayoutEffect(() => clear, [pathname, tab, venue, clear]);
  return null;
}

export function ToastProvider({ children }) {
  const [notice, setNotice] = useState(null);
  const workflow = useRef(0);
  const nextId = useRef(0);

  const clear = useCallback(() => {
    workflow.current += 1;
    setNotice(null);
  }, []);

  const begin = useCallback(() => {
    const startedIn = workflow.current;
    setNotice(null);
    return (message) => {
      if (workflow.current === startedIn) setNotice({ id: nextId.current++, message });
    };
  }, []);

  const dismiss = useCallback((displayed) => {
    setNotice(current => current === displayed ? null : current);
  }, []);

  const context = useMemo(() => ({ begin, clear }), [begin, clear]);

  return (
    <ToastContext.Provider value={context}>
      {children}
      <Suspense fallback={null}><ClearOnNavigation clear={clear} /></Suspense>
      <div className="sr-only" role="status" aria-atomic="true">
        {notice && <span key={notice.id}>{notice.message}</span>}
      </div>
      {notice && <ToastHost notice={notice} dismiss={dismiss} />}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const { begin } = useContext(ToastContext);
  const attempt = useRef(null);

  return useCallback(() => {
    const publish = begin();
    attempt.current = publish;
    return (message) => {
      if (attempt.current !== publish) return;
      attempt.current = null;
      publish(message);
    };
  }, [begin]);
}

export function useClearToast() {
  return useContext(ToastContext).clear;
}

function ToastHost({ notice, dismiss }) {
  const host = useRef(null);
  const previousFocus = useRef(null);
  const [above, setAbove] = useState(false);

  useEffect(() => {
    const element = host.current;
    let remaining = DISPLAY_MS;
    let hovered = element.matches(":hover");
    let focused = element.contains(document.activeElement);
    let timer;
    let started;

    function syncTimer() {
      if (hovered || focused || document.hidden) {
        if (started === undefined) return;
        clearTimeout(timer);
        remaining -= performance.now() - started;
        started = undefined;
      } else if (started === undefined) {
        started = performance.now();
        timer = setTimeout(() => dismiss(notice), remaining);
      }
    }

    const enter = () => { hovered = true; syncTimer(); };
    const leave = () => { hovered = false; syncTimer(); };
    const focusIn = () => { focused = true; syncTimer(); };
    const focusOut = (event) => { focused = element.contains(event.relatedTarget); syncTimer(); };

    syncTimer();
    element.addEventListener("mouseenter", enter);
    element.addEventListener("mouseleave", leave);
    element.addEventListener("focusin", focusIn);
    element.addEventListener("focusout", focusOut);
    document.addEventListener("visibilitychange", syncTimer);
    return () => {
      clearTimeout(timer);
      element.removeEventListener("mouseenter", enter);
      element.removeEventListener("mouseleave", leave);
      element.removeEventListener("focusin", focusIn);
      element.removeEventListener("focusout", focusOut);
      document.removeEventListener("visibilitychange", syncTimer);
    };
  }, [notice, dismiss]);

  useLayoutEffect(() => {
    const element = host.current;
    function avoidFocus() {
      const active = document.activeElement;
      if (!active || element.contains(active)) return;
      const control = active.getBoundingClientRect();
      const toast = element.getBoundingClientRect();
      const bottom = window.innerHeight - parseFloat(getComputedStyle(element).paddingBottom);
      setAbove(active !== document.body && control.right > toast.left && control.left < toast.right &&
        control.bottom > bottom - toast.height && control.top < bottom);
    }
    avoidFocus();
    document.addEventListener("focusin", avoidFocus);
    window.addEventListener("resize", avoidFocus);
    window.addEventListener("scroll", avoidFocus, true);
    return () => {
      document.removeEventListener("focusin", avoidFocus);
      window.removeEventListener("resize", avoidFocus);
      window.removeEventListener("scroll", avoidFocus, true);
    };
  }, [notice]);

  function close() {
    if (host.current.contains(document.activeElement)) {
      const target = previousFocus.current;
      target?.focus({ preventScroll: true });
      if (host.current.contains(document.activeElement)) {
        document.querySelector("main")?.focus({ preventScroll: true });
      }
    }
    dismiss(notice);
  }

  return (
    <div ref={host}
      className={`pointer-events-none fixed inset-x-4 z-40 flex sm:left-auto sm:w-96 [body:has([aria-modal=true],[open]:modal)_&]:invisible ${above ? "top-0 pt-[max(1rem,env(safe-area-inset-top))]" : "bottom-0 pb-[max(1rem,env(safe-area-inset-bottom))]"}`}
      onFocus={event => { previousFocus.current = event.relatedTarget; }}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="pointer-events-auto flex w-full items-center gap-3 rounded-xl border border-line bg-surface-high py-2 pr-2 pl-4 text-sm font-semibold text-foreground shadow-xl">
        <CheckCircle className="size-5 shrink-0 text-accent" aria-hidden="true" />
        <p aria-hidden="true" className="min-w-0 flex-1 break-words">{notice.message}</p>
        <Button type="button" variant="ghost" aria-label="Dismiss confirmation"
          className="size-11 shrink-0 p-0 motion-reduce:transition-none" onClick={close}>
          <X className="size-5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
