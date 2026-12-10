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
- **Blog posts**: `_posts/YYYY-MM-DD-title.md` (requires `layout: post` and `title` in front matter)
- **Projects page**: `projects.html`, data in `_data/projects.yml`
- **About page**: `me/index.md`
- **Navigation**: `_data/navigation.yml`
- **Homepage "Current Project" links**: `_data/websites.yml`
- **Archived posts**: `_posts/archive/` (excluded from build via `_config.yml`)

### Layouts
- `_layouts/default.html` - Base HTML template; renders the header and `<main>` for every page
- `_layouts/post.html` - Blog post template (extends default)
- `_layouts/about.html` - About page template (extends default)
- `_layouts/project-page.html` - Project subpages such as support and privacy (extends default)
- `_includes/header.html` - Site header with navigation; the site name is the `<h1>` only on the homepage, every other page uses its own title as `<h1>`
- `_includes/back-link.html` - Back link; takes optional `url` and `label` parameters

### Design
Modern meets retro: a live, photoreal beach behind frosted glass and paper.
- `assets/js/beach.js` - The background. One WebGL fragment shader draws sky, sea, surf and sand procedurally (no images or video) onto `<canvas class="scene">`. Lighting follows the visitor's local time; `?scene=dawn|day|golden|dusk|night` forces one. Caps at 30 fps, lowers resolution on slow devices, renders one still frame under `prefers-reduced-motion`. Sets `--paper-light` on `<html>`, the color of the light falling on the paper (warm at golden hour, cool and dim at night). The camera turns slightly with the pointer. Without WebGL the CSS gradient on `<html>` shows instead.
- The header is a frosted-glass bar (`backdrop-filter`); `<main class="paper">` is a sheet of paper: embossed grain (SVG `feConvolveMatrix` with `edgeMode="wrap"`, so the tile repeats without seams), faint mottling, a top-light gradient, the scene's light color multiplied in, and lifted-corner shadows from `::before`/`::after`. Keep `.paper` free of anything that creates a stacking context (filter, transform, opacity, z-index), or those corner shadows paint on top of the paper.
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
