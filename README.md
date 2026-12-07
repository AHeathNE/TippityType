# Tippity Type Foundry website

A static page showing the fonts from https://github.com/AHeathNE/TippityType.

Live at https://aheathne.github.io/TippityType/

## Publishing

The site is the `gh-pages` branch of the font repo; the fonts themselves stay on
`main`. GitHub Pages republishes whenever `gh-pages` is pushed:

    git add -A
    git commit -m "Describe the change"
    git push

## Preview locally

    python3 -m http.server 8734

then open http://localhost:8734

## Add or update fonts

Put the .otf files in `fonts/` (name them `Family-Style.otf`), then:

    python3 build.py

or copy straight from a checkout of the font repo's `main` branch (this replaces
`fonts/`):

    python3 build.py ../TippityType

Needs Python 3 and Pillow.

## Edit

- Font names and About text: `content/families.json`, then run `build.py`
- Special credit: add `"by": "Name"` to a family there. It shows on the About
  and Download tabs, in the credit line and in the zip's `README.txt`
- Page title: `js/title.js` draws "Tippity Type" in a random font on each visit.
  Large colour fonts and Blook are left out. Preview one with
  `?title=Cooper-Jell` on the end of the address.
- Game and app buttons: text, emoji and links are in the footer of `index.html`
- Background: Hayden Valley. To change it, put a `.jpg` in `art/backgrounds/`,
  run `build.py`, then point `css/site.css` at `img/bg-<name>.png` and update the
  photo credit in the footer of `index.html`

`data/`, `downloads/`, `previews/` and `img/bg-*` are generated. Don't edit them.

## Switching to 98.css

Swap the two theme stylesheets in `index.html`. Things to handle in the new
theme file or markup: 98.css writes tabs as `li[role=tab]` rather than buttons,
has no listbox style for the font list, and `.button-link` in `site.css` is
drawn to match Windows 7.
