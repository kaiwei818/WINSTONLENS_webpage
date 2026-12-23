// Builds the HTML for set cards and photo thumbnails ON THE SERVER, so the
// pages arrive complete. Search engines (and link previews) read that first
// version of the page; when it said only "Loading...", Google decided the page
// was empty and refused to index it ("Soft 404").
//
// The image-size choices (srcset) come from public/js/images.js, the same file
// the browser uses, so both always agree.

import { gridSrcset, heroSrcset, img } from "../public/js/images.js";
import { localized, monthYear, translator } from "./i18n.js";
import { PLACEHOLDER_MAX, PLACEHOLDER_PATTERN } from "../public/js/placeholder.js";
import { SPORTS, tagList } from "../public/js/tags.js";

// A photo's tiny blurry preview (migrations/0010), or "" when it has none or
// it is not the small image data: address it should be. Checked on the way in
// (upload, edit) and again on the way out, since it goes into the page's CSS.
export function cleanPlaceholder(value) {
  const text = String(value ?? "");
  return text.length <= PLACEHOLDER_MAX && PLACEHOLDER_PATTERN.test(text) ? text : "";
}

// style="--ph: url('data:...')" for an element that shows the preview
// (see "Blurry previews" in style.css), or nothing.
function placeholderSpan(value) {
  const ph = cleanPlaceholder(value);
  return ph ? `<span class="placeholder" aria-hidden="true" style="--ph: url('${ph}')"></span>` : "";
}

