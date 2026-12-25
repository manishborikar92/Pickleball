import assert from "node:assert/strict";
import { statSync } from "node:fs";
import test from "node:test";
import { galleryMedia } from "../src/config/gallery.config.js";

const publicDirectory = new URL("../public/", import.meta.url);

function assertPublicAsset(path, extension) {
  assert.match(path, /^\/(?:gallery\/)?[a-z0-9-]+\.[a-z0-9]+$/);
  assert.match(path, extension);
  const file = statSync(new URL(path.slice(1), publicDirectory));
  assert.ok(file.isFile() && file.size > 0, `${path} must be a non-empty public file`);
}

test("gallery items have recognized media types, unique IDs and readable titles", () => {
  const ids = new Set();
  for (const { id, kind, title } of galleryMedia) {
    assert.ok(kind === "photo" || kind === "video", `Unknown media type ${kind}`);
    assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(!ids.has(id), `Duplicate gallery ID ${id}`);
    assert.match(title, /\S/);
    ids.add(id);
  }
});

test("gallery photos have local image assets and descriptive alternative text", () => {
  for (const { src, alt } of galleryMedia.filter(({ kind }) => kind === "photo")) {
    assertPublicAsset(src, /\.(?:png|jpe?g|webp|avif)$/);
    assert.match(alt, /\S/);
  }
});

test("gallery videos have local MP4 files, posters, descriptions and valid caption references", () => {
  for (const { src, poster, secondaryPoster, description, captions } of galleryMedia.filter(({ kind }) => kind === "video")) {
    assertPublicAsset(src, /\.mp4$/);
    assertPublicAsset(poster, /\.(?:png|jpe?g|webp|avif)$/);
    if (secondaryPoster) {
      assert.notEqual(secondaryPoster, poster);
      assertPublicAsset(secondaryPoster, /\.(?:png|jpe?g|webp|avif)$/);
    }
    assert.match(description, /\S/);
    if (captions) {
      assertPublicAsset(captions.src, /\.vtt$/);
      assert.match(captions.language, /^[a-z]{2,3}(?:-[a-z0-9]+)*$/i);
      assert.match(captions.label, /\S/);
    }
  }
});
