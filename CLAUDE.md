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

# Browser tests (_tests/*.cjs, Playwright with the installed Chrome), against the served site.
# GitHub Actions runs them on every push and pull request (.github/workflows/test.yml).
npm install && npm test
```

## Site Architecture

### Content
- **Blog posts**: `_posts/YYYY-MM-DD-title.md` (requires `layout: post` and `title` in front matter; an optional `description` is shown under the title on `/posts/`). `/posts/` (`posts.html`) lists them all by year; lists of posts use `_includes/post-list.html`.
- **Homepage** (`index.html`): a front page with the current project, the latest 3 posts and the latest 3 notes, each section with an "all … →" link.
- **Notes** (short posts): `_notes/YYYY-MM-DD-slug.md`, a collection with `layout: note` set by default, so a note needs only an empty front matter block (`---` twice) and its text; no title. The homepage lists the latest three as a journal (`_includes/notes-list.html`: the date opens the note; past 90 words a note shows its first paragraph and "more"), `/notes/` (`notes.html`) lists them all, and each note's page is an index card (`.sheet--note`: smaller, 5:3, blue rules on the text's line height, red line under the date). The page title is taken from the note's first words. Each post and note shares from its own page, never from the lists: one "share" button (`_includes/share.html`, set like a link) at the end of the page, handled by one delegated listener in `assets/js/share.js`. Touch devices open the native share sheet where available; elsewhere a dialog offers Copy link, Email and native sharing where available.
- **Sharing**: every page's link preview uses `page.image` if set, else `assets/img/share.jpg` (1200×630: the golden-hour beach with an index card; rendered in headless Chrome from the earlier single-shader beach). Atom feeds, written by hand: `feed.xml` (posts) and `notes/feed.xml` (notes, titled by their first words), linked in the head and from `/notes/`.
- **Projects page**: `projects.html`, data in `_data/projects.yml`
- **About page**: `me/index.md`
- **Navigation**: `_data/navigation.yml` (posts, notes, about, contact; the site name in the header links home). An item's `section` marks it current on every page with that layout (any post, any note).
- **Homepage "Current Project" links**: `_data/websites.yml`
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
- `assets/js/beach/` - The background, drawn with three.js (no images or video), as ES modules loaded from `default.html` (`<script type="module">`; an import map points `three` at the vendored build). Each module has empty front matter so Jekyll stamps the build into its imports (`?v={{ site.time }}`), which stops a browser mixing old and new modules from its cache; keep that on new modules.
  - `main.js` - Setup, quality, the camera, the frame loop and `window.Beach`. One `THREE.PerspectiveCamera` (eye height 1.7 m, focal length 1.5 screen heights) is turned by the pointer and scroll and jittered by a sub-pixel Halton offset each frame (`setViewOffset`) for anti-aliasing; the gulls' `DirectionalLight` (sun or moon), `HemisphereLight` (sky over sea and sand) and `FogExp2` are set from the scene's light. Coordinates: the shaders use beach coordinates (z out to sea); the three.js scene has the sea along -z (`toScene` in util.js converts). Caps at 30 fps and draws one still frame under `prefers-reduced-motion` (turning it on mid-visit stops the animation). On portrait screens the camera turns towards the sun or moon until its reflection sits in the outer third. Three quality levels (`QUALITY`: resolution, surf-march and spray steps, foam bubbles, droplet and raindrop counts, depth of field) are uniforms and draw ranges, so changing level never recompiles a shader; phones start at medium or low, a device that can't keep up steps down a level, then lowers resolution, and the level is kept for the visit (sessionStorage). On a visit's first page the shaders compile in the background (`compileAsync`, the canvas hidden by `.is-compiling`); on every page load the beach fades in (0.6 s). When the page is hidden it keeps a small, softened copy of the last frame and the light on the page (`keepStill`, localStorage `beach-still`); the inline script in `default.html`'s head shows them until the beach draws again (if under an hour old), so a reload doesn't flash the gradient or a daylit page, and otherwise switches the gradient to a night one after dark. A lost WebGL context pauses drawing and the beach redraws when it is restored. Without WebGL 2, or without a GPU (`failIfMajorPerformanceCaveat`: drawn in software the beach would freeze the page), the CSS gradient on `<html>` shows instead.
  - `glsl/` - The shader code, in four pieces shared by every pass so they agree on where the shore is and when each wave breaks: `common.js` (constants and noise), `sky.js` (sky, clouds, light and the open sea), `surf.js` (the wave clock, wave shape, foam and swash) and `shading.js` (water, sand and spray; scene only).
  - `scene.js` - One full-screen shader ray-traces sky, sea, surf and sand into a half-float target, with rays from the three.js camera's matrices; it writes linear HDR light and the true depth (`gl_FragDepth`), so everything drawn after it is depth-tested against the water. The surf runs on one clock: swell comes in every 9 seconds (each wave higher in some stretches of the shore than others and arriving unevenly along it, so a crest is never one straight line), steepens, breaks, runs in as a bore, washes up the sand and drains back. Within 70 m of the shore the waves are real geometry (`surfHeight`, ray-marched by `marchSurf`), so they rise, hide the water behind them and glow through their thin crests; further out the sea is flat with waves only in its normals. Foam is a body (`foamBody`): lace from Voronoi cell borders with soft edges, see-through where thin and opaque where thick, its tops brightest and its folds greyer, mottled by bubble cells; the swash edge is a thin frothy roll; its front lays uneven patches into the foam simulation, which the drain leaves stranded on the wet sand (drawn there too) to stretch and burst. The thin sheet on the sand has only faint ripples running across the draining flow. The foam's pattern travels with the water that carries it (fresh whitewater with its bore, the swash edge with the front, lingering foam in place) and each wave's foam has its own pattern; only the strongest one or two are drawn per pixel. A standing wave face glows only near its thin lip, darkens towards its foot and carries fine streaks of draining water; far out the swell is broad and low, the open-sea chop crosses at wide angles, and gusts and slicks show as drifting patches; a brief, low burst of spray hangs over each breaking lip and a faint haze hugs the surf (`sprayDensity`); keep it low and short-lived, or it reads as steam. Sand (`shadeSand`): pale beige-grey quartz flecked with dark, bright and reddish grains; dry sand has wind ripples about 12 cm apart at a slant (asymmetric, wandering, forking, faded before they get finer than a few pixels); the view mostly shows the swash zone, so wet sand matters most: warm tan and darker, glassy and sky-reflecting where the water has just drained, with rhomboid marks and swash marks (`swashMarks`) where recent waves stopped, wiped when a later wave runs further. The sky has lit, self-shadowed clouds, a horizon haze band, and pink-and-gold underlighting on the clouds around sunrise and sunset.
  - `foam.js` - Foam that lingers: a 256×128 simulation over the surf zone, ping-ponged each frame. Fresh whitewater feeds it; the bore nudges it in, the backwash drags it out, a longshore current and eddies stir it. It fades as real foam does: thick whitewater collapses within a few seconds, and the thin lace it leaves (drawn as separate rafts and streaks) lasts about half a minute. The scene reads it back as `lingeringFoam`.
  - `spray.js` - 24,000 droplets (points, placed with the three.js camera, depth-tested). Each belongs to a spot on the beach and is thrown off the lip when the wave there breaks (forward with the plunging water or up and back on the wind), then falls under full gravity within about a second, worked out from the clock alone.
  - `rain.js` - 3D rain: 12,000 streaks (line segments) falling through a box of air in front of the camera, slanted by the wind, fogged, depth-tested. Drawn into its own layer that shares the scene's depth texture and composited after anti-aliasing, which would otherwise average thin, fast streaks away.
  - `gulls.js` - Six gulls as three.js models: a smooth body and head, two-skin wings (grey top, white underside, black tips), `MeshStandardMaterial` lit by the scene's lights and fog, flapping by morph targets (glide, upstroke, downstroke). They circle over the surf; out by day, fewer in rain and fog.
  - `post.js` - The camera, reading distance from the depth texture: temporal anti-aliasing (accumulates the jittered frames in a brightness-compressed space, variance-clipped so moving things don't ghost), the rain layer, depth of field focused on the surf, bloom through a chain of half-size images, a light sharpen, a lens streak, a slight colour fringe, then three.js's `ACESFilmicToneMapping` and `sRGBTransferOETF`, the grade, vignette and grain. The passes are `ShaderMaterial`s, so three.js's shader chunks (`<packing>`, `<tonemapping_pars_fragment>`) are available; three.js already adds its colour-space functions to every shader, so don't include those again.
  - `light.js` - The five scenes of the day and how local time blends them, the day's weather and what it does to the light, and the paper's colours (`paperLight`, `mutedInk`, `paperShadowX`, `sunSide`): plain functions of a scene, no drawing.
  - `util.js` - Full-screen passes, HDR targets (optionally with a float depth texture), the beach-to-scene coordinate conversion, and small helpers (`lerp`, `smoothstep`, `halton`, `clock`).
  - Lighting follows the visitor's local time or the scene they picked (`window.Beach.setScene`, remembered in localStorage) and changes gradually; `?scene=dawn|day|golden|dusk|night` forces one. Weather works the same way (`window.Beach.setWeather`, `?weather=clear|cloudy|rain|fog`; `auto` picks one per day): main.js dims and greys the light for it (`weathered`) and passes cloud cover, rain, fog and wind to the shaders. Time follows the wall clock so the sea continues seamlessly between pages. The camera turns slightly with the pointer and tilts down as the page scrolls.
- `assets/js/vendor/three.min.js` - three.js r187, minified to only the classes the beach uses. If the beach needs another three.js class, rebuild it: download `three@0.187.0` from npm, then with esbuild bundle an entry file `export { …every THREE.X used in assets/js/beach… } from '<package>/build/three.module.js'` (`--bundle --format=esm --minify --legal-comments=inline`).
- main.js sets four variables on `<html>`: `--color-muted` (grey ink darkened as the paper's light dims, to keep 4.5:1 contrast), `--paper-light` (the color of the light on the paper: warm at golden hour, cool and dim at night), `--paper-shadow-x` (the paper's shadow falls away from the sun or moon) and `--sun-x` (-1 to 1, which side the sun or moon is on).
- `_sass/_navigation.scss` - The header, its phone menu, the scene panel and the zen dock share one surface, `.glass`: smoked frosted glass (`backdrop-filter` blurs and dims the scene; don't boost saturation, it turns plastic) with a 1px rim brightest on the `--sun-x` side, text in Inconsolata in the paper's colour. Menus that open over the paper use denser smoke. The current page is underlined, like a link. Solid surfaces under reduced transparency, more contrast or forced colours.
- `<div class="sheet">` wraps `<main class="paper">`. The paper has embossed grain (SVG `feConvolveMatrix` with `edgeMode="wrap"`, so the tile repeats without seams), faint mottling, a top-light gradient, the scene's light color multiplied in, and warm ink. On wider screens the paper has letter proportions (`aspect-ratio: 8.5 / 11`, growing with content) and about one-inch margins, and the paper stays square. `.sheet` is its own stacking context; its `::before` is a second sheet peeking out underneath, turned 0.15° about its top edge (keep it tiny: long posts are thousands of pixels tall, so the angle grows into a visible offset at the bottom).
- Long-form prose is set like a printed page: consecutive paragraphs are indented with no blank line between them, with hyphenation and `text-wrap: pretty`. The homepage lists are laid out like a table of contents (title, dotted leader, date).
- `assets/js/pages.js` loads internal blog links into the existing wrapper, updates the header and metadata, and restores scroll positions for browser history. The canvas, scene controls and audio stay live. Ordinary links work without JavaScript and when a page comes from a different build. Use a shared module or delegated events for new behaviors inside the sheet, since scripts in fetched HTML do not execute.
- The sheet is replaced immediately when the next page loads. `assets/js/reading.js` tracks progress on the current article.
- `assets/js/controls.js` and `_includes/scene-controls.html` - The sun button in the header opens a glass panel (Popover API) to pick the scene and the weather, turn the sound on and enter zen mode. Zen mode (`html.zen`) puts the header and paper away and shows a dock that fades with the cursor when idle; Esc returns.
- `assets/js/surf-sound.js` - Optional surf sound from filtered noise (Web Audio), timed to the waves from the clock: `surfOffset(0)` is 0 in the shader, so a bore reaches the shore straight ahead every time clock / 9 s passes a whole number. Keep `PERIOD`, `LENGTH` and `hash` in step with `assets/js/beach/glsl/surf.js` and `glsl/common.js`. A rain layer follows `Beach.rain()`. Off by default; the choice is remembered.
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
