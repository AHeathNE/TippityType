/* The page title: "Tippity Type" in a random font, scaled to fill its window.
   Add ?title=Cooper-Jell (a font file name) to the address to preview one. */
(function () {
  "use strict";

  const TEXT = "Tippity Type";
  const SKIP = ["Blook"]; // abstract shapes: the title would not be readable

  const canvas = document.getElementById("title-canvas");
  const label = document.getElementById("title-font");

  // Large colour fonts are left out so a visit never starts with a big download.
  let choices = (window.TT_FAMILIES || [])
    .filter((family) => !SKIP.includes(family.id))
    .map((family) => ({
      family,
      styles: family.styles.filter((style) => {
        const have = new Set(style.glyphs.join(""));
        return !style.heavy && [...TEXT].every((c) => c === " " || have.has(c));
      }),
    }))
    .filter((choice) => choice.styles.length);

  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  // A family first, then a style, so big families don't come up more often.
  function choose() {
    const wanted = new URLSearchParams(location.search).get("title");
    for (const { family, styles } of choices) {
      const style = styles.find((s) => s.key === wanted);
      if (style) return { family, style };
    }
    const choice = pick(choices);
    return { family: choice.family, style: pick(choice.styles) };
  }

  function draw(font) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;

    const context = canvas.getContext("2d");
    context.scale(ratio, ratio);
    context.fillStyle = getComputedStyle(canvas).color;

    // Fit the drawn shapes, not the font's line box: these fonts vary wildly.
    context.font = `100px "${font}"`;
    const gap = 12; // between stacked lines, at 100px
    const layout = (texts) => {
      const lines = texts.map((text) => {
        const m = context.measureText(text);
        return {
          text,
          left: m.actualBoundingBoxLeft,
          up: m.actualBoundingBoxAscent,
          width: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
          height: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
        };
      });
      const total = lines.reduce((sum, line) => sum + line.height, gap * (lines.length - 1));
      const widest = Math.max(...lines.map((line) => line.width));
      return { lines, total, scale: Math.min((width - 24) / widest, (height - 16) / total) };
    };

    // Very wide fonts get tiny on one line, so stack the two words instead.
    const one = layout([TEXT]);
    const two = layout(TEXT.split(" "));
    const { lines, total, scale } = two.scale > one.scale * 1.25 ? two : one;

    context.font = `${100 * scale}px "${font}"`;
    let top = (height - total * scale) / 2;
    for (const line of lines) {
      context.fillText(
        line.text,
        (width - line.width * scale) / 2 + line.left * scale,
        top + line.up * scale);
      top += (line.height + gap) * scale;
    }
  }

  function show() {
    if (!choices.length) return;
    const { family, style } = choose();
    const name = "title-" + style.key;
    new FontFace(name, `url("${encodeURI(style.file)}")`).load().then(
      (face) => {
        document.fonts.add(face);
        label.textContent =
          "Set in " + family.name + (style.label === "Regular" ? "" : " " + style.label);
        new ResizeObserver(() => draw(name)).observe(canvas);
      },
      () => {
        // This one would not load: drop its family and try another.
        choices = choices.filter((c) => c.family !== family);
        show();
      });
  }

  show();
})();
