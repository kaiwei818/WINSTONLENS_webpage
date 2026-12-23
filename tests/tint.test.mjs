// The page colour read from a photo's tiny preview (lib/tint.js).

import assert from "node:assert/strict";
import { test } from "node:test";
import { photoTint, tintStyle } from "../lib/tint.js";

// A BMP preview filled with the given [r, g, b] pixels, one row.
function preview(...pixels) {
  const row = Math.ceil((pixels.length * 3) / 4) * 4;
  const bytes = Buffer.alloc(54 + row);
  bytes.write("BM");
  bytes.writeUInt32LE(54, 10);
  bytes.writeInt32LE(pixels.length, 18);
  bytes.writeInt32LE(1, 22);
  pixels.forEach(([r, g, b], i) => bytes.set([b, g, r], 54 + i * 3));
  return `data:image/bmp;base64,${bytes.toString("base64")}`;
}

test("the hue follows the photo", () => {
  assert.equal(photoTint(preview([255, 0, 0])).hue, 29); // OKLCH red
  assert.equal(photoTint(preview([0, 0, 255])).hue, 264); // OKLCH blue
});

test("a little blue among gray snow still gives blue, and gray gives no colour", () => {
  const { hue } = photoTint(preview([230, 230, 230], [230, 230, 230], [40, 80, 160]));
  assert.ok(hue > 240 && hue < 280, String(hue));
  assert.ok(photoTint(preview([128, 128, 128])).chroma < 0.002);
});

test("two strong colours do not cancel out to gray", () => {
  assert.ok(photoTint(preview([200, 30, 40], [30, 130, 60], [30, 130, 60])).chroma > 0.08);
});

test("anything that is not a preview gives no tint", () => {
  for (const bad of ["", null, "data:image/webp;base64,AAAA", "data:image/bmp;base64,Qk0=", preview([1, 2, 3]).slice(0, 80)]) {
    assert.equal(tintStyle(bad), "");
  }
});
