import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '../..');

function temporaryDirectory(t) {
    const directory = mkdtempSync(join(tmpdir(), 'jekyll-test-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    return directory;
}

function build(source, destination, ...args) {
    execFileSync('bundle', ['exec', 'jekyll', 'build', '--strict_front_matter', '--destination', destination, ...args], {
        cwd: source,
        env: { ...process.env, BUNDLE_GEMFILE: join(root, 'Gemfile'), JEKYLL_ENV: 'production' }
    });
    const files = readdirSync(destination, { recursive: true });
    assert.deepEqual(files.filter(file => file.endsWith('.md')), [], 'raw Markdown in public output');
    return files;
}

test('production uses the public domain, preserves old links and excludes development files', t => {
    const output = temporaryDirectory(t);
    const files = build(root, output);
    const read = file => readFileSync(join(output, file), 'utf8');
    const origin = 'https://' + read('CNAME').trim();
    assert.ok(read('index.html').includes('rel="canonical" href="' + origin + '/"'));
    assert.ok(read('robots.txt').includes('Sitemap: ' + origin + '/sitemap.xml'));
    for (const feed of ['feed.xml', 'notes/feed.xml']) {
        assert.ok(read(feed).includes('href="' + origin + '/' + feed + '" rel="self"'), feed);
    }
    const redirects = JSON.parse(read('redirects.json'));
    const previous = '/The-AI-Readiness-Illusion/';
    const target = redirects[previous];
    assert.equal(target, origin + '/The-Foundation-Problem/');
    assert.ok(read(previous + 'index.html').includes('url=' + target));
    assert.ok(read('sitemap.xml').includes('<loc>' + target + '</loc>'));

    for (const name of ['Gemfile', 'Gemfile.lock', 'LICENSE', 'node_modules', 'vendor', 'package.json',
        'package-lock.json', 'playwright.config.js', 'test-results', '_tests', '_tools']) {
        assert.ok(!files.includes(name), name + ' was published');
    }
    assert.ok(!files.some(file => file.endsWith('.scss')), 'Sass sources were published');
});

test('every note has a date, slug and front matter that Jekyll can recognize', () => {
    const notes = join(root, '_notes');
    for (const name of readdirSync(notes)) {
        if (name.startsWith('.')) continue;
        assert.match(name, /^\d{4}-\d{2}-\d{2}-.+\.md$/u, name);
        const text = readFileSync(join(notes, name), 'utf8');
        assert.match(text, /^---[ \t]*\r?\n(?:[\s\S]*?\n)?---[ \t]*(?:\r?\n|$)/u, name + ' needs front matter');
    }
});

test('Jekyll publishes Markdown and scheduled notes consistently across pages and feeds', t => {
    // Keep the fixture independent of real writing and any running preview.
    const source = temporaryDirectory(t);
    // Jekyll loads the Pages plugin group only when it sees a local Gemfile.
    for (const file of ['Gemfile', '_config.yml', '_includes', '_layouts', '_data', 'index.html',
        'notes.html', 'notes/feed.xml', 'feed.xml', 'sitemap.xml']) {
        cpSync(join(root, file), join(source, file), { recursive: true });
    }
    for (const dir of ['_posts', '_notes']) mkdirSync(join(source, dir));
    const note = (name, body) => writeFileSync(join(source, '_notes', name + '.md'), '---\n---\n' + body);
    const post = (name, title) => writeFileSync(join(source, '_posts', name + '.md'),
        '---\nlayout: post\ntitle: "' + title + '"\n---\nR&D');
    note('1999-12-29-relative', '[Details](./details/)');
    note('1999-12-30-figure', '![Photo](/photo.jpg)\n\nAn *illustrated* note.');
    note('1999-12-31-long', '字'.repeat(200));
    note('2000-01-01-links', '[Link](/projects/) and **bold**');
    note('2000-01-02-image', '![Photo](/photo.jpg)');
    note('2000-01-03-one', '## Update\n\nFirst.[^1]\n\n[^1]: Source');
    note('2000-01-04-two', '## Update\n\nSecond.[^1]\n\n[^1]: Source');
    note('2099-01-01-future', 'scheduled text');
    // A missing delimiter or a byte order mark makes Jekyll treat Markdown
    // as a static download, bypassing the date check for documents.
    writeFileSync(join(source, '_notes/2099-01-02-raw.md'), 'missing front matter');
    writeFileSync(join(source, '_notes/2099-01-03-bom.md'), '\uFEFF---\n---\nmalformed front matter');
    writeFileSync(join(source, '_notes/1999-12-28-hidden.md'), '---\npublished: false\n---\nprivate note');
    post('2000-01-01-older', 'Older');
    post('2000-01-02-newer', 'A <tag> & B');

    const output = join(source, '_site');
    const read = file => readFileSync(join(output, file), 'utf8');
    const latest = 'notes/2000-01-04-two/index.html';
    const scheduled = join(output, 'notes/2099-01-01-future/index.html');
    const surfaces = ['index.html', 'notes/index.html', 'notes/feed.xml', 'sitemap.xml', latest];
    const files = build(source, output);
    assert.ok(!files.some(file => file.includes('1999-12-28-hidden')));
    assert.equal(existsSync(scheduled), false);
    for (const file of surfaces) {
        assert.doesNotMatch(read(file), /2099-01-01-future|scheduled text|1999-12-28-hidden|private note/, file);
    }

    for (const file of ['index.html', 'notes/index.html']) {
        assert.ok(!/id="update"|id="fn:1"/.test(read(file)), file + ' embeds note IDs');
        assert.ok(read(file).includes('class="journal__more" href="/notes/2000-01-04-two/"'));
    }
    assert.ok(read(latest).includes('id="update"'));
    const journal = read('notes/index.html');
    assert.ok(journal.includes('<a href="/projects/">Link</a> and <strong>bold</strong>'));
    assert.ok(!journal.includes('href="./details/"'));
    assert.ok(read('notes/1999-12-29-relative/index.html').includes('href="./details/"'));
    assert.ok(journal.includes('字'.repeat(179) + '…'));
    assert.ok(read('notes/1999-12-30-figure/index.html').includes('<title>An illustrated note.'));
    const image = read('notes/2000-01-02-image/index.html');
    const fallback = 'Note from January 2, 2000';
    assert.ok(image.includes('<title>' + fallback));
    assert.ok(image.includes('name="description" content="' + fallback + '"'));
    assert.ok(image.includes('data-share-text="' + fallback + '"'));
    assert.ok(read('notes/feed.xml').includes(fallback));
    assert.ok(read('older/index.html').includes('A &lt;tag&gt; &amp; B'));
    // The XML parser decodes once and the Atom reader then decodes the HTML.
    assert.ok(/<summary type="html">.*R&amp;amp;D/.test(read('feed.xml')));

    build(source, output, '--future');
    assert.ok(existsSync(scheduled));
    for (const file of surfaces) assert.ok(read(file).includes('2099-01-01-future'), file);
});
