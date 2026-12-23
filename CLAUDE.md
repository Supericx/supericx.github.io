# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Personal blog and portfolio site built with Jekyll, hosted on GitHub Pages.

## Development Commands

```bash
# Install dependencies
bundle install

# Serve locally with live reload and drafts (http://localhost:4000)
bundle exec jekyll serve --livereload --drafts

# Build only (output to _site/)
bundle exec jekyll build

# Lint (eslint.config.mjs), then browser tests (_tests/*.cjs, Playwright with the installed
# Chrome) against the served site. npx eslint --fix . corrects most style.
# GitHub Actions runs them on every push and pull request (.github/workflows/test.yml).
npm install && npm test
```

## Site Architecture

### Content
- **Blog posts**: `_posts/YYYY-MM-DD-title.md` (requires `layout: post` and `title` in front matter; an optional `description` is shown under the title on `/posts/`). `/posts/` (`posts.html`) lists them all by year; lists of posts use `_includes/post-list.html`.
- **Homepage** (`index.html`): a front page with the current project (the first in `_data/projects.yml`), the latest 3 posts and the latest 3 notes, each section with an "all … →" link.
- **Notes** (short posts): `_notes/YYYY-MM-DD-slug.md`, a collection with `layout: note` set by default, so a note needs only an empty front matter block (`---` twice) and its text; no title. The homepage lists the latest three as a journal (`_includes/notes-list.html`: the date opens the note; past 90 words a note shows its first paragraph and "more"), `/notes/` (`notes.html`) lists them all, and each note's page is an index card (`.sheet--note`: smaller, 5:3, blue rules on the text's line height, red line under the date). The page title is taken from the note's first words. A note mostly in Chinese gets `lang="zh-Hans"` at build time (`_includes/lang.html`), since the pages are marked as English. Each post and note shares from its own page, never from the lists: one "share" button (`_includes/share.html`, set like a link) at the end of the page, handled by one delegated listener in `assets/js/share.js`. Touch devices open the native share sheet where available; elsewhere a dialog offers Copy link, Email and native sharing where available.
- **Sharing**: every page's link preview uses `page.image` if set, else `assets/img/share.jpg` (1200×630: the golden-hour beach with an index card; rendered in headless Chrome from the earlier single-shader beach). Atom feeds, written by hand: `feed.xml` (posts) and `notes/feed.xml` (notes, titled by their first words), linked in the head and from `/notes/`.
- **Projects page**: `projects.html`, data in `_data/projects.yml`
- **About page**: `me/index.md`
- **Navigation**: `_data/navigation.yml` (posts, notes, about, contact; the site name in the header links home). An item's `section` marks it current on every page with that layout (any post, any note).
- **Renamed posts**: keep the old address working with `redirect_from:` in the front matter (jekyll-redirect-from)
- **Drafts**: `_drafts/` (shown only with `--drafts`)
- **Archived posts**: `_posts/archive/` (excluded from build via `_config.yml`)

### Layouts
- `_layouts/default.html` - Base HTML template; renders the header and `<main>` for every page
- `_layouts/post.html` - Blog post template (extends default)
- `_layouts/about.html` - About page template (extends default)
- `_layouts/project-page.html` - Project subpages such as support and privacy (extends default)
- `_includes/header.html` - The site name links home and is the `<h1>` only on the homepage. The same links appear inline on desktop and in a popover below 600px, whose button names the current page. With scripting and popover support the CSS lays the phone header out folded from the first paint, so the page doesn't jump when controls.js runs; without either, the links remain inline. A separate sun button opens the scene controls.
- `_includes/back-link.html` - Back link; takes optional `url` and `label` parameters. Only pages below a section use one (a post, a note, a project page); top-level pages are in the header.

### Design
Modern meets retro: a live, photoreal beach behind frosted glass and paper.
- `assets/js/beach/` - The background, drawn with three.js (no images or video), as ES modules loaded from `default.html` (an import map points `three` at the vendored build). Each file's opening comment explains how it works; this is the map:
  - `main.js` - Setup, the camera, quality, the frame loop and `window.Beach`.
  - `setting.js` - The scene and the weather as things to pick: remembered, overridden by `?scene=` or `?weather=`, faded in. `light.js` - What each one is, by the hour and by the day, and the light it casts on the page.
  - `scene.js` - One full-screen shader ray-traces sky, sea, surf and sand, writing HDR light and true depth. Its GLSL is in `glsl/` (`common.js`, `sky.js`, `surf.js`, `shading.js`), shared with the other passes so they agree on where the shore is and when each wave breaks.
  - `waves.js` - When each wave comes in and how big it is, for the picture and the sound.
  - `foam.js` - The surface and its foam, simulated on a grid. `spray.js`, `rain.js` and `gulls.js` are three.js objects drawn into the scene, depth-tested against the water.
  - `post.js` - The camera: anti-aliasing over time, depth of field, bloom, tone curve and grade.
  - `still.js` - The copy of the last picture that a reload shows first.
  - `util.js` - Full-screen passes, HDR targets and small helpers.