// Turns text into something safe to put inside HTML: a "<" in a title shows
// as "<" and can never become a tag or a script.
export function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Data for the page's own JavaScript, inside <script type="application/json">.
// Browsers never run that kind of script. Replacing "<" stops text such as
// "</script>" in a caption from ending the block early.
export function jsonForPage(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

// The cover photo of a card, with its blurry preview under it. The first few
// load right away (they are on screen at once); the rest only when scrolled near.
// big: also offer the viewer-sized files, for a card as wide as the page.
function coverHtml(set, sizes, later, big = false) {
  if (!set.cover_thumb_key) return "";
  const photo = { width: set.cover_width, height: set.cover_height };
  const keys = { small_key: set.cover_small_key, thumb_key: set.cover_thumb_key };
  const srcset = big && set.cover_small_key
    ? heroSrcset(photo, { ...keys, medium_key: set.cover_medium_key, display_key: set.cover_display_key })
    : gridSrcset(photo, keys);
  return placeholderSpan(set.cover_placeholder) +
    `<img${later ? ` class="fade"` : ""} src="${escapeHtml(img(set.cover_thumb_key))}"` +
    (srcset ? ` srcset="${escapeHtml(srcset)}" sizes="${sizes}"` : "") +
    (later ? ` loading="lazy" decoding="async"` : "") +
    ` draggable="false" alt="">`; // decorative: the title already names the set
}

// How wide a home page card appears, for the browser to choose the right file
// ("sizes"). It must follow ".set-grid" in style.css: twelve columns, in a
// repeating run of five cards (7 + 5 columns, then 4 + 4 + 4), where a run
// that ends early stretches its last cards. If you change the layout there,
// change it here too, or covers load too small (soft) or too big (slow).
//
// index: the card's place, from 0. count: how many cards there are.
// Returns { sizes, full }; full = as wide as the page on computers.
export function cardSizes(index, count) {
  const place = index % 5;
  const last = index === count - 1;
  const secondLast = index === count - 2;
  let columns = 4;
  if (place === 0) columns = last ? 12 : 7;
  else if (place === 1) columns = 5;
  else if (place === 2) columns = last ? 12 : secondLast ? 6 : 4;
  else if (place === 3) columns = last ? 6 : 4;

  // Computers: the page is at most 1344 px wide inside its margins, with
  // 16 px between the 12 columns.
  const widest = Math.round(((1344 - 11 * 16) / 12) * columns + (columns - 1) * 16);
  const computer = `min(${Math.round((columns / 12) * 100)}vw, ${widest}px)`;
  // Tablets: two across, and an odd card left over at the end takes the row.
  const tablet = last && index % 2 === 0 ? "calc(100vw - 32px)" : "50vw";
  return {
    sizes: `(max-width: 639px) calc(100vw - 32px), (max-width: 1023px) ${tablet}, ${computer}`,
    full: columns === 12,
  };
}

// One card on the home page: the cover photo, and under it the title, then
// the place, the date and the number of photos side by side.
// lang: "en" or "zh" (lib/i18n.js), for the words and the set's own title.
export function setCardHtml(set, index, all = [], lang = "en") {
  const t = translator(lang);
  const { sizes, full } = cardSizes(index, all.length || index + 1);
  return cardHtml(set, {
    cover: coverHtml(set, sizes, index >= 3, full), // below the first rows: load when near
    heading: "h2",
    facts: [set.location, monthYear(set.date, lang), t("photos", { n: set.photo_count })],
  }, lang);
}

// The card itself, shared by the home page, the games row and "Related sets".
function cardHtml(set, { cover, heading, facts }, lang) {
  return `<li><a class="set-card" href="/sets/${encodeURIComponent(set.slug)}">` +
    `<span class="set-card-image">${cover}</span>` +
    `<span class="set-card-text">` +
    `<${heading}>${escapeHtml(localized(set.title, set.title_zh, lang))}</${heading}>` +
    `<span class="set-card-meta">${facts.filter(Boolean).map((fact) => `<span>${escapeHtml(fact)}</span>`).join("")}</span>` +
    `</span></a></li>`;
}

// The first screen of the home page: the set chosen by lib/hero.js. Its cover
// fills the screen from edge to edge, with its name in big letters, the start
// of its description and a button into the set over the photo's lower part.
// A portrait cover would lose most of itself in that wide frame, so it stands
// beside the text instead (.hero-split). The name, the cover and the button
// are three real links to the same set, so each works with a mouse, a finger
// and the keyboard on its own. labelKey: lib/hero.js's reason, as an i18n key.
export function heroHtml(set, labelKey = "hero.featured", lang = "en") {
  const t = translator(lang);
  const label = t(labelKey);
  const srcset = heroSrcset({ width: set.cover_width, height: set.cover_height }, {
    small_key: set.cover_small_key, thumb_key: set.cover_thumb_key,
    medium_key: set.cover_medium_key, display_key: set.cover_display_key,
  });
  const src = set.cover_medium_key || set.cover_display_key || set.cover_thumb_key;
  const description = String(localized(set.description, set.description_zh, lang) || "").split(/\n\s*\n/)[0].trim();
  const href = escapeHtml(`/sets/${encodeURIComponent(set.slug)}`);
  const title = escapeHtml(localized(set.title, set.title_zh, lang));
  const split = set.cover_height > set.cover_width;
  const sizes = split ? "(max-width: 899px) 100vw, min(58vw, 830px)" : "100vw";
  return `<div class="${split ? "hero-split" : "hero-full"}"><figure class="hero-figure">` +
    // The cover is decorative (alt=""), so the link carries the set's name.
    `<a class="hero-frame" href="${href}" aria-label="${title}">` +
    placeholderSpan(set.cover_placeholder) +
    `<img class="hero-image" src="${escapeHtml(img(src))}"` +
    (srcset ? ` srcset="${escapeHtml(srcset)}" sizes="${sizes}"` : "") +
    ` fetchpriority="high" draggable="false" alt="">` +
    `</a><figcaption class="hero-label">${escapeHtml(label)}</figcaption></figure>` +
    `<div class="hero-text">` +
    `<h1 class="hero-title"><a class="hero-title-link" href="${href}">${title}</a></h1>` +
    (description ? `<p class="hero-tagline">${escapeHtml(description)}</p>` : "") +
    `<a class="hero-link pill pill-on-photo" href="${href}">` +
    `${t("hero.view")}<span class="visually-hidden">: ${title}</span></a>` +
    `</div></div>`;
}

// The wide photo at the top of a set page: the cover, or for a portrait cover
// the set's first landscape photo, since a wide frame would cut off heads.
export function coverPhoto(photos, coverId) {
  const cover = photos.find((p) => p.id === coverId) || photos[0];
  if (!cover || cover.width >= cover.height) return cover || null;
  return photos.find((p) => p.width > p.height) || cover;
}
export function setCoverHtml(photo) {
  const srcset = heroSrcset(photo, photo);
  return placeholderSpan(photo.placeholder) +
    `<img class="hero-image" src="${escapeHtml(img(photo.medium_key || photo.display_key || photo.thumb_key))}"` +
    (srcset ? ` srcset="${escapeHtml(srcset)}" sizes="100vw"` : "") +
    ` fetchpriority="high" draggable="false" alt="">`; // decorative: the same photo is in the grid, described
}

// The home page's games section: the most photographed jersey numbers as
// links, and one card per game. tagged: from taggedPhotos (lib/queries.js).
export function topNumbersHtml(tagged, lang = "en", most = 8) {
  const counts = new Map();
  for (const photo of tagged) for (const n of tagList(photo.tags)) counts.set(n, (counts.get(n) || 0) + 1);
  const t = translator(lang);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, most)
    .map(([n, count]) => `<li><a href="/?category=${SPORTS}&amp;number=${n}" aria-label="${escapeHtml(t("find.result", { n: count, number: n }))}">${n}</a></li>`).join("");
}
export function gameCardHtml(set, lang = "en") {
  const t = translator(lang);
  return cardHtml(set, {
    cover: coverHtml(set, "(max-width: 639px) 70vw, 320px", true),
    heading: "h3",
    facts: [monthYear(set.date, lang), t("photos", { n: set.photo_count })],
  }, lang);
}

