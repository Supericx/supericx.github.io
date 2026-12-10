/*
 * The share button on a note's card (_layouts/note.html).
 *
 * On a phone or tablet it opens the system share sheet. On a computer it
 * copies the note's link and says so for a moment. Where the browser can do
 * neither, the button stays hidden.
 */
(function () {
    'use strict';

    var button = document.querySelector('.share-button');
    if (!button) return;

    var url = button.dataset.shareUrl;
    var title = button.dataset.shareTitle;
    var text = button.dataset.shareText;
    var useSheet = !!navigator.share && window.matchMedia('(pointer: coarse)').matches;
    var canCopy = !!(navigator.clipboard && navigator.clipboard.writeText) || !!document.queryCommandSupported;
    if (!useSheet && !canCopy) return;

    var label = useSheet ? 'share' : 'copy link';
    var timer = null;
    button.textContent = label;
    button.hidden = false;

    function say(message) {
        button.textContent = message;
        clearTimeout(timer);
        timer = setTimeout(function () {
            button.textContent = label;
        }, 2000);
    }

    // The older way to copy, for browsers that refuse the clipboard API.
    function copyBySelection() {
        var field = document.createElement('textarea');
        field.value = url;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        var copied = false;
        try {
            copied = document.execCommand('copy');
        } catch (error) { /* not allowed */ }
        field.remove();
        return copied;
    }

    button.addEventListener('click', function () {
        if (useSheet) {
            // Closing the sheet without sharing rejects; that's fine.
            navigator.share({ title: title, text: text, url: url }).catch(function () {});
            return;
        }
        var copying = navigator.clipboard && navigator.clipboard.writeText
            ? navigator.clipboard.writeText(url)
            : Promise.reject();
        copying.then(function () {
            say('link copied');
        }, function () {
            say(copyBySelection() ? 'link copied' : 'couldn\u2019t copy');
        });
    });
})();
