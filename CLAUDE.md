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
```

## Site Architecture

### Content
- **Blog posts**: `_posts/YYYY-MM-DD-title.md` (requires `layout: post` and `title` in front matter; an optional `description` is shown under the title on `/posts/`). `/posts/` (`posts.html`) lists them all by year; lists of posts use `_includes/post-list.html`.
- **Homepage** (`index.html`): a front page with the current project, the latest 3 posts and the latest 3 notes, each section with an "all … →" link.
- **Notes** (short posts): `_notes/YYYY-MM-DD-slug.md`, a collection with `layout: note` set by default, so a note needs only an empty front matter block (`---` twice) and its text; no title. The homepage lists the latest three as a journal (`_includes/notes-list.html`; past 90 words a note shows its first paragraph and "more"), `/notes/` (`notes.html`) lists them all, and each note's page is an index card (`.sheet--card`: smaller, 5:3, blue rules on the text's line height, red line under the date). The page title is taken from the note's first words. A note's card has a share button (`assets/js/share.js`): the system share sheet on touch devices, copy link elsewhere.
- **Sharing**: every page's link preview uses `page.image` if set, else `assets/img/share.jpg` (1200×630: the golden-hour beach with an index card; rendered from beach.js in headless Chrome). Atom feeds, written by hand: `feed.xml` (posts) and `notes/feed.xml` (notes, titled by their first words), linked in the head and from `/notes/`.
- **Projects page**: `projects.html`, data in `_data/projects.yml`
- **About page**: `me/index.md`
- **Navigation**: `_data/navigation.yml` (posts, notes, about, contact; the site name in the header links home). An item's `section` marks it current on every page with that layout (any post, any note).
- **Homepage "Current Project" links**: `_data/websites.yml`
- **Renamed posts**: keep the old address working with `redirect_from:` in the front matter (jekyll-redirect-from)
- **Archived posts**: `_posts/archive/` (excluded from build via `_config.yml`)

### Layouts
- `_layouts/default.html` - Base HTML template; renders the header and `<main>` for every page
- `_layouts/post.html` - Blog post template (extends default)
- `_layouts/about.html` - About page template (extends default)
- `_layouts/project-page.html` - Project subpages such as support and privacy (extends default)
- `_includes/header.html` - Site header with navigation; the site name links home and is the `<h1>` only on the homepage, every other page uses its own title as `<h1>`. On phones the sun button sits in the header's top-right corner.
- `_includes/back-link.html` - Back link; takes optional `url` and `label` parameters

### Design
Modern meets retro: a live, photoreal beach behind frosted glass and paper.
- `assets/js/beach.js` - The background. One WebGL fragment shader draws sky, sea, surf and sand procedurally (no images or video) onto `<canvas class="scene">`. The surf runs on one clock: swell comes in every 9 seconds, steepens, breaks, runs in as a bore, washes up the sand and drains back, leaving lacy foam (Voronoi cell borders) that thins into patches. Breaking waves throw up spray plumes that rise and blow back off the crest, and a thin mist hangs over the surf (`sprayDensity`, marched in front of the sea). Within 70 m of the shore the waves are real geometry (`surfHeight`, ray-marched by `marchSurf`), so they rise, hide the water behind them and glow through their thin crests; further out the sea is flat with waves only in its normals. The sky has lit, self-shadowed clouds (cheaper ones in reflections), a horizon haze band, and pink-and-gold underlighting on the clouds around sunrise and sunset. A camera pass adds sun glare and a lens streak, glitter bloom, soft focus on the foreground sand, an ACES curve, a cool/warm grade, a vignette and film grain. Lighting follows the visitor's local time or the scene they picked (`window.Beach.setScene`, remembered in localStorage) and changes gradually; `?scene=dawn|day|golden|dusk|night` forces one. Weather works the same way (`window.Beach.setWeather`, `?weather=clear|cloudy|rain|fog`; `auto` picks one per day): beach.js dims and greys the light for it (`weathered`) and passes cloud cover, rain, fog and wind to the shader, which thickens the clouds, draws rain streaks, roughens the sea, wets the sand and adds fog. Time follows the wall clock so the sea continues seamlessly between pages. The camera turns slightly with the pointer and tilts down as the page scrolls. Caps at 30 fps, lowers resolution on slow devices, renders one still frame under `prefers-reduced-motion`. Without WebGL the CSS gradient on `<html>` shows instead.
- beach.js sets three variables on `<html>`: `--paper-light` (the color of the light on the paper: warm at golden hour, cool and dim at night), `--paper-shadow-x` (the paper's shadow falls away from the sun or moon) and `--sun-x` (-1 to 1, which side the sun or moon is on).
- The header (and the scene panel and zen dock, via the `%glass` placeholder) is smoked frosted glass: `backdrop-filter` dims and slightly mutes the scene (don't boost saturation; it turns plastic), a 1px gradient rim (`::before`, masked to a ring) is brightest on the `--sun-x` side, and `::after` adds fine grain.
- `<div class="sheet">` wraps `<main class="paper">`. The paper has embossed grain (SVG `feConvolveMatrix` with `edgeMode="wrap"`, so the tile repeats without seams), faint mottling, a top-light gradient, the scene's light color multiplied in, and warm ink. On wider screens the paper has letter proportions (`aspect-ratio: 8.5 / 11`, growing with content) and about one-inch margins, and the paper stays square. `.sheet` is its own stacking context; its `::before` is a second sheet peeking out underneath, turned 0.15° about its top edge (keep it tiny: long posts are thousands of pixels tall, so the angle grows into a visible offset at the bottom).
- Long-form prose is set like a printed page: consecutive paragraphs are indented with no blank line between them, with hyphenation and `text-wrap: pretty`. The homepage lists are laid out like a table of contents (title, dotted leader, date).
- Page changes use cross-document view transitions, handled like a stack of paper: the scene and header stay, the old sheet is lifted and slid off to the left uncovering the new one, and going back lays the earlier sheet down on top again. An inline script in `default.html` renames the old sheet to `sheet-out` (`pageswap`) and marks back navigations with the `back` type (`pagereveal`). Speculation rules prefetch a page when the pointer rests on its link.
- `assets/js/controls.js` and `_includes/scene-controls.html` - The sun button in the header opens a glass panel (Popover API) to pick the scene and the weather, turn the sound on and enter zen mode. Zen mode (`html.zen`) puts the header and paper away and shows a dock that fades with the cursor when idle; Esc returns.
- `assets/js/surf-sound.js` - Optional surf sound from filtered noise (Web Audio), timed to the waves from the clock: `surfOffset(0)` is 0 in the shader, so a bore reaches the shore straight ahead every time clock / 9 s passes a whole number. Keep `PERIOD`, `LENGTH` and `hash` in step with beach.js. A rain layer follows `Beach.rain()`. Off by default; the choice is remembered.
- `assets/img/favicon.svg` is a sun on the horizon; `favicon.png` is the fallback.
- Text colors are fixed to the paper; there is no dark-mode palette.

### Styling
- `assets/css/main.scss` - Main stylesheet, imports partials; colors are CSS custom properties on `:root`
- `_sass/_config.scss` - Variables: fonts, typography scale, spacing, breakpoints
- `_sass/_reset.scss` - CSS reset
- Deliberately plain, raw look on the paper: Inconsolata (monospace) everywhere, default-blue links, underlined post titles, colons in headings
- Only long-form Markdown (posts, project pages) goes inside `.prose`, which uses a system serif stack (Charter first) for reading
- Modular scale typography (1.25 ratio)
- Breakpoints at 600px (mobile) and 900px (tablet)

## Deployment

Automatic via GitHub Pages on push to master branch.
