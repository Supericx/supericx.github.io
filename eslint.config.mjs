import js from '@eslint/js';
import globals from 'globals';

export default [
    { ignores: ['_site/', 'vendor/', 'assets/js/vendor/', '.jekyll-cache/', 'test-results/', 'playwright-report/'] },
    js.configs.recommended,
    {
        rules: {
            'arrow-body-style': 'error',
            'eqeqeq': 'error',
            'no-promise-executor-return': 'error',
            'no-return-assign': 'error',
            'no-shadow': 'error',
            'no-throw-literal': 'error',
            'no-unused-expressions': 'error',
            'no-var': 'error',
            'object-shorthand': 'error',
            'prefer-arrow-callback': 'error',
            'prefer-const': 'error',
            'prefer-object-spread': 'error'
        }
    },
    {
        files: ['assets/js/**/*.js', '_includes/*.js'],
        languageOptions: { globals: globals.browser }
    },
    {
        files: ['*.config.*', '_tools/*.js', '_tests/**/*.js'],
        languageOptions: { globals: globals.node }
    },
    {
        // Functions passed to Playwright's page.evaluate execute in a browser.
        files: ['_tests/browser/*.js', '_tools/render-beach.js'],
        languageOptions: { globals: globals.browser }
    }
];
