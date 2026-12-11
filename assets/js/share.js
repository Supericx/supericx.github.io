// A single menu handles both full pages and compact buttons in the indexes.
// Delegation keeps the buttons working when the reader turns a page.
(function () {
    'use strict';
    const dialog = document.querySelector('.share-dialog');
    const url = dialog.querySelector('input');
    const title = dialog.querySelector('#share-title');
    const status = dialog.querySelector('[role="status"]');
    const native = dialog.querySelector('[data-native]');

    let excerpt;

    function showMenu() {
        if (!dialog.open) dialog.showModal();
    }

    async function systemShare() {
        try {
            await navigator.share({title: title.textContent, text: excerpt, url: url.value});
            dialog.close();
        } catch (error) {
            // Dismissing the native sheet is intentional. Other errors still
            // leave the reader with a usable link.
            if (error.name !== 'AbortError') showMenu();
        }
    }

    document.addEventListener('click', function (event) {
        const button = event.target.closest('[data-share-url]');
        if (!button) return;
        url.value = button.dataset.shareUrl;
        title.textContent = button.dataset.shareTitle;
        excerpt = button.dataset.shareText;
        status.textContent = '';
        dialog.querySelector('[data-email]').href = 'mailto:?subject=' +
            encodeURIComponent(title.textContent) + '&body=' + encodeURIComponent(url.value);
        native.hidden = !navigator.share;
        if (navigator.share && matchMedia('(pointer: coarse)').matches) systemShare();
        else showMenu();
    });

    native.addEventListener('click', systemShare);
    url.addEventListener('click', () => url.select());
    dialog.addEventListener('click', function (event) {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
    dialog.querySelector('[data-copy]').addEventListener('click', async function () {
        try {
            await navigator.clipboard.writeText(url.value);
            status.textContent = 'Link copied';
        } catch (error) {
            url.focus();
            url.select();
            status.textContent = 'Select Copy to copy the highlighted link.';
        }
    });
    document.documentElement.classList.add('can-share');
})();
