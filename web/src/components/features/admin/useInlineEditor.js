"use client";

import { useEffect, useId, useRef, useState } from "react";

export function useInlineEditor(pending = false, resolveTrigger) {
  const editorId = useId();
  const [editor, setEditor] = useState(null);
  const trigger = useRef(null);
  const fallbackFocus = useRef(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (editor || pending || !restoreFocus.current) return;
    const button = resolveTrigger?.(trigger.current) ?? trigger.current;
    const visible = button?.isConnected && !button.disabled && button.getClientRects().length;
    const target = visible ? button : fallbackFocus.current;
    target?.focus();
    restoreFocus.current = false;
  }, [editor, pending, resolveTrigger]);

  const canLeaveEditor = () => {
    const form = document.getElementById(editorId)?.querySelector("form[data-admin-dirty]");
    return !pending && (!form || window.confirm("Discard unsaved changes?"));
  };

  const closeEditor = ({ focusSection = false } = {}) => {
    if (focusSection) trigger.current = null;
    restoreFocus.current = true;
    setEditor(null);
  };

  const toggleEditor = (event, next) => {
    if (!canLeaveEditor()) return false;
    if (editor?.key === next.key) closeEditor();
    else {
      trigger.current = event.currentTarget;
      setEditor(next);
    }
    return true;
  };

  const disclosure = (key) => ({
    "aria-expanded": editor?.key === key,
    ...(editor?.key === key && { "aria-controls": editorId }),
  });

  return { editor, setEditor, editorId, fallbackFocus, closeEditor, toggleEditor, disclosure, canLeaveEditor };
}
