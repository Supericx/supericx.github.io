import { defineConfig } from 'playwright/test';

// Keep the test build separate from a contributor's live preview in _site.
// TEST_SITE can point at an already running build, including a preview in CI.
const preview = process.env.TEST_SITE;
const port = 4173;
const baseURL = preview || 'http://127.0.0.1:' + port + '/';

export default defineConfig({
    testDir: './_tests/browser',
    forbidOnly: Boolean(process.env.CI),
    workers: 2,
    projects: [
        { name: 'chrome', use: { browserName: 'chromium', channel: 'chrome' } },
        { name: 'webkit', use: { browserName: 'webkit' } }
    ],
    use: {
        baseURL,
        viewport: { width: 1200, height: 760 },
        trace: 'retain-on-failure'
    },
    webServer: preview ? undefined : {
        env: { JEKYLL_ENV: 'production' },
        command: 'bundle exec jekyll serve --no-watch --strict_front_matter --host 127.0.0.1' +
            ' --port ' + port + ' --destination .jekyll-cache/test-site',
        url: baseURL
    }
});
