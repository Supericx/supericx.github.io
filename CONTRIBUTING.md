# Working on leizhang.ai

Start with the [preview and test setup](README.md). The site publishes static files at the root of a domain. A Jekyll build is sufficient to ship it. Node is used for development and regenerating assets.

## Where to make a change

| Change | Start here |
| --- | --- |
| Post | Add `_posts/YYYY-MM-DD-title.md` with `layout: post` and a `title`. The optional `description` appears in the archive. Use `redirect_from` to keep an old URL working. |
| Short note | Add `_notes/YYYY-MM-DD-slug.md` with an empty front matter block. The date comes from the filename. The first words supply the title. |
| Home page or archives | [index.html](index.html), [posts.html](posts.html) and [notes.html](notes.html) share the lists in [_includes](_includes). |
| Project | Edit [_data/projects.yml](_data/projects.yml). The first featured project also appears on the home page. Support and privacy pages live under [projects](projects). |
| Header or contact address | [_data/navigation.yml](_data/navigation.yml) defines the order and current section. The contact link uses `email` in [_config.yml](_config.yml). |
| Appearance | [assets/css/main.scss](assets/css/main.scss) sets the cascade order. The [_sass](_sass) partials cover typography, paper, the beach, navigation, individual page types and print. |
| Sharing or feeds | [_includes/metadata.html](_includes/metadata.html), [_includes/share.html](_includes/share.html), [feed.xml](feed.xml) and [notes/feed.xml](notes/feed.xml). |

Dates use the Asia/Shanghai time zone. Future writing appears on the first build after its date. Changing the date alone does not trigger a build. Use `--future` for a local preview. The home page, journal, Atom feed and [sitemap](sitemap.xml) get their notes from [published-notes.html](_includes/published-notes.html).

Drafts in `_drafts/` and archived posts in `_posts/archive/` are excluded from the normal build. Anyone with repository access can still read tracked files and their history.

## How a page loads

1. [_layouts/default.html](_layouts/default.html) emits the header, paper and controls. Two inline scripts set the [initial sky](_includes/first-paint.js) and enable the [phone menu](_includes/menu.js) while modules download. With scripts disabled, readers still have ordinary links, all the text and an email link for sharing.
2. [_includes/modules.html](_includes/modules.html) creates an import map from the JavaScript files under `assets/js/`. The stylesheet and the entire module graph use the same build timestamp. Keep imports relative and use `three` for the vendored library. Plain ES modules also let the unit tests import the production calculations directly.
3. [controls.js](assets/js/controls.js) starts the beach and sound independently. Each module reveals its controls when ready. [pages.js](assets/js/pages.js) and [share.js](assets/js/share.js) can run even if neither feature loads.
4. [pages.js](assets/js/pages.js) intercepts eligible internal links. A matching build replaces only the sheet and updates the header and metadata. A failed request or a different stylesheet version falls back to browser navigation. [reading.js](assets/js/reading.js) restores scroll and focus and tracks the bookmark.

A link inside the sheet may be replaced on any page change. Use delegated events for new interactions there, as [share.js](assets/js/share.js) does. Keep the header, audio and canvas outside the sheet.

## How the beach works

[start.js](assets/js/beach/start.js) exports the `beach` controller. A preview such as `?scene=night&weather=rain` overrides saved preferences only for that URL. Choosing a preset saves it and removes the corresponding parameter. Back and Forward restore previews. Automatic light follows local time and automatic weather is stable for a local calendar day. [waves.js](assets/js/beach/waves.js) drives both the surf and the sound.

The renderer loads only in a visible tab with a suitable WebGL 2 context and data saving off. Keep GPU-only code in [beach/render](assets/js/beach/render) so the static path can skip its downloads.

### Follow a frame

[main.js](assets/js/beach/render/main.js) owns the animation loop, pause and context recovery. [quality.js](assets/js/beach/render/quality.js) targets 30 fps and lowers the resolution, simulation grid and particle counts under sustained load. All quality levels run the same shader programs.

1. [pipeline.js](assets/js/beach/render/pipeline.js) resizes just before drawing, updates the [camera](assets/js/beach/render/camera.js) and chooses how much of the beach to draw. [screen.js](assets/js/beach/render/screen.js) masks the opaque part of the paper. Check the edges during scrolling and Zen transitions when changing the layout.
2. [scene.js](assets/js/beach/render/scene.js) advances the [foam grid](assets/js/beach/render/glsl/foam.js). One draw produces two textures. The first holds foam, height, water depth and moisture. The second holds displacement, return speed and churn. The next frame reads those textures while writing a separate pair.
3. [glsl/scene.js](assets/js/beach/render/glsl/scene.js) assembles the sky, surf, [water](assets/js/beach/render/glsl/water.js) and [sand](assets/js/beach/render/glsl/sand.js) into one shader. It writes linear light and depth so waves can hide gulls and spray. Rain uses that depth with a separate colour target.
4. [post.js](assets/js/beach/render/post.js) blends the current image with the previous frame before adding rain, so streaks stay sharp. It applies focus, bloom and colour grading. Paused draws skip the camera jitter and history blend.

[Renderer tests](_tests/unit/renderer.test.js) exercise these passes with real three.js objects and a recording renderer. Run them without WebGL using `npm run test:unit`.

### Check or regenerate assets

Run a preview on port 4000 with hardware WebGL available in Chrome. The [image generator](_tools/render-beach.js) freezes the clock and random seed for every time and weather combination.

- Use `npm run render:beach -- --check` to compare with the [saved images](assets/img/beach) without writing anything. Compare on the same GPU and Chrome version because rendering and WebP encoding can vary.
- After an intentional visual change, run `npm run render:beach` and inspect the new images. When adding a preset, keep [light.js](assets/js/beach/light.js), [the buttons](_includes/scene-controls.html) and [the static background rules](_sass/_scene.scss) in sync.

To use another three.js export, add it to [_tools/three-entry.js](_tools/three-entry.js) and run `npm run build:three`. This rebuilds the vendored module and copies its upstream license. The unit suite checks both files against the locked dependencies.

## Verify a change

| Command | What it covers |
| --- | --- |
| `npm run lint` | Site modules, inline scripts, tooling and tests |
| `npm run test:unit` | Light, contrast, wave timing, render passes, quality limits and the three.js build |
| `npm run test:build` | Checks the production domain, redirects and exclusions, then builds sample Markdown with and without `--future` |
| `npm run test:browser -- navigation.spec.js` | Just the history and navigation scenarios in Chrome |
| `npm test` | Lint, unit and publishing tests, and all Chrome scenarios |
| `npm run test:webkit` | The same browser scenarios in Playwright’s WebKit engine. Install it once with `npx playwright install webkit`. |
| `JEKYLL_ENV=production bundle exec jekyll build --strict_front_matter` | Production output in `_site/` |

The browser suite builds into `.jekyll-cache/test-site/`. To use a running preview instead, set `TEST_SITE`, for example `TEST_SITE=http://127.0.0.1:4000/ npm run test:browser`. The image generator accepts the same override. Failed browser tests leave traces in `test-results/`.

For UI changes, also try a narrow window, keyboard navigation, large text and reduced motion. The axe checks cover common accessibility mistakes. They cannot judge how a passage sounds with a screen reader or whether the page is comfortable to read.

## Running a fork

Check [CNAME](CNAME), the site URL and contact address, the project data and the published writing before deploying your own copy. Links assume a domain root. The browser tests use real posts, notes and project pages as fixtures, so update the corresponding scenarios when removing those pages.
