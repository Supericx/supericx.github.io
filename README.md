# leizhang.ai

Source for [Lei Zhang’s blog and projects](https://www.leizhang.ai). Jekyll builds a complete HTML document for every page. In browsers with JavaScript, the site can turn the page while keeping the beach, sound and reading history alive.

The beach uses WebGL on supported hardware. With data saving enabled or hardware rendering unavailable, the page loads one matching WebP. Try [golden hour](https://www.leizhang.ai/?scene=golden&weather=clear) or [rain at night](https://www.leizhang.ai/?scene=night&weather=rain).

## Preview the site

Use Ruby 3.3 and Bundler to match CI. Ruby 4 also works through the smaller dependency set in [Gemfile](Gemfile). Jekyll serves the checked-in browser modules and images directly, so editing text or styles only requires Ruby.

```sh
bundle install
bundle exec jekyll serve --livereload
```

Open [localhost on port 4000](http://127.0.0.1:4000/). Add `--drafts` to read drafts or `--future` to preview scheduled posts and notes. Restart the preview after changing `_config.yml`.

## Check a change

Install Node 22.18 or later in the 22.x series, or Node 24 or newer, and Google Chrome. After `bundle install`, run these commands from the repository root.

```sh
npm ci
npm test
```

This runs ESLint, unit tests, production and sample-content builds, and the Chrome suite with accessibility checks. Playwright starts its own Jekyll server on port 4173 and stops it at the end. A preview on port 4000 can stay open. CI also checks the Ruby 4 build and runs the browser suite in WebKit.

See [Contributing](CONTRIBUTING.md) for the source layout, focused tests, WebKit, production builds and how to regenerate the graphics.

## Credits

- The original theme is based on [Micah Cowell’s site](https://github.com/getmicah/getmicah.github.io). See the [MIT notice](LICENSE).
- The renderer uses a [custom build](./_tools/three-entry.js) of [three.js](https://threejs.org/). Its [MIT notice](assets/js/vendor/three.LICENSE.txt) ships alongside the bundle.
- Inconsolata is distributed under the [SIL Open Font License](assets/fonts/OFL.txt).
