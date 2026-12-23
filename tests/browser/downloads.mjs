// Finding the downloads: the button by the title, "Get this photo" in the
// viewer, where codes come from, and the home page not repeating its hero.

import { openPage, wait } from "./helpers.mjs";

export default async function ({ context, base, check }) {
  const page = await openPage(context);
  await page.goto(base, { waitUntil: "networkidle0" });
  const hero = await page.$eval(".hero-title-link", (a) => a.getAttribute("href"));
  const cards = await page.$$eval("#set-grid .set-card", (all) => all.map((a) => a.getAttribute("href")));
  check("the hero's set is not repeated in the grid", cards.length > 0 && !cards.includes(hero), `${hero} in ${cards}`);

  await page.goto(`${base}/sets/coastline`, { waitUntil: "networkidle0" });
  check("a set with downloads has the button", Boolean(await page.$("#download-link:not([hidden])")));
  check("the code box says what to do without a code", Boolean(await page.$('#license-where a[href="#contact"]')));
  await page.click(".thumb-button");
  await page.waitForSelector("#lightbox[open]");
  await wait(600);
  await page.click("#lightbox-get");
  await wait(1500);
  const after = await page.evaluate(() => {
    const box = document.getElementById("license-code").getBoundingClientRect();
    return { open: document.getElementById("lightbox").open, focus: document.activeElement.id, seen: box.top >= 0 && box.bottom <= innerHeight, query: location.search };
  });
  check("Get this photo closes the viewer and lands on the code box", !after.open && after.focus === "license-code" && after.seen && !after.query, JSON.stringify(after));

  await page.goto(`${base}/sets/forest`, { waitUntil: "networkidle0" });
  check("a set without downloads has neither", !(await page.$("#download-link")) && !(await page.$("#license-panel")));
  await page.click(".thumb-button");
  await page.waitForSelector("#lightbox[open]");
  check("nor the button in the viewer", await page.$eval("#lightbox-get", (b) => b.hidden && b.offsetWidth === 0));
  check("no errors", page.problems.length === 0, page.problems.join(" | "));
  await page.close();
}
