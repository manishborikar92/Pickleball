"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { Maximize2, X } from "lucide-react";
import { Button } from "@/components/shared";

function Screenshot({ image, enlarged, onError }) {
  const { id, width, height, alt, callouts = [] } = image;
  return (
    <span className={enlarged ? "relative block w-max" : "relative block w-fit max-w-full"}>
      <Image src={"/admin/documentation/images/" + id} width={width} height={height} alt={alt}
        unoptimized loading={enlarged ? "eager" : "lazy"} onError={onError}
        className={enlarged ? "h-auto max-w-none" : "h-auto max-w-full"} />
      {callouts.map(([left, top, label], index) => (
        <span key={label} aria-hidden="true" style={{ left, top }}
          className="pointer-events-none absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-black bg-accent text-xs font-black text-black shadow-md">
          {index + 1}
        </span>
      ))}
    </span>
  );
}

export function GuideImage({ image }) {
  const { alt, caption, callouts = [] } = image;
  const dialog = useRef(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  if (failed) return <p role="status" className="text-sm text-muted">Screenshot unavailable. Reload the page to try again.</p>;
  return (
    <figure className="space-y-2">
      <button type="button" className="group relative block max-w-full overflow-hidden rounded-xl border border-line bg-surface-panel"
        aria-label={"Enlarge screenshot of " + alt} aria-haspopup="dialog"
        onClick={() => { setOpen(true); dialog.current.showModal(); }}>
        <Screenshot image={image} onError={() => setFailed(true)} />
        <span className="absolute right-2 top-2 rounded-md bg-background p-2 text-foreground group-hover:text-accent">
          <Maximize2 size={18} aria-hidden="true" />
        </span>
      </button>
      <figcaption className="space-y-1 text-sm leading-relaxed text-muted">
        <p>{caption}</p>
        {callouts.length > 0 && <ol className="list-decimal space-y-1 pl-5 marker:font-bold marker:text-accent">
          {callouts.map(([, , label]) => <li key={label}>{label}</li>)}
        </ol>}
      </figcaption>
      <dialog ref={dialog} aria-label={alt} onClose={() => setOpen(false)}
        className="m-auto max-h-[94dvh] max-w-[96vw] overflow-auto rounded-xl border border-line bg-surface text-foreground backdrop:bg-black/80">
        <div className="sticky top-0 flex justify-end bg-surface p-2">
          <Button type="button" variant="secondary" onClick={() => dialog.current.close()}><X size={18} aria-hidden="true" />Close</Button>
        </div>
        {open && <Screenshot image={image} enlarged onError={() => {
          dialog.current?.close();
          setFailed(true);
        }} />}
      </dialog>
    </figure>
  );
}
