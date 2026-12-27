"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { ScrollableNav } from "@/components/shared/ScrollableNav";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/shared/Button";
import { EmptyState } from "@/components/shared/EmptyState";
import { cn } from "@/lib/utils";

const featuredSizes = "(min-width: 1152px) 720px, (min-width: 768px) 65vw, 50vw";
const viewerSizes = "(min-width: 920px) 896px, 100vw";
const thumbnailSizes = {
  tile: {
    full: "(min-width: 1152px) 355px, (min-width: 768px) 33vw, 50vw",
    split: "(min-width: 1152px) 178px, (min-width: 768px) 17vw, 25vw",
  },
  single: {
    full: "(min-width: 608px) 576px, 100vw",
    split: "(min-width: 608px) 288px, 50vw",
  },
};

const filters = [
  { label: "All", kind: "all" },
  { label: "Photos", kind: "photo" },
  { label: "Videos", kind: "video" },
];

function MediaFrame({ children, className, errorLabel, loadingLabel }) {
  const [state, setState] = useState("loading");
  const frame = useRef(null);

  return (
    <div ref={frame} tabIndex={-1} className={className}>
      {state === "failed" ? (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 px-4 text-center">
          <p role="alert" className="text-sm text-muted">{errorLabel}</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              frame.current.focus({ preventScroll: true });
              setState("loading");
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <>
          {children({
            onLoad: loadingLabel ? () => setState("ready") : undefined,
            onError: () => setState("failed"),
          })}
          {state === "loading" && loadingLabel && (
            <span role="status" className="pointer-events-none absolute top-3 left-3 rounded-md bg-background/90 px-3 py-1 text-sm text-muted">
              {loadingLabel}
            </span>
          )}
        </>
      )}
    </div>
  );
}

function GalleryTile({ item, featured, single, onOpen }) {
  const video = item.kind === "video";
  const sources = video ? [item.poster, item.secondaryPoster].filter(Boolean) : [item.src];
  const split = sources.length > 1;
  const sizes = featured ? featuredSizes : thumbnailSizes[single ? "single" : "tile"][split ? "split" : "full"];

  return (
    <li className={cn(
      "group relative isolate min-w-0 overflow-hidden rounded-lg bg-surface-panel sm:rounded-xl",
      single ? "aspect-video" : "aspect-square md:aspect-[4/3]",
      featured && "md:col-span-2 md:row-span-2 md:aspect-auto",
    )}>
      <MediaFrame
        className="absolute inset-0"
        errorLabel={video ? "Video preview unavailable." : "Photo preview unavailable."}
      >
        {({ onLoad, onError }) => (
          <div className={cn("absolute inset-0 grid", split && "grid-cols-2 gap-0.5 bg-background")}>
            {sources.map((src) => (
              <div key={src} className="relative overflow-hidden">
                <Image
                  src={src}
                  alt={video ? "" : item.alt}
                  fill
                  sizes={sizes}
                  style={{ objectPosition: item.previewPosition }}
                  className="object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.025]"
                  onLoad={onLoad}
                  onError={onError}
                />
              </div>
            ))}
          </div>
        )}
      </MediaFrame>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={(event) => onOpen(event.currentTarget)}
        className="absolute inset-0 flex w-full cursor-pointer items-end rounded-[inherit] text-left text-white focus-visible:outline-3 focus-visible:-outline-offset-4 focus-visible:outline-accent"
      >
        <span className={cn(
          "w-full bg-linear-to-t from-black/95 via-black/65 to-transparent px-2.5 pt-8 pb-2.5 text-xs leading-snug font-semibold sm:px-4 sm:pb-4 sm:text-base",
          featured && "md:px-6 md:pt-16 md:pb-6 md:text-2xl",
        )}>
          <span className="sr-only">Open </span>{item.title}
        </span>
        {video && (
          <span aria-hidden="true" className="absolute top-1/2 left-1/2 grid size-10 -translate-1/2 place-items-center rounded-full border border-white/45 bg-black/75 text-accent sm:size-12">
            <Play className="ml-0.5 size-4 fill-current sm:size-5" />
          </span>
        )}
      </button>
    </li>
  );
}

