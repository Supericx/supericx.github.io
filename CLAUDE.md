# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Personal blog and portfolio site built with Jekyll, hosted on GitHub Pages.

## Development

Use [README.md](README.md) for setup and [CONTRIBUTING.md](CONTRIBUTING.md) for the source map, build steps and test commands.

- Preview drafts with `bundle exec jekyll serve --livereload --drafts`.
- After `bundle install` and `npm ci`, run `npm test`. This checks lint, `_tests/unit/`, the publishing fixtures in `_tests/build/` and Chrome via Playwright on port 4173. Run `npm run test:webkit` for the same browser specs in WebKit.
- Use `npm run render:beach -- --check` with a preview on port 4000 and hardware WebGL in Chrome to compare the saved images. Omit `-- --check` to regenerate them. Set `TEST_SITE` to use another preview.

## Site Architecture

### Content
- **Blog posts**: `_posts/YYYY-MM-DD-title.md` (requires `layout: post` and `title` in front matter; an optional `description` is shown under the title on `/posts/`). `/posts/` (`posts.html`) lists them all by year; lists of posts use `_includes/post-list.html`.
- The home page (`index.html`) shows the first featured project from `_data/projects.yml`, the latest three posts and the latest three notes.
- Notes live in `_notes/YYYY-MM-DD-slug.md`. The collection sets `layout: note`, so use an empty front matter block. `_includes/published-notes.html` filters notes by the build date for the home page, journal, feed and sitemap. Use `--future` to preview scheduled writing.
- The journal (`_includes/notes-list.html`) links each date to its note. Long notes and Markdown with local IDs or relative links get a short preview. `_includes/note-summary.html` supplies titles, including a fallback for image-only notes. `_includes/lang.html` marks predominantly Chinese writing with `lang="zh-Hans"`.
- A note page resembles a 5:3 index card, with blue rules at the text line height and a red line under the date. Each note and post ends in a share link (`_includes/share.html`). `assets/js/share.js` enhances the email link with copying and native sharing when supported.
- **Sharing**: every page's link preview uses `page.image` if set, else `assets/img/share.jpg` (1200×630: the golden-hour beach with an index card; rendered in headless Chrome from the earlier single-shader beach). Atom feeds, written by hand: `feed.xml` (posts) and `notes/feed.xml` (notes, titled by their first words), linked in the head and from `/notes/`.
- **Projects page**: `projects.html`, data in `_data/projects.yml`. An optional `sketch` gives the project a decorative illustration, also shown on the homepage for the current project.
- **About page**: `me/index.md`
- **Navigation**: `_data/navigation.yml` (posts, notes, projects, about, contact). The site name in the header links home. An item's `section` marks it current on every page with that layout, including project support and privacy pages.
- **Renamed posts**: keep the old address working with `redirect_from:` in the front matter (jekyll-redirect-from)
- **Drafts**: `_drafts/` (shown only with `--drafts`)
- **Archived posts**: `_posts/archive/` (excluded from build via `_config.yml`)

### Layouts
- `_layouts/default.html` - Base HTML template; renders the header and `<main>` for every page
- `_layouts/post.html` - Blog post template (extends default)
- `_layouts/about.html` - About page template (extends default)
- `_layouts/project-page.html` - Project subpages such as support and privacy (extends default)
- `_includes/header.html` uses an `<h1>` for the site name on the home page. Below 600px, `_includes/menu.js` enables a native popover from the same links used on desktop. Without scripts or popover support the links stay inline.
- `_includes/back-link.html` - Back link; takes optional `url` and `label` parameters. Only pages below a section use one (a post, a note, a project page); top-level pages are in the header.

### Design
Modern meets retro: a live, photoreal beach behind frosted glass and paper.
- `assets/js/beach/` - The beach background uses ES modules loaded from `default.html`. An import map points `three` at the vendored build.
  - `start.js` exports the `beach` controller, sets up preferences and applies light to the paper. The renderer loads after a hardware check in a visible tab. A manual pause persists across reloads. Overriding reduced motion lasts for the current document.
  - `render/main.js` schedules frames and handles context recovery. `render/pipeline.js` coordinates the drawing passes, `render/camera.js` manages the camera and `render/quality.js` controls frame pacing and quality levels. A paused scene draws once on changes. Background tabs stop drawing and suspend audio.
  - `setting.js` tracks preferences and URL previews independently. Reconcile the scene and weather on `popstate` and `paper:change`. A manual choice removes the corresponding query parameter and emits `paper:replace` to keep `pages.js` in sync. `light.js` supplies the automatic choices and their light.
  - `waves.js` supplies wave timing and size for the picture and the sound.
  - `render/scene.js` owns the foam grid, lighting, sea, gulls and particles. The sea writes depth for the gulls, spray and separate rain layer. The shader sources live in `render/glsl/`. Start at `glsl/scene.js` for the shoreline, `glsl/foam.js` for the simulation and `glsl/surf.js` for wave motion.
  - `render/post.js` handles temporal anti-aliasing, rain, depth of field, bloom and grading.
  - `render/screen.js` provides the paper mask, full-screen passes and HDR targets. `render/still.js` saves the last picture for reloads. Shared numerical helpers in `math.js` also work without three.js.
