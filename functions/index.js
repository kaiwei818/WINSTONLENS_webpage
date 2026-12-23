// GET /
// Serves public/index.html with the hero (the big featured photo, chosen by
// lib/hero.js) and the set cards already in it, plus link-preview tags
// (sharing your home page shows the cover of your first set).
//
// The cards are built here on the server, not in the browser, so the very first
// version of the page has your real content. Google judges pages largely by that
// first version; an empty "Loading..." page gets marked as a "Soft 404".

import { pickHero } from "../lib/hero.js";
import { withPageMeta } from "../lib/meta.js";
import { notFoundPage } from "../lib/not-found.js";
import { homeData } from "../lib/structured.js";
import { categoriesInUse, publishedSets, taggedPhotos } from "../lib/queries.js";
import { getSettings } from "../lib/settings.js";
import { escapeHtml, heroHtml, jsonForPage, setCardHtml } from "../lib/render.js";
import { SPORTS } from "../public/js/tags.js";
import { SITE } from "../lib/site.js";
import { joinList, langOf, localized, translator } from "../lib/i18n.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const lang = langOf(request);
  const t = translator(lang);
  const nameOf = (c) => localized(c.name, c.name_zh, lang);
  // ?category=landscape shows only that category. Plain links, so the filter
  // works without JavaScript and Google can follow each category page.
  const category = (url.searchParams.get("category") || "").slice(0, 60);
  const [sets, categories, { about_instagram }, tagged] = await Promise.all([
    publishedSets(env, category), categoriesInUse(env), getSettings(env, ["about_instagram"]),
    category === SPORTS ? taggedPhotos(env, SPORTS) : [],
  ]);
  const current = categories.find((c) => c.slug === category);
  // A category that does not exist (a typo, or one you deleted), or that has
  // no public sets: "not found", rather than an empty page that looks real.
  if (category && !current) return notFoundPage(env, request);
  const page = await env.ASSETS.fetch(new URL("/", url));

  const button = (href, name, active) =>
    `<a href="${href}"${active ? ' aria-current="page"' : ""}>${escapeHtml(name)}</a>`;
  const nav = categories.length
    ? button("/", t("home.all"), !current) +
      categories.map((c) => button(`/?category=${encodeURIComponent(c.slug)}`, nameOf(c), c === current)).join("")
    : "";

  // The hero: only on the main home page (lib/hero.js picks the set).
  const hero = category ? null : await pickHero(env, sets);
  // The set in the hero is not repeated in the grid under it (unless it is the only one).
  const cards = hero && sets.length > 1 ? sets.filter((s) => s.id !== hero.set.id) : sets;

  const filled = new HTMLRewriter()
    .on("#hero", {
      element(el) {
        if (hero) el.setInnerContent(heroHtml(hero.set, hero.label, lang), { html: true });
        else el.remove();
      },
    })
    // With the hero, the featured set's name is the page's main heading, so
    // "Photo sets" steps down to the next level.
    .on(".section-head h1", { element(el) { if (hero) el.tagName = "h2"; } })
    .on("#set-grid", { element(el) { el.setInnerContent(cards.map((s, i, all) => setCardHtml(s, i, all, lang)).join(""), { html: true }); } })
    .on("#category-nav", {
      element(el) {
        if (nav) el.setInnerContent(nav, { html: true });
        else el.remove();
      },
    })
    // The Sports page: one number search over all its sets (js/sports-search.js).
    // Every other page drops it.
    .on("#sports-data", {
      element(el) {
        if (tagged.length) el.setInnerContent(jsonForPage(sportsData(tagged, lang)), { html: true });
        else el.remove();
      },
    })
    .on("#sports-search, #number-results, script[data-sports]", { element(el) { if (!tagged.length) el.remove(); } })
    .on("#status", {
      element(el) {
        if (sets.length) el.remove();
        else el.setInnerContent(t("home.empty"));
      },
    })
    .transform(page);

  // "Winston Chang Photography" in the tab and in Google, and a description
  // that names what is here ("... landscape, sports, travel and wildlife").
  const list = joinList(categories.map((c) => (lang === "en" ? c.name.toLowerCase() : nameOf(c))), lang);
  const description = current
    ? t("home.category.description", { name: nameOf(current), owner: SITE.owner })
    : list ? t("home.description", { owner: SITE.owner, list }) : t("site.description");

  return withPageMeta(filled, {
    title: current ? nameOf(current) : t("home.title", { owner: SITE.owner }),
    description,
    url: current ? `${url.origin}/?category=${encodeURIComponent(current.slug)}` : url.origin + "/",
    image: (hero?.set || sets[0])?.cover_thumb_key ? `${url.origin}/img/${(hero?.set || sets[0]).cover_thumb_key}` : "",
    imageSize: thumbSize(hero?.set || sets[0]),
    imageAlt: localized((hero?.set || sets[0])?.title, (hero?.set || sets[0])?.title_zh, lang) || "",
    structuredData: current ? null : homeData(url.origin, about_instagram),
  });
}

// The tagged photos, grouped by set: [{ slug, title, photos: [{ n, image, ... }] }].
function sportsData(rows, lang) {
  const sets = new Map();
  for (const row of rows) {
    if (!sets.has(row.slug)) sets.set(row.slug, { slug: row.slug, title: localized(row.title, row.title_zh, lang), photos: [] });
    sets.get(row.slug).photos.push({ n: row.n, image: row.image_key, width: row.width, height: row.height, alt: row.alt_text, tags: row.tags });
  }
  return [...sets.values()];
}

// The cover's thumbnail is 1200 px on its long edge (or the photo's own size).
function thumbSize(set) {
  if (!set?.cover_width || !set?.cover_height) return null;
  const scale = Math.min(1, 1200 / Math.max(set.cover_width, set.cover_height));
  return { width: set.cover_width * scale, height: set.cover_height * scale };
}