- Rules for the beach that the code alone doesn't tell you:
  - Coordinates: the shaders use beach coordinates (metres, z out to sea); the three.js scene has the sea along -z (`toScene` converts).
  - Everything follows the wall clock and keeps no state (apart from the foam grid and the anti-aliasing), so the sea carries on between pages and a still can be drawn at any moment.
  - Quality levels are uniforms and draw ranges only, so stepping down never recompiles a shader.
  - What the paper hides isn't drawn (`leaveOutPaper`), so anything new that covers or uncovers the beach needs checking against it. The canvas is resized only just before a frame is drawn, since resizing blanks it.
  - Without a GPU (`hasGPU`; GitHub's runners have none) the beach would freeze the page, so the CSS gradient on `<html>` shows instead. Tests can't assume `window.Beach`.
  - The passes are `ShaderMaterial`s, so three.js's shader chunks are available; it already adds its colour-space functions to every shader, so don't include those again.
  - Realism, learned the hard way: spray stays low and is gone in about a second, or it reads as steam; thick whitewater collapses within a few seconds and thin lace lingers longer; crests arrive unevenly, never as one straight line; most of the view is wet sand, so that matters most.
- `assets/js/vendor/three.min.js` - three.js r187, minified to only the classes the beach uses. If the beach needs another three.js class, rebuild it: download `three@0.187.0` from npm, then with esbuild bundle an entry file `export { …every THREE.X used in assets/js/beach… } from '<package>/build/three.module.js'` (`--bundle --format=esm --minify --legal-comments=inline`).
- main.js sets four variables on `<html>`: `--color-muted` (grey ink darkened as the paper's light dims, to keep 4.5:1 contrast), `--paper-light` (the color of the light on the paper: warm at golden hour, cool and dim at night), `--paper-shadow-x` (the paper's shadow falls away from the sun or moon) and `--sun-x` (-1 to 1, which side the sun or moon is on).
- `_sass/_navigation.scss` - The header, its phone menu, the scene panel and the zen dock share one surface, `.glass`: smoked frosted glass (`backdrop-filter` blurs and dims the scene; don't boost saturation, it turns plastic) with a 1px rim brightest on the `--sun-x` side, text in Inconsolata in the paper's colour. Menus that open over the paper use denser smoke. The current page is underlined, like a link. Solid surfaces under reduced transparency, more contrast or forced colours.
- `<div class="sheet">` wraps `<main class="paper">`. The paper has embossed grain (SVG `feConvolveMatrix` with `edgeMode="wrap"`, so the tile repeats without seams), faint mottling, a top-light gradient, the scene's light color multiplied in, and warm ink. On wider screens the paper has letter proportions (`aspect-ratio: 8.5 / 11`, growing with content) and about one-inch margins, and the paper stays square. `.sheet` is its own stacking context; its `::before` is a second sheet peeking out underneath, turned 0.15° about its top edge (keep it tiny: long posts are thousands of pixels tall, so the angle grows into a visible offset at the bottom).
- Long-form prose is set like a printed page: consecutive paragraphs are indented with no blank line between them, with hyphenation and `text-wrap: pretty`. The homepage lists are laid out like a table of contents (title, dotted leader, date).
- `assets/js/pages.js` loads internal blog links into the existing wrapper, updates the header and metadata, and restores scroll positions for browser history. The canvas, scene controls and audio stay live. Ordinary links work without JavaScript and when a page comes from a different build. Use a shared module or delegated events for new behaviors inside the sheet, since scripts in fetched HTML do not execute.
- The sheet is replaced immediately when the next page loads. `assets/js/reading.js` tracks progress on the current article.
- `assets/js/controls.js` and `_includes/scene-controls.html` - The sun button in the header opens a glass panel (Popover API) to pick the scene and the weather, turn the sound on and enter zen mode. Zen mode (`html.zen`) puts the header and paper away and shows a dock that fades with the cursor when idle; Esc returns.
- `assets/js/surf-sound.js` - Optional surf sound from filtered noise (Web Audio), timed to the same waves as the picture (`beach/waves.js`). A rain layer follows `Beach.rain()`. Off by default; the choice is remembered.
- `assets/img/favicon.svg` is a sun on the horizon; `favicon.png` is the fallback.
- Text colors are fixed to the paper; there is no dark-mode palette.

### Styling
- `assets/css/main.scss` - Main stylesheet, imports partials. Colours are custom properties on `:root`; those used at several strengths are kept as channels (`--ink: 43 38 33`) and written `tint(ink, 0.22)` (a Sass function in `_config.scss`, since GitHub Pages' old Sass can't read `rgb(var(--ink) / 0.22)` or other modern colour syntax). Don't write literal colours outside `:root` except inside a self-contained illustration (the bookmark, the sky swatches), and then as local custom properties.
- `_sass/_config.scss` - Variables: fonts, typography scale, spacing, breakpoints
- `_sass/_reset.scss` - CSS reset
- Deliberately plain, raw look on the paper: Inconsolata (monospace) for everything, including the header and the lists, default-blue links, lowercase link text ("all posts →", "share"). One exception: reading text (a post's title and body in `.prose`, a note's card, the about page) uses a system serif stack (Charter first).
- Modular scale typography (1.25 ratio)
- Breakpoints: 400px (narrowest phones), 600px (mobile) and 900px (tablet), only through the `below()` and `above()` mixins in `_config.scss`

### Scripts
- Every script is an ES module (`<script type="module">`, so they run in document order after parsing) written with `const`/`let` and arrow callbacks. The one exception is the small classic script in `default.html`'s head, which must run before the first paint. Modules that import others have empty front matter and stamp the build into the import (`?v={{ site.time | date: "%s" }}`, with double quotes so the source stays valid JavaScript).
- `default.html` preloads every module (`modulepreload`), so they arrive in one round trip instead of one per level of imports. The beach's modules are listed automatically (every Jekyll page under `assets/js/beach/`, which is why each has front matter); a new imported module outside it needs its own line.

## Deployment

Automatic via GitHub Pages on push to master branch.