// One card in "Related sets" at the bottom of a set page: cover, title, and
// why it is related (see lib/related.js).
export function relatedCardHtml(set, lang = "en") {
  const t = translator(lang);
  const sizes = "(max-width: 479px) calc(100vw - 32px), (max-width: 1023px) 50vw, 340px";
  return cardHtml(set, {
    cover: coverHtml(set, sizes, true),
    heading: "h3",
    facts: [set.reason && t(set.reason.key, set.reason.values), t("photos", { n: set.photo_count })],
  }, lang);
}

// One photo in a set's grid: a button (so keyboard users can open it) with the
// picture inside. --ratio reserves the right space so nothing jumps while
// loading (see .photo-grid in style.css).
export function photoThumbHtml(photo, index, lang = "en") {
  const ratio = photo.width / photo.height;
  const srcset = gridSrcset(photo);
  // How wide the photo appears: about ratio x row height (220 px on phones,
  // 440 px on computers; --row-height in style.css), plus room for the row stretching to fill the width.
  const sizes = `(max-width: 600px) ${Math.round(ratio * 220 * 1.3)}px, ${Math.round(ratio * 440 * 1.2)}px`;
  const label = `${translator(lang)("viewer.thumb", { n: index + 1 })}${photo.alt_text ? `: ${photo.alt_text}` : ""}`;
  return `<li style="--ratio: ${ratio.toFixed(4)}">` +
    `<button type="button" class="thumb-button" data-index="${index}" aria-label="${escapeHtml(label)}">` +
    placeholderSpan(photo.placeholder) +
    // The first rows are on screen at once: they load first and simply appear
    // (a fade would make the page count as "shown" later). The rest load when
    // scrolled near, and fade in over their blurry preview.
    `<img${index >= 6 ? ` class="fade"` : ""} src="${escapeHtml(img(photo.thumb_key))}"` +
    (srcset ? ` srcset="${escapeHtml(srcset)}" sizes="${sizes}"` : "") +
    ` width="${photo.width}" height="${photo.height}"` +
    (index >= 6 ? ` loading="lazy" decoding="async"` : index < 2 ? ` fetchpriority="high"` : "") +
    ` draggable="false" alt="${escapeHtml(photo.alt_text)}">` +
    `</button></li>`;
}
