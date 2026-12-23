// Catches mistakes and keeps one way of writing things; npm test runs it,
// and npx eslint --fix . corrects most of the style.
import js from '@eslint/js';
import globals from 'globals';

// Jekyll's front matter isn't JavaScript: blank it, keeping every position.
const jekyll = {
    processors: {
        'front-matter': {
            preprocess: text => [text.replace(/^---\n[\s\S]*?\n?---\n/, front => front.replace(/[^\n]/g, ' '))],
            postprocess: messages => messages.flat(),
            supportsAutofix: true
        }
    }
};

export default [
    { ignores: ['_site/', 'vendor/', 'assets/js/vendor/'] },
    js.configs.recommended,
    {
        rules: {
            'arrow-body-style': 'error',
            'no-var': 'error',
            'object-shorthand': 'error',
            'prefer-arrow-callback': 'error',
            'prefer-const': 'error',
            'prefer-object-spread': 'error'
        }
    },
    {
        files: ['assets/js/**/*.js'],
        plugins: { jekyll },
        processor: 'jekyll/front-matter',
        languageOptions: { globals: globals.browser }
    },
    {
        files: ['_tests/*.cjs'],
        languageOptions: { globals: { ...globals.node, ...globals.browser } }
    }
];
