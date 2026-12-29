"use client";

import { CheckCircle, X } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "./Button";

const ToastContext = createContext(null);
const DISPLAY_MS = 6000;

// Reset on navigation between workflows, including tabs, but keep the
// confirmation through router.refresh() and pagination after a deletion.
function ToastScope({ clear }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = params.get("tab");
  const venue = params.get("venue");
  useLayoutEffect(() => clear, [pathname, tab, venue, clear]);
  return null;
}

export function ToastProvider({ children }) {
  const [message, setMessage] = useState("");
  const current = useRef(null);

  const clear = useCallback(() => {
    current.current = null;
    setMessage("");
  }, []);

  // Start at submission, before validation. Only this attempt can publish
  // its result, once, even if the editor or its row has since unmounted.
  const beginConfirmation = useCallback(() => {
    clear();
    function showSuccess(text) {
      if (current.current !== showSuccess) return;
      current.current = null;
      setMessage(text);
    }
    current.current = showSuccess;
    return showSuccess;
  }, [clear]);

  return (
    <ToastContext.Provider value={beginConfirmation}>
      {children}
      <Suspense fallback={null}><ToastScope clear={clear} /></Suspense>
      <ToastHost message={message} clear={clear} />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const beginConfirmation = useContext(ToastContext);
  if (!beginConfirmation) throw new Error("useToast requires ToastProvider.");
  return beginConfirmation;
}

function ToastHost({ message, clear }) {
  const host = useRef(null);
  const previousFocus = useRef(null);
  const [paused, setPaused] = useState(false);
  const [above, setAbove] = useState(false);

  useEffect(() => {
    if (!message || paused) return;
    let timer;
    let remaining = DISPLAY_MS;
    let started;
    function updateTimer() {
      if (document.hidden) {
        clearTimeout(timer);
        if (started !== undefined) remaining -= performance.now() - started;
        started = undefined;
      } else if (started === undefined) {
        started = performance.now();
        timer = setTimeout(clear, remaining);
      }
    }
    updateTimer();
    document.addEventListener("visibilitychange", updateTimer);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", updateTimer);
    };
  }, [message, clear, paused]);

  useLayoutEffect(() => {
    if (!message) return;
    function avoidFocus() {
      const element = host.current;
      const active = document.activeElement;
      if (!element || !active || element.contains(active)) return;
      const control = active.getBoundingClientRect();
      const toast = element.getBoundingClientRect();
      const bottom = window.innerHeight - 16;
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
  }, [message]);

  function dismiss() {
    const target = previousFocus.current;
    if (host.current.contains(document.activeElement) && target?.isConnected && !target.disabled) {
      target.focus({ preventScroll: true });
    }
    setPaused(false);
    clear();
  }

  return (
    <div ref={host}
      className={`fixed inset-x-4 z-40 sm:left-auto sm:w-96 [body:has([aria-modal=true])_&]:invisible ${above ? "top-[max(1rem,env(safe-area-inset-top))]" : "bottom-[max(1rem,env(safe-area-inset-bottom))]"} ${message ? "flex items-center gap-3 rounded-xl border border-line bg-surface-high py-2 pr-2 pl-4 text-sm font-semibold text-foreground shadow-xl" : "sr-only"}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(host.current.contains(document.activeElement))}
      onFocus={event => { previousFocus.current = event.relatedTarget; setPaused(true); }}
      onBlur={() => setPaused(host.current.matches(":hover"))}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        }
      }}
    >
      {message && <CheckCircle className="size-5 shrink-0 text-accent" aria-hidden="true" />}
      <div role="status" aria-atomic="true" className="min-w-0 flex-1 break-words">{message}</div>
      {message && <Button type="button" variant="ghost" aria-label="Dismiss confirmation"
        className="size-11 shrink-0 p-0 motion-reduce:transition-none" onClick={dismiss}>
        <X className="size-5" aria-hidden="true" />
      </Button>}
    </div>
  );
}