function GalleryViewer({ item, trigger, onClose, onStep }) {
  const dialog = useRef(null);
  const closeButton = useRef(null);
  const video = item.kind === "video";

  useEffect(() => {
    if (!dialog.current.open) {
      dialog.current.showModal();
      closeButton.current.focus({ preventScroll: true });
    }
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="gallery-viewer-title"
      aria-describedby={video ? "gallery-video-description" : undefined}
      onClose={() => {
        onClose();
        trigger.focus({ preventScroll: true });
      }}
      className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-4xl flex-col overflow-y-auto rounded-xl border border-line bg-surface-panel text-foreground shadow-xl open:flex backdrop:bg-black/80 sm:w-[calc(100%-2rem)] [body:has(&[open])]:overflow-hidden"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-2.5 py-1.5 sm:px-4">
        <h2 id="gallery-viewer-title" aria-live="polite" className="min-w-0 wrap-anywhere text-sm font-bold sm:text-lg">{item.title}</h2>
        <div className="flex shrink-0 items-center">
          {onStep && (
            <>
              <Button type="button" variant="ghost" aria-label="Previous item" className="size-11 p-0" onClick={() => onStep(-1)}>
                <ChevronLeft className="size-5" aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" aria-label="Next item" className="size-11 p-0" onClick={() => onStep(1)}>
                <ChevronRight className="size-5" aria-hidden="true" />
              </Button>
            </>
          )}
          <Button
            ref={closeButton}
            type="button"
            variant="ghost"
            aria-label="Close viewer"
            className="size-11 p-0"
            onClick={() => dialog.current.close()}
          >
            <X className="size-5" aria-hidden="true" />
          </Button>
        </div>
      </div>
      <MediaFrame
        key={item.id}
        className="relative h-[min(62dvh,38rem)] min-h-24 bg-background"
        loadingLabel={video ? "Loading video…" : "Loading photo…"}
        errorLabel={video ? "This video could not load." : "This photo could not load."}
      >
        {({ onLoad, onError }) => video ? (
          <video
            src={item.src}
            controls
            playsInline
            preload="metadata"
            aria-label={item.title}
            className="size-full object-contain"
            onLoadedMetadata={onLoad}
            onError={onError}
          >
            {item.captions && <track kind="captions" src={item.captions.src} srcLang={item.captions.language} label={item.captions.label} />}
          </video>
        ) : (
          <Image src={item.src} alt={item.alt} fill sizes={viewerSizes} loading="eager" className="object-contain" onLoad={onLoad} onError={onError} />
        )}
      </MediaFrame>
      {video && (
        <p id="gallery-video-description" className="shrink-0 px-3 py-3 text-sm leading-relaxed text-muted sm:px-4">{item.description}</p>
      )}
    </dialog>
  );
}

export function Gallery({ media }) {
  const [filter, setFilter] = useState("all");
  const [selection, setSelection] = useState(null);
  const items = filter === "all" ? media : media.filter((item) => item.kind === filter);
  const currentFilter = filters.find(({ kind }) => kind === filter);
  const single = items.length === 1;
  const quilted = filter === "all" && items.length >= 3 && items[0].kind === "photo";

  if (!media.length) {
    return <EmptyState className="mt-6" title="No gallery media yet" description="Check back for photos and videos from Baseline Arena." />;
  }

  return (
    <>
      <ScrollableNav as="div" role="group" aria-label="Filter gallery media" activeKey={filter}
        className="mt-5 mb-4 gap-2 sm:mt-6 sm:mb-5">
        {filters.map(({ label, kind }) => (
          <Button
            key={kind}
            type="button"
            variant="secondary"
            aria-pressed={filter === kind}
            className="px-4 focus-visible:ring-inset aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-black sm:px-5"
            onClick={() => setFilter(kind)}
          >
            {label}
          </Button>
        ))}
      </ScrollableNav>
      <p aria-live="polite" className="sr-only">{items.length} {filter === "all" ? "gallery items" : currentFilter.label.toLowerCase()}</p>
      {items.length ? (
        <ul aria-label="Gallery media" className={cn("grid gap-2 sm:gap-3", single ? "max-w-xl grid-cols-1" : "grid-cols-2 md:grid-cols-3")}>
          {items.map((item, index) => (
            <GalleryTile
              key={item.id}
              item={item}
              featured={quilted && index === 0}
              single={single}
              onOpen={(trigger) => setSelection({ index, trigger })}
            />
          ))}
        </ul>
      ) : (
        <EmptyState title={`No ${currentFilter.label.toLowerCase()} yet`} description="Check back for more from Baseline Arena." />
      )}
      {selection && (
        <GalleryViewer
          item={items[selection.index]}
          trigger={selection.trigger}
          onClose={() => setSelection(null)}
          onStep={single ? undefined : (offset) => setSelection({
            ...selection,
            index: (selection.index + offset + items.length) % items.length,
          })}
        />
      )}
    </>
  );
}
