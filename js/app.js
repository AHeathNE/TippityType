/* Tippity Type Foundry viewer. No styling decisions live here. */
(function () {
  "use strict";

  const families = window.TT_FAMILIES || [];
  const $ = (id) => document.getElementById(id);
  const list = $("font-list");
  const stage = $("stage");
  const note = $("note");
  const viewer = $("viewer");
  const desktop = viewer.parentElement;
  const input = $("sample-input");
  const sizeRange = $("size-range");
  const styleSelect = $("style-select");
  const tabs = [...document.querySelectorAll("[role=tab]")];

  const PANGRAM = "Sphinx of black quartz, judge my vow.";
  const DIGITS = "0123456789";

  let family = null;
  let style = null;
  const loads = new Map(); // style.key -> Promise
  const loaded = new Set();

  // ------------------------------------------------------------ helpers

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props || {});
    node.append(...children);
    return node;
  }

  const sizeText = (bytes) =>
    bytes >= 1e6 ? (bytes / 1e6).toFixed(1) + " MB" : Math.ceil(bytes / 1e3) + " KB";

  const fontName = (s) => "tt-" + s.key;

  const supported = (s) => new Set(s.glyphs.join(""));

  function loadFont(s) {
    if (!loads.has(s.key)) {
      const face = new FontFace(fontName(s), `url("${encodeURI(s.file)}")`);
      const promise = face.load().then((f) => {
        document.fonts.add(f);
        loaded.add(s.key);
      });
      promise.catch(() => loads.delete(s.key)); // allow a retry
      loads.set(s.key, promise);
    }
    return loads.get(s.key);
  }

  /* Text in the current font. Characters it lacks are marked, so the browser
     never passes off another typeface as this one. */
  function setText(node, text, have, missing) {
    node.textContent = "";
    let run = "";
    const flush = () => { if (run) node.append(run); run = ""; };
    for (const ch of text) {
      if (/\s/.test(ch) || have.has(ch)) { run += ch; continue; }
      flush();
      if (missing) {
        missing.add(ch);
        node.append(el("span", { className: "missing" }, ch));
      }
    }
    flush();
  }

  const onlySupported = (text, have) =>
    [...text].filter((c) => c === " " || have.has(c)).join("").replace(/\s+/g, " ").trim();

  // ------------------------------------------------------------ specimen

  function previewImage() {
    return el("img", { className: "preview", src: style.preview, alt: `Specimen of ${family.name} ${style.label}` });
  }

  function loadButton() {
    const wanted = style;
    const button = el("button", { type: "button" }, `Load live font (${sizeText(style.size)})`);
    button.addEventListener("click", () => {
      button.disabled = true;
      button.textContent = "Loading…";
      loadFont(wanted).then(
        () => { if (style === wanted) render(); },
        () => { button.disabled = false; button.textContent = "Could not load. Try again"; });
    });
    return el("p", { className: "load-row" }, button);
  }

  function renderSpecimen() {
    stage.textContent = "";
    note.textContent = "";
    const live = !style.heavy || loaded.has(style.key);
    input.disabled = sizeRange.disabled = !live;

    if (!live) {
      stage.append(previewImage(), loadButton());
      note.textContent = "This is a large colour font, so a picture is shown first.";
      return;
    }

    const wanted = style;
    if (!loaded.has(style.key)) {
      stage.textContent = "Loading…";
      loadFont(wanted).then(
        () => { if (style === wanted) render(); },
        () => { if (style === wanted) stage.textContent = "This font could not be loaded."; });
      return;
    }

    const have = supported(style);
    const missing = new Set();
    const sample = el("div", { className: "specimen" });
    sample.style.fontFamily = `"${fontName(style)}"`;
    sample.style.fontSize = sizeRange.value + "px";

    if (input.value) {
      const p = el("p");
      setText(p, input.value, have, missing);
      sample.append(p);
    } else {
      for (const line of [family.name, PANGRAM, DIGITS]) {
        const text = onlySupported(line, have);
        if (text) sample.append(el("p", null, text));
      }
    }
    // The colour vector font also gets its picture: not every browser draws its colour.
    if (style.svgColor && !input.value) stage.append(previewImage());
    stage.append(sample);

    if (!input.value) {
      const waterfall = el("div", { className: "specimen waterfall" });
      waterfall.style.fontFamily = sample.style.fontFamily;
      const line = onlySupported(PANGRAM, have);
      for (const px of [48, 36, 24, 18]) {
        const p = el("p", null, line);
        p.style.fontSize = px + "px";
        waterfall.append(p);
      }
      stage.append(waterfall);
    }

    const notes = [];
    if (missing.size) notes.push("Not in this font: " + [...missing].join(" "));
    if (style.svgColor) notes.push("Live text shows in colour in Firefox and Safari. Chrome and Edge draw it in one colour.");
    note.textContent = notes.join(" · ");
    stage.scrollTop = 0;
  }

  // ------------------------------------------------------------ glyphs

  function renderGlyphs() {
    const panel = $("panel-glyphs");
    panel.textContent = "";
    if (style.heavy && !loaded.has(style.key)) {
      panel.append(previewImage(), loadButton());
      return;
    }
    const wanted = style;
    if (!loaded.has(style.key)) {
      panel.textContent = "Loading…";
      loadFont(wanted).then(
        () => { if (style === wanted) render(); },
        () => { if (style === wanted) panel.textContent = "This font could not be loaded."; });
      return;
    }

    const big = el("span", { className: "specimen" });
    big.style.fontFamily = `"${fontName(style)}"`;
    const label = el("span");
    const grid = el("div", { className: "glyph-grid" });

    const show = (group, button) => {
      const chars = [...group];
      big.textContent = chars[0];
      // Many fonts point accented and lowercase codes at one shape: list a few.
      const lines = chars.slice(0, 4)
        .map((c) => `${c}  U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
      if (chars.length > 4) lines.push(`+ ${chars.length - 4} more use this shape`);
      label.textContent = lines.join("\n");
      label.style.whiteSpace = "pre";
      grid.querySelector("[aria-pressed=true]")?.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
    };

    for (const group of style.glyphs) {
      const button = el("button", { type: "button", title: [...group].join(" ") }, [...group][0]);
      button.style.fontFamily = big.style.fontFamily;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => show(group, button));
      grid.append(button);
    }

    panel.append(el("div", { className: "glyph-big" }, big, label), grid);
    const first = style.glyphs.findIndex((g) => g.includes("A"));
    if (style.glyphs.length) show(style.glyphs[Math.max(first, 0)], grid.children[Math.max(first, 0)]);
  }

  // ------------------------------------------------------------ about, download

  // A family with a named maker ("by" in content/families.json).
  const specialCredit = () => family.by
    ? [el("p", { className: "special-credit" }, `Special credit: ${family.name} is by ${family.by}.`)]
    : [];

  function renderAbout() {
    const names = family.styles.map((s) => s.label).join(", ");
    const have = supported(style);
    const gaps = [];
    if (![..."abcdefghijklmnopqrstuvwxyz"].every((c) => have.has(c))) gaps.push("some lowercase letters");
    if (![...DIGITS].every((c) => have.has(c))) gaps.push("digits");
    if (![...".,!?"].every((c) => have.has(c))) gaps.push("some basic punctuation");

    const panel = $("panel-about");
    panel.replaceChildren(
      el("h2", null, family.name),
      ...specialCredit(),
      el("p", null, family.about || "No description yet."),
      el("p", null, `Styles: ${names}`));
    if (gaps.length) {
      panel.append(el("p", null, `Unfinished: ${style.label} is still missing ${gaps.join(", ")}.`));
    }
  }

  function renderDownload() {
    const rows = family.styles.map((s) =>
      el("tr", null,
        el("td", null, s.label),
        el("td", null, sizeText(s.size)),
        el("td", null, el("a", { href: encodeURI(s.file), download: s.file.split("/").pop() }, "Download OTF"))));

    $("panel-download").replaceChildren(
      el("h2", null, "Download " + family.name),
      ...specialCredit(),
      el("p", null,
        el("a", { className: "button-link", href: encodeURI(family.zip.file), download: family.id + ".zip" },
          `Download all styles (.zip, ${sizeText(family.zip.size)})`)),
      el("p", null, "The zip includes the licence."),
      el("table", null, el("tbody", null, ...rows)),
      el("h2", null, "Licence"),
      el("p", null, "Free to use for non-commercial creative purposes. Shared under Creative Commons Attribution-NonCommercial-ShareAlike 4.0: give credit, no commercial use, and share any changed version under the same licence."),
      el("p", null, `Credit line: ${family.name} by ${family.by ? family.by + ", " : ""}Tippity Type Foundry, CC BY-NC-SA 4.0`),
      el("p", null,
        el("a", { href: "https://creativecommons.org/licenses/by-nc-sa/4.0/" }, "Licence summary"),
        " · ",
        el("a", { href: "LICENCE.txt" }, "Full licence text")));
  }

  // ------------------------------------------------------------ selection

  const activeTab = () => tabs.find((t) => t.getAttribute("aria-selected") === "true");

  function render() {
    // Only the visible panel is built, so hidden tabs never fetch fonts.
    const name = activeTab().id.slice(4);
    ({ specimen: renderSpecimen, glyphs: renderGlyphs, about: renderAbout, download: renderDownload })[name]();
  }

  function selectStyle(index) {
    style = family.styles[index];
    styleSelect.value = String(index);
    $("status-glyphs").textContent = `${style.glyphs.length} glyphs`;
    stage.scrollTop = 0;
    render();
  }

  function selectFamily(id, scroll) {
    family = families.find((f) => f.id === id) || families[0];
    viewer.classList.remove("is-closed", "is-minimized");
    $("viewer-title").textContent = family.name;
    document.title = `${family.name} · Tippity Type`;

    for (const item of list.children) {
      const on = item.dataset.id === family.id;
      if (on) {
        item.setAttribute("aria-selected", "true");
        list.setAttribute("aria-activedescendant", item.id);
        if (scroll) item.scrollIntoView({ block: "nearest" });
      } else {
        item.removeAttribute("aria-selected"); // 7.css highlights on presence
      }
    }

    styleSelect.replaceChildren(...family.styles.map((s, i) => el("option", { value: String(i) }, s.label)));
    styleSelect.disabled = family.styles.length < 2;
    const count = family.styles.length;
    $("status-styles").textContent = `${count} ${count === 1 ? "style" : "styles"}`;
    selectStyle(0);
    history.replaceState(null, "", "#" + family.id);
  }

  function selectTab(tab) {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")).hidden = !on;
    }
    render();
  }

  // ------------------------------------------------------------ wiring

  if (!families.length) {
    stage.textContent = "No font data found. Run: python3 build.py";
    return;
  }

  families.forEach((f) => {
    const item = el("li", { id: "font-" + f.id }, f.name);
    item.setAttribute("role", "option");
    item.dataset.id = f.id;
    item.addEventListener("click", () => selectFamily(f.id));
    list.append(item);
  });

  list.addEventListener("keydown", (event) => {
    const now = families.indexOf(family);
    const next = {
      ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: families.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectFamily(families[Math.max(0, Math.min(families.length - 1, next))].id, true);
  });

  tabs.forEach((tab, i) => {
    tab.tabIndex = i ? -1 : 0;
    tab.addEventListener("click", () => selectTab(tab));
    tab.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      const next = tabs[(i + step + tabs.length) % tabs.length];
      selectTab(next);
      next.focus();
    });
  });

  styleSelect.addEventListener("change", () => selectStyle(Number(styleSelect.value)));
  input.addEventListener("input", renderSpecimen);
  sizeRange.addEventListener("input", () => {
    $("size-out").textContent = sizeRange.value + " px";
    const sample = stage.querySelector(".specimen");
    if (sample) sample.style.fontSize = sizeRange.value + "px";
  });

  $("btn-min").addEventListener("click", () => viewer.classList.toggle("is-minimized"));
  $("btn-max").addEventListener("click", () => {
    viewer.classList.remove("is-minimized");
    const on = desktop.classList.toggle("is-maximized");
    $("btn-max").setAttribute("aria-label", on ? "Restore" : "Maximize");
  });
  $("btn-close").addEventListener("click", () => {
    desktop.classList.remove("is-maximized");
    $("btn-max").setAttribute("aria-label", "Maximize");
    viewer.classList.add("is-closed");
  });

  window.addEventListener("hashchange", () => selectFamily(location.hash.slice(1), true));

  const start = location.hash.slice(1);
  selectFamily(families.some((f) => f.id === start) ? start : families[0].id, true);
})();
