// Full-screen photo viewer ("lightbox").
//
// Open it by tapping a photo. Then:
//   next / previous   swipe left or right, the arrow keys, or the < > buttons
//   first / last      the Home and End keys
//   close             swipe down, Escape, the × button, or the phone's Back button
//   zoom              pinch with two fingers; then one finger looks around
//
// Each photo has its own address (/sets/kyoto?photo=3), so it can be shared,
// and a reload or a shared link opens that photo. Back closes the viewer.
//
// In browsers that can (Chrome, Edge, Safari 18), the photo grows out of its
// place in the grid when opened and shrinks back into it when closed (a "view
// transition"). Elsewhere, and for visitors who asked for less motion, it fades.
//
// Slow connections: a visitor on a slow connection, or with "data saver" on,
// first gets the 1200 px file instead of the 3000 px one (about a fifth of the
// data). The full file follows only when they zoom in, or stay on the photo
// for a moment (connection.js decides what counts as slow).
//
// It uses the built-in <dialog> element, which gives us for free: showing on top
// of everything, closing on Escape, and keeping keyboard focus inside while open.

import { connection, noteFullLoad } from "./connection.js";
import { img as imageUrl, viewerSrcset } from "./images.js";
import { t } from "./text.js";

const SWIPE_DISTANCE = 50; // pixels a finger must travel to count as a swipe
// A quick flick counts too, even when it is short: pixels per millisecond.
const FLICK_SPEED = 0.4;
const FLICK_MIN = 20; // ...but not a tap that wobbled a little
// A new photo settles in from the side it came from (a swipe, a click on ‹ ›).
// Same timing as --dur-short and --ease-out in style.css. The arrow keys
// change photos instantly: keyboard users want speed, not movement.
const SETTLE = { duration: 220, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
const SETTLE_DISTANCE = 24; // pixels
// On a slow connection: how long the visitor stays on a photo before its
// full-size file is fetched after all. Flicking through a set costs little.
const STAY_BEFORE_FULL = 2000; // milliseconds

// downloadUrl(photo): optional; returns a download address for this photo, or ""
// when it cannot be downloaded (no license code entered, or no clean copy).
// thumbFor(index): optional; the grid button of that photo, for the grow and
// shrink effect and to put keyboard focus back on the photo last viewed.
// visible(index): optional; false for photos the set page's filter hides
// ("Find my photos"); the viewer then steps over them and counts only the rest.
// onShow(photo): optional; called each time a photo is shown (the heart button).
export function createLightbox(photos, { downloadUrl = () => "", thumbFor = () => null, visible = () => true, onShow = () => {} } = {}) {
  const dialog = document.getElementById("lightbox");
  const img = document.getElementById("lightbox-img");
  const info = document.getElementById("lightbox-info");
  const caption = document.getElementById("lightbox-caption");
  const camera = document.getElementById("lightbox-camera");
  const counter = document.getElementById("lightbox-counter");
  const download = document.getElementById("lightbox-download");
  const prevButton = document.getElementById("lightbox-prev");
  const nextButton = document.getElementById("lightbox-next");
  const status = document.getElementById("lightbox-status");
  const problem = document.getElementById("lightbox-problem");
  const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let index = 0;
  let direction = 1; // which way the visitor is moving through the set
  let returnFocusTo = null;
  let cleanedUp = true;
  // What the visitor last asked for (open or closed). Set at once, while the
  // grow/shrink effect still runs, so quick Back/Forward presses end up right.
  let wantOpen = false;
  const closeButton = document.getElementById("lightbox-close");

  // from: -1 or 1 to let the photo settle in from the left or the right (see
  // SETTLE above); 0, the default, shows it at once.
  let settling = null;
  // The photos being gone through: those the filter shows, and the one on screen.
  const shownList = () => photos.map((_, i) => i).filter((i) => visible(i) || i === index);
  const neighbour = (step) => {
    const list = shownList();
    return list[(list.indexOf(index) + step + list.length) % list.length];
  };

  function show(newIndex, { from = 0 } = {}) {
    const previous = index;
    const step = newIndex < previous ? -1 : 1;
    index = (newIndex + photos.length) % photos.length; // wrap around at the ends
    // Step over photos the filter hides, in the direction of travel.
    for (let n = 0; n < photos.length && index !== previous && !visible(index); n++) {
      index = (index + step + photos.length) % photos.length;
    }
    if (index !== previous) direction = step;
    const photo = photos[index];

    // Show the grid picture at once (already downloaded, so instant), then swap
    // in the large version as soon as it arrives. No blank screen while waiting:
    // underneath is the photo's tiny blurry preview (see style.css).
    img.removeAttribute("srcset");
    img.src = photo.gridSrc || imageUrl(photo.thumb_key);
    img.alt = photo.alt_text;
    if (photo.placeholder) img.style.setProperty("--ph", `url("${photo.placeholder}")`);
    else img.style.removeProperty("--ph");
    setState("loading");
    // Its final size from the start (see style.css), so it does not grow when
    // the large file replaces the smaller grid one.
    if (photo.width && photo.height) {
      img.style.setProperty("--ratio", photo.width / photo.height);
      img.style.setProperty("--w", `${photo.width}px`);
    } else {
      img.style.removeProperty("--ratio");
      img.style.removeProperty("--w");
    }
    settling?.cancel();
    settling = null;
    if (from && dialog.open && !lessMotion.matches) {
      settling = img.animate(
        [{ opacity: 0, transform: `translateX(${from * SETTLE_DISTANCE}px)` }, { opacity: 1, transform: "none" }],
        SETTLE,
      );
    }
    clearTimeout(stayTimer);
    waitingForFull = null;
    const { slow, reason } = connection();
    if (slow && !zoomed() && !photo.fullLoaded) showLighter(photo, reason);
    else showFull(photo);

    caption.textContent = photo.caption;
    caption.hidden = !photo.caption;
    camera.textContent = photo.camera_info || "";
    camera.hidden = !photo.camera_info;
    info.hidden = caption.hidden && camera.hidden;
    const list = shownList();
    const position = list.indexOf(index) + 1;
    counter.textContent = `${position} / ${list.length}`;
    const href = downloadUrl(photo);
    download.hidden = !href;
    if (href) download.href = href;
    const single = list.length === 1;
    prevButton.hidden = nextButton.hidden = single;
    // Screen readers say this when the photo changes (not on opening, when
    // they already announce the viewer itself).
    status.textContent = dialog.open
      ? `${t("viewer.status", { n: position, total: list.length })}${photo.alt_text ? `: ${photo.alt_text}` : ""}`
      : "";
    onShow(photo);
    if (wantOpen) rememberAddress();
  }

  // The full 3000 px file: what every visitor gets on a normal connection.
  // quiet: it replaces a 1200 px picture already on show (a slow connection),
  // so no loading line, and a failure just leaves that picture.
  function showFull(photo, { quiet = false } = {}) {
    const large = loadLarge(photo);
    large.onload = () => {
      const url = large.currentSrc || large.src;
      noteFullLoad(url); // how fast it came, for the next photo's decision
      photo.fullLoaded = true;
      if (photos[index] !== photo) return; // moved on to another photo meanwhile
      img.src = url;
      setState("");
      // Only now start on the next one, so it does not slow this one down.
      if (!quiet) preload(neighbour(direction));
    };
    large.onerror = () => {
      if (photos[index] === photo && !quiet) setState("error");
    };
  }

  // A slow connection: the 1200 px file first. The full one follows when the
  // visitor stays on this photo, or zooms in (see the zoom listener below).
  // With "data saver" on, only zooming fetches it: they asked to save data.
  let stayTimer;
  let waitingForFull = null; // the photo on show in its 1200 px version
  function showLighter(photo, reason) {
    const lighter = new Image();
    lighter.src = imageUrl(photo.thumb_key);
    waitingForFull = photo;
    lighter.onload = () => {
      // Moved on meanwhile, or the full file was asked for already.
      if (photos[index] !== photo || waitingForFull !== photo) return;
      img.src = lighter.src;
      setState("");
      // The next photo's light version, so moving on still feels instant.
      if (reason !== "data-saver" && shownList().length > 1) {
        new Image().src = imageUrl(photos[neighbour(direction)].thumb_key);
      }
    };
    // The light file failed: try the full one, the way it always worked.
    lighter.onerror = () => {
      if (photos[index] === photo && waitingForFull === photo) upgrade();
    };
    if (reason !== "data-saver") stayTimer = setTimeout(upgrade, STAY_BEFORE_FULL);
  }

  function upgrade() {
    clearTimeout(stayTimer);
    const photo = waitingForFull;
    waitingForFull = null;
    if (photo && photos[index] === photo && wantOpen) showFull(photo, { quiet: dialog.dataset.state !== "loading" });
  }

  // The address follows the photo, a moment after the last change: Safari
  // refuses more than 100 address changes in a short time.
  let addressTimer;
  function rememberAddress() {
    clearTimeout(addressTimer);
    addressTimer = setTimeout(() => {
      if (!wantOpen || !history.state?.lightbox) return;
      try {
        history.replaceState({ lightbox: true }, "", photoAddress(index));
      } catch {} // over the browser's limit: the address just stays a little behind
    }, 250);
  }

  // "loading": a thin line moves along the top after a moment (style.css).
  // "error": the large file failed; the smaller one stays, with a note.
  function setState(state) {
    dialog.dataset.state = state;
    // Keyboard focus on "Try again" must not vanish with the note (it would
    // land outside the viewer, and the arrow keys would stop working).
    if (state !== "error" && problem.contains(document.activeElement)) closeButton.focus();
    problem.hidden = state !== "error";
  }
  img.addEventListener("error", () => setState("error"));
  problem.querySelector("button").addEventListener("click", () => show(index));

  // Start downloading the next photo (in the direction the visitor is going),
  // so moving on feels instant. Not when the visitor's device asks to save data.
  function preload(i) {
    const connection = navigator.connection;
    if (shownList().length < 2 || connection?.saveData || /2g/.test(connection?.effectiveType || "")) return;
    loadLarge(photos[i]);
  }

  function photoAddress(i) {
    return `${location.pathname}?photo=${i + 1}`;
  }

  // The viewer fills the screen, so "sizes" is the screen width. The browser
  // then picks the 2000 px version on phones and the 3000 px one on big screens.
  function loadLarge(photo) {
    const large = new Image();
    large.sizes = "100vw";
    large.srcset = viewerSrcset(photo); // empty for older photos: then src is used
    large.src = imageUrl(photo.display_key);
    return large;
  }

  // instant: no grow effect (used when the page opens straight on a photo).
  // push: false when the current history entry already is this viewer's (a
  // reload while a photo was open), so no extra Back step is added.
  function open(startIndex, opener, { instant = false, push = true } = {}) {
    if (wantOpen) return show(startIndex);
    returnFocusTo = opener;
    index = startIndex;
    show(startIndex);
    wantOpen = true;
    // The page is scrolled by us when the viewer closes (to the last photo),
    // not by the browser's memory of where it was.
    history.scrollRestoration = "manual";
    // Add a history entry, so the phone's Back button closes the viewer
    // instead of leaving the page.
    if (push) {
      try {
        history.pushState({ lightbox: true }, "", photoAddress(index));
      } catch {}
    }
    showDialog(instant);
  }

  function showDialog(instant) {
    morph("open", () => {
      if (!wantOpen || dialog.open) return; // closed again meanwhile
      // A photo dragged down to close keeps its place until the viewer is
      // gone (it shrinks or fades from there); put it back for this opening.
      img.style.transition = "none";
      img.style.transform = "";
      delete dialog.dataset.dragging;
      dialog.showModal();
      img.style.transition = "";
      document.body.classList.add("no-scroll");
      cleanedUp = false;
      status.textContent = "";
    }, instant);
  }

  // Every way of closing ends up here, so the cleanup happens exactly once:
  // back where the visitor was, on the photo they looked at last.
  function cleanUp() {
    if (cleanedUp) return;
    cleanedUp = true;
    clearTimeout(stayTimer);
    waitingForFull = null;
    document.body.classList.remove("no-scroll");
    const thumb = thumbFor(index);
    thumb?.scrollIntoView({ block: "nearest", behavior: "instant" });
    (thumb || returnFocusTo)?.focus({ preventScroll: true }); // put keyboard users back
    setState("");
    history.scrollRestoration = "auto";
  }

  // instant: no shrink effect (the browser already animated a back swipe).
  function closeNow(instant = false) {
    wantOpen = false;
    clearTimeout(addressTimer);
    if (!dialog.open) return cleanUp();
    // While the viewer still covers the page, bring the photo's place in the
    // grid into view, so it can shrink back into it.
    thumbFor(index)?.scrollIntoView({ block: "nearest", behavior: "instant" });
    morph("close", () => {
      if (wantOpen) return; // opened again meanwhile (a quick Forward)
      dialog.close();
      cleanUp();
    }, instant);
  }

  // × button, swipe down, Escape: go Back, which closes the viewer (popstate),
  // so the address bar and the Back button stay right.
  function close() {
    if (history.state?.lightbox) history.back();
    else closeNow();
  }

  window.addEventListener("popstate", (event) => {
    const wanted = Number(new URLSearchParams(location.search).get("photo")) - 1;
    if (history.state?.lightbox && photos[wanted]) {
      // Forward again onto a photo address: show that photo.
      if (wantOpen) show(wanted);
      else {
        index = wanted;
        show(wanted);
        wantOpen = true;
        history.scrollRestoration = "manual";
        showDialog(event.hasUAVisualTransition);
      }
    } else if (wantOpen) closeNow(event.hasUAVisualTransition);
  });
  // Escape: close the same way as the × button (with the shrink effect).
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  // The browser may still close the dialog itself (for example a second Escape).
  dialog.addEventListener("close", () => {
    if (wantOpen) {
      wantOpen = false;
      if (history.state?.lightbox) history.back();
    }
    cleanUp();
  });

  // ---------- Grow and shrink ----------
  // The picture in the grid and the picture in the viewer get the same
  // "view-transition-name" for a moment; the browser then animates one into the
  // other. update() makes the actual change (open or close the dialog).
  function morph(kind, update, instant = false) {
    const thumbImg = thumbFor(index)?.querySelector("img");
    const box = thumbImg?.getBoundingClientRect();
    const onScreen = box && box.bottom > 0 && box.top < innerHeight && box.width > 0;
    if (instant || !document.startViewTransition || lessMotion.matches || !onScreen) return update();
    const root = document.documentElement;
    const [from, to] = kind === "open" ? [thumbImg, img] : [img, thumbImg];
    root.classList.add("photo-transition");
    from.style.viewTransitionName = "photo";
    let transition;
    try {
      transition = document.startViewTransition(async () => {
        from.style.viewTransitionName = "";
        update();
        to.style.viewTransitionName = "photo";
        // Wait (briefly) for the picture to be ready, so it does not grow empty.
        if (kind === "open") await Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 150))]);
      });
    } catch {
      from.style.viewTransitionName = "";
      root.classList.remove("photo-transition");
      return update();
    }
    transition.finished.finally(() => {
      from.style.viewTransitionName = to.style.viewTransitionName = "";
      root.classList.remove("photo-transition");
    });
  }

  closeButton.addEventListener("click", close);
  // A click from the keyboard (Enter or Space on the button) has no pointer
  // position (detail is 0): that one changes the photo instantly too.
  prevButton.addEventListener("click", (event) => show(index - 1, { from: event.detail ? -1 : 0 }));
  nextButton.addEventListener("click", (event) => show(index + 1, { from: event.detail ? 1 : 0 }));

  dialog.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const list = shownList();
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: list[0], End: list.at(-1) }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    show(to);
  });

  // Tapping the dark area around the photo closes the viewer. With a mouse,
  // the dark space level with the photo, at its left and right, is where the
  // ‹ › buttons sit, and a click that just missed one used to close the
  // viewer: there it goes to the previous or next photo instead. The corners
  // and the space above and below the photo still close it.
  const mouse = window.matchMedia("(hover: hover) and (pointer: fine)");
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog && !event.target.classList.contains("lightbox-stage")) return;
    const photo = img.getBoundingClientRect();
    const levelWithPhoto = event.clientY >= photo.top && event.clientY <= photo.bottom;
    if (mouse.matches && shownList().length > 1 && levelWithPhoto) {
      if (event.clientX < photo.left) return show(index - 1, { from: -1 });
      if (event.clientX > photo.right) return show(index + 1, { from: 1 });
    }
    close();
  });

  // ---------- Swipes ----------
  // While a finger moves sideways, the photo moves with it; dragged down, it
  // follows the finger and shrinks a little, ready to close. Not with a mouse,
  // not while zoomed in, and not for visitors who asked for less motion (for
  // them a swipe still works, the photo just does not follow the finger).
  const fingers = new Set(); // pointers touching the screen now
  const zoomed = () => (window.visualViewport?.scale || 1) > 1.01;
  let start = null;

  // Zoomed in with two fingers: one finger then looks around the photo, like
  // anywhere else, instead of changing or closing it.
  window.visualViewport?.addEventListener("resize", () => {
    dialog.style.touchAction = zoomed() ? "auto" : "";
    // Zooming in is asking for detail: fetch the full-size file now.
    if (zoomed() && waitingForFull) upgrade();
  });

  // How the photo lets go when the finger lifts:
  //   "spring"  glides back to the middle (a swipe that was too short)
  //   "jump"    back to the middle at once (a new photo is about to settle in)
  //   "keep"    stays where it was dragged (the viewer closes from there)
  function release(event, how) {
    fingers.delete(event.pointerId);
    if (how === "keep") return;
    delete dialog.dataset.dragging;
    img.style.transition = how === "jump" ? "none" : "";
    img.style.transform = "";
    if (how === "jump") {
      void img.offsetWidth; // apply the jump now, before the spring-back is turned on again
      img.style.transition = "";
    }
  }

  // Far enough, or fast enough (a flick with a finger), to count.
  function counts(distance, elapsed, far, pointerType) {
    const flick = pointerType !== "mouse" && distance > FLICK_MIN && distance / elapsed > FLICK_SPEED;
    return distance > far || flick;
  }

  dialog.addEventListener("pointerdown", (event) => {
    if (event.isPrimary) fingers.clear(); // the first finger of a new touch
    fingers.add(event.pointerId);
    // A second finger means a pinch, not a swipe.
    start = fingers.size === 1 ? { x: event.clientX, y: event.clientY, t: event.timeStamp } : null;
  });
  dialog.addEventListener("pointermove", (event) => {
    if (!start || event.pointerType === "mouse" || fingers.size !== 1 || zoomed() || lessMotion.matches) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    img.style.transition = "none";
    if (Math.abs(dx) > Math.abs(dy)) {
      delete dialog.dataset.dragging;
      img.style.transform = `translateX(${dx}px)`;
    } else if (dy > 0) {
      // Down: follow the finger, a little smaller the further it goes.
      const shrink = 1 - Math.min(dy / innerHeight, 1) * 0.25;
      dialog.dataset.dragging = "";
      img.style.transform = `translateY(${dy}px) scale(${shrink})`;
    } else {
      delete dialog.dataset.dragging;
      img.style.transform = "";
    }
  });
  dialog.addEventListener("pointercancel", (event) => {
    start = null;
    release(event, "spring");
  });
  dialog.addEventListener("pointerup", (event) => {
    if (!start || zoomed()) {
      start = null;
      release(event, "spring");
      return;
    }
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const elapsed = Math.max(1, event.timeStamp - start.t);
    start = null;
    if (Math.abs(dx) > Math.abs(dy) && counts(Math.abs(dx), elapsed, SWIPE_DISTANCE, event.pointerType)) {
      release(event, "jump");
      // Finger moved left: the next photo, arriving from the right.
      if (dx < 0) show(index + 1, { from: 1 });
      else show(index - 1, { from: -1 });
    } else if (dy > Math.abs(dx) && counts(dy, elapsed, SWIPE_DISTANCE * 2, event.pointerType)) {
      release(event, "keep");
      close(); // swipe down
    } else {
      release(event, "spring");
    }
  });

  // Show or hide the Download button for the photo on screen (after a code was entered).
  function refresh() {
    if (dialog.open) show(index);
  }

  return { open, close, refresh };
}
