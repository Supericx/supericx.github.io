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

### Styling
- `assets/css/main.scss` - Main stylesheet, imports partials; colors are CSS custom properties on `:root` with a `prefers-color-scheme: dark` override
- `_sass/_config.scss` - Variables: fonts, typography scale, spacing, breakpoints
- `_sass/_reset.scss` - CSS reset
- Deliberately plain, raw look: Inconsolata (monospace) everywhere, default-blue links, underlined post titles, colons in headings
- Only long-form Markdown (posts, project pages) goes inside `.prose`, which uses a system serif stack (Charter first) for reading
- Modular scale typography (1.25 ratio)
- Single breakpoint at 600px for mobile

## Deployment

Automatic via GitHub Pages on push to master branch.
