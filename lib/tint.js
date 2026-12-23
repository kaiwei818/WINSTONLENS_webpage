// A page's colour, taken from a photo. Every photo already has a tiny colour
// preview (public/js/placeholder.js: an 8-pixel-wide BMP as text), so the
// server can read its overall colour without opening the photo itself.
//
// Only the hue and how colourful it is are used. How light or dark the page is
// stays fixed in style.css ("Page tint"), so text is always readable.

// "data:image/bmp;base64,..." -> { hue: 0-360, chroma: 0-0.12 } in OKLCH, or
// null for anything that is not such a BMP (older photos have no preview).
export function photoTint(placeholder) {
  const [, base64] = /^data:image\/bmp;base64,([A-Za-z0-9+/=]+)$/.exec(placeholder || "") || [];
  if (!base64) return null;
  let bytes;
  try {
    bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  if (bytes.length < 58) return null;
  const view = new DataView(bytes.buffer);
  const [start, width, height] = [view.getUint32(10, true), view.getInt32(18, true), view.getInt32(22, true)];
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  if (width < 1 || height < 1 || start + rowSize * height > bytes.length) return null;

  // The main colour, not the average: red helmets and green seats average out to
  // gray. Pixels are sorted into 12 slices of the colour wheel, colourful ones
  // counting for more than snow and ice, and the fullest slice wins.
  const slices = Array.from({ length: 12 }, () => ({ a: 0, b: 0, total: 0 }));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = start + y * rowSize + x * 3;
      const [pa, pb] = oklabAB(bytes[i + 2], bytes[i + 1], bytes[i]);
      const weight = Math.hypot(pa, pb) + 0.001;
      const slice = slices[Math.floor((Math.atan2(pb, pa) / (2 * Math.PI) + 1) * 12) % 12];
      slice.a += pa * weight;
      slice.b += pb * weight;
      slice.total += weight;
    }
  }
  const main = slices.reduce((best, slice) => (slice.total > best.total ? slice : best));
  const [a, b] = [main.a / main.total, main.b / main.total];
  return {
    hue: Math.round((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
    chroma: Number(Math.min(0.12, Math.hypot(a, b)).toFixed(3)),
  };
}

// The style="" value for an element that takes the photo's colour, or "".
export function tintStyle(placeholder) {
  const tint = photoTint(placeholder);
  return tint ? `--tint-h: ${tint.hue}; --tint-c: ${tint.chroma}` : "";
}

// sRGB (0-255) to the two colour axes of OKLab.
function oklabAB(...rgb) {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
