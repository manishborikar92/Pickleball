import { Gallery } from "@/components/features/gallery/Gallery";
import { galleryMedia } from "@/config/gallery.config";
import { getPageMetadata } from "@/config/metadata.config";

const description = "Explore the courts and canteen at Baseline Arena in Besa, Nagpur.";

export const metadata = getPageMetadata({
  title: "Gallery",
  description,
  path: "/gallery",
});

export default function GalleryPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-7 pb-14 sm:px-6 sm:pt-10 sm:pb-20 lg:px-8">
      <h1 className="text-4xl font-black tracking-tight sm:text-5xl">Gallery</h1>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted sm:text-base">{description}</p>
      <Gallery media={galleryMedia} />
    </div>
  );
}