- Rules for the beach that the code alone doesn't tell you:
  - Coordinates: the shaders use beach coordinates (metres, z out to sea); the three.js scene has the sea along -z (`toScene` converts).
  - Everything follows the wall clock and keeps no state (apart from the foam grid and the anti-aliasing), so the sea carries on between pages and a still can be drawn at any moment.
  - Quality levels adjust uniforms, target sizes and draw ranges without recompiling shaders.
  - `createScreenMask` skips drawing behind opaque paper. Check it when changing anything that covers or uncovers the beach. The canvas is resized only just before a frame is drawn, since resizing blanks it.
  - When data saving is enabled, without usable WebGL or after context loss, `_sass/_scene.scss` selects one of the 20 stills in `assets/img/beach/` by time and weather. These are rendered from the shaders. Scene controls and sound still work. Tests can check `html.has-beach` or `html.static-beach` to tell which path is active.
  - three.js includes colour-space helpers for `ShaderMaterial`. The foam grid uses `RawShaderMaterial` for two outputs and declares its own shader inputs.
  - Realism, learned the hard way: spray stays low and is gone in about a second, or it reads as steam; thick whitewater collapses within a few seconds and thin lace lingers longer; crests arrive unevenly, never as one straight line; most of the view is wet sand, so that matters most.
- `assets/js/vendor/three.min.js` is generated. Add any required exports in `_tools/three-entry.js` and run `npm run build:three`. Keep the license generated beside it.
- `start.js` updates the lighting variables on `<html>` including `--color-muted` (grey ink darkened as the paper's light dims, to keep 4.5:1 contrast), `--paper-light` (the color of the light on the paper: warm at golden hour, cool and dim at night), `--paper-shadow-x` (the paper's shadow falls away from the sun or moon) and `--sun-x` (-1 to 1, which side the sun or moon is on).
- `_sass/_navigation.scss` - The header, its phone menu, the scene panel and the zen dock share one surface, `.glass`: smoked frosted glass (`backdrop-filter` blurs and dims the scene; don't boost saturation, it turns plastic) with a 1px rim brightest on the `--sun-x` side, text in Inconsolata in the paper's colour. Menus that open over the paper are opaque to keep text underneath from showing through. The current page is underlined, like a link. Solid surfaces under reduced transparency, more contrast or forced colours.
- `<div class="sheet">` wraps `<main class="paper">`. The paper has embossed grain (SVG `feConvolveMatrix` with `edgeMode="wrap"`, so the tile repeats without seams), faint mottling, a top-light gradient, the scene's light color multiplied in, and warm ink. On wider screens the paper has letter proportions (`aspect-ratio: 8.5 / 11`, growing with content) and about one-inch margins, and the paper stays square. `.sheet` is its own stacking context; its `::before` is a second sheet peeking out underneath, turned 0.15° about its top edge (keep it tiny: long posts are thousands of pixels tall, so the angle grows into a visible offset at the bottom).
- Long-form prose is set like a printed page: consecutive paragraphs are indented with no blank line between them, with hyphenation and `text-wrap: pretty`. The homepage lists are laid out like a table of contents (title, dotted leader, date).
- `assets/js/pages.js` loads internal blog links into the existing wrapper, updates the header and metadata, and restores scroll positions for browser history. The canvas, scene controls and audio stay live. Ordinary links work without JavaScript and when a page comes from a different build. Use a shared module or delegated events for new behaviors inside the sheet, since scripts in fetched HTML do not execute.
- The sheet is replaced immediately when the next page loads. `assets/js/reading.js` tracks progress on the current article and restores the reading position and keyboard focus.
- `assets/js/controls.js` and `_includes/scene-controls.html` - The sun button in the header opens a glass panel (Popover API) to pick the scene and weather, pause or play live waves, turn on sound and enter zen mode. Zen mode (`html.zen`) puts the header and paper away and shows a dock that fades with the cursor when idle; Esc returns.
- `controls.js` loads `beach/start.js` and `surf-sound.js` independently. Keep the audio opt-in. `createSurfSound` accepts a rain-level function and a callback that updates the panel and dock together. Both sound and graphics use `beach/waves.js`.
- `assets/img/favicon.svg` is a sun on the horizon; `favicon.png` is the fallback.
- Text colors are fixed to the paper; there is no dark-mode palette.

### Styling
- `assets/css/main.scss` - Main stylesheet, imports partials. Colours are custom properties on `:root`; those used at several strengths are kept as channels (`--ink: 43 38 33`) and written `tint(ink, 0.22)` (a Sass function in `_config.scss`, since GitHub Pages' old Sass can't read `rgb(var(--ink) / 0.22)` or other modern colour syntax). Don't write literal colours outside `:root` except inside a self-contained illustration (the bookmark, the sky swatches), and then as local custom properties.
- `_sass/_config.scss` - Variables: fonts, typography scale, spacing, breakpoints
- `_sass/_reset.scss` - CSS reset
- `_sass/_print.scss` - Print styling shows the article even in zen mode and removes the background, controls and navigation.
- Deliberately plain, raw look on the paper: Inconsolata (monospace) for everything, including the header and the lists, default-blue links, lowercase link text ("all posts →", "share"). One exception: reading text (a post's title and body in `.prose`, a note's card, the about page) uses a system serif stack (Charter first).
- Modular scale typography (1.25 ratio)
- Breakpoints: 400px (narrowest phones), 600px (mobile) and 900px (tablet), only through the `below()` and `above()` mixins in `_config.scss`

### Scripts

- Keep browser code in plain ES modules. The two classic scripts run inline as the document is parsed. `_includes/first-paint.js` sets the initial sky and `_includes/menu.js` enables the phone menu immediately after the header.
- `_includes/modules.html` builds the versioned import map from static files under `assets/js/`. Use relative imports and leave Jekyll front matter out of the JavaScript. Only the renderer imports `three`.
- Put GPU-only modules under `assets/js/beach/render/`. Their preloads live in the inert `beach-modules` template until `start.js` confirms the browser can use them.

## Deployment

Automatic via GitHub Pages on push to master branch.
