import { test, expect } from './fixtures.js';

test('Atom entries keep the article URL as their base and the language of each note', async ({ page }) => {
    await page.goto('/notes/');
    const feeds = await page.evaluate(async () => {
        const links = document.querySelectorAll('link[type="application/atom+xml"]');
        return Promise.all(Array.from(links, async link => {
            const response = await fetch(new URL(link.href).pathname);
            const doc = new DOMParser().parseFromString(await response.text(), 'application/xml');
            return {
                namespace: doc.documentElement.namespaceURI,
                self: doc.querySelector('link[rel="self"]')?.getAttribute('href'),
                href: link.href,
                entries: Array.from(doc.querySelectorAll('entry'), entry => ({
                    id: entry.querySelector('id').textContent,
                    base: entry.getAttribute('xml:base'),
                    url: entry.querySelector('link').getAttribute('href'),
                    language: entry.getAttribute('xml:lang') || doc.documentElement.getAttribute('xml:lang')
                }))
            };
        }));
    });
    expect(feeds.length).toBe(2);
    for (const feed of feeds) {
        expect(feed.namespace).toBe('http://www.w3.org/2005/Atom');
        expect(feed.self).toBe(feed.href);
        expect(feed.entries.length).toBeTruthy();
        for (const entry of feed.entries) {
            expect(entry.base).toBe(entry.url);
            expect(entry.id).toBe(entry.url);
            expect(entry.language).toBeTruthy();
        }
    }
    const languages = await page.locator('.journal__entry').evaluateAll(rows => Object.fromEntries(rows.map(row => [
        row.querySelector('.journal__date').pathname,
        row.querySelector('.journal__text').lang || document.documentElement.lang
    ])));
    const notes = feeds.find(feed => feed.href.endsWith('/notes/feed.xml'));
    for (const entry of notes.entries) expect(entry.language).toBe(languages[new URL(entry.url).pathname]);
});

test('the sitemap, page metadata and internal links agree', async ({ page }) => {
    await page.goto('/');
    // Parse the delivered HTML without running scripts on each page. A local
    // preview and its canonical URLs can have different origins.
    const pages = await page.evaluate(async () => {
        const parser = new DOMParser();
        async function read(path, type) {
            const response = await fetch(path, { mode: 'same-origin' });
            if (!response.ok) throw new Error(path + ' returned ' + response.status);
            return parser.parseFromString(await response.text(), type);
        }
        const sitemap = await read('/sitemap.xml', 'application/xml');
        const urls = Array.from(sitemap.querySelectorAll('url > loc'), element => new URL(element.textContent));
        return Promise.all(urls.map(async url => {
            const doc = await read(url.pathname, 'text/html');
            const links = Array.from(doc.querySelectorAll('a[href]'), link => new URL(link.getAttribute('href'), url));
            return {
                url: url.href,
                path: url.pathname,
                title: doc.title,
                headings: doc.querySelectorAll('h1').length,
                canonical: Array.from(doc.querySelectorAll('link[rel=canonical]'), link => link.href),
                preview: doc.querySelector('meta[property="og:url"]')?.content,
                ids: Array.from(doc.querySelectorAll('[id]'), element => element.id),
                links: links.filter(link => link.origin === url.origin && link.pathname.endsWith('/'))
                    .map(link => ({ path: link.pathname, hash: decodeURIComponent(link.hash.slice(1)) }))
            };
        }));
    });

    const byPath = new Map(pages.map(item => [item.path, item]));
    expect(byPath.has('/')).toBe(true);
    expect(byPath.size).toBe(pages.length);
    for (const item of pages) {
        expect(item.title, item.path).toBeTruthy();
        expect(item.headings, item.path).toBe(1);
        expect(item.canonical, item.path).toEqual([item.url]);
        expect(item.preview, item.path).toBe(item.url);
        expect(new Set(item.ids).size, 'duplicate ID on ' + item.path).toBe(item.ids.length);
        for (const { path, hash } of item.links) {
            const target = byPath.get(path);
            const label = item.path + ' links to ' + path;
            expect(target, label).toBeDefined();
            if (hash) expect(target.ids, label + '#' + hash).toContain(hash);
        }
    }
});

test('preloads and imports use one version of every requested module', async ({ page }) => {
    const requests = [];
    page.on('request', request => {
        const url = new URL(request.url());
        if (url.pathname.startsWith('/assets/js/')) requests.push(url);
    });
    await page.goto('/');
    await page.waitForSelector('html.has-beach, html.static-beach', { timeout: 15000 });
    const css = await page.locator('link[rel=stylesheet]').getAttribute('href');
    const version = new URL(css, page.url()).searchParams.get('v');
    expect(version).toMatch(/^\d+$/);
    expect(requests.map(url => url.pathname)).toContain('/assets/js/reading.js');
    for (const url of requests) expect(url.searchParams.get('v'), url.pathname).toBe(version);
    expect(new Set(requests.map(url => url.pathname)).size).toBe(requests.length);
});
