// One dialog serves every share button. A delegated click handler keeps the
// buttons working after pages.js swaps in a new sheet.
const dialog = document.querySelector('.share-dialog');
const url = dialog.querySelector('input');
const title = dialog.querySelector('#share-title');
const status = dialog.querySelector('[role="status"]');
const native = dialog.querySelector('[data-native]');
const copy = dialog.querySelector('[data-copy]');

let item;

// A fragment jump can leave the original button connected, and a slow
// history request can leave it clickable until the new page arrives.
function dismiss() {
    item = null;
    if (dialog.open) dialog.close();
}
addEventListener('popstate', dismiss, { capture: true });
document.addEventListener('paper:change', dismiss);

async function systemShare(button) {
    // A native sheet can finish after Back, or after a different article
    // has been shared. Don't reopen or close a newer dialog.
    const data = item;
    try {
        await navigator.share(data);
        if (item === data && dialog.open) dialog.close();
    } catch (error) {
        if (error.name === 'AbortError' || item !== data || !button.isConnected) return;
        native.hidden = true;
        if (button !== native) dialog.showModal();
        else if (dialog.open) {
            copy.focus();
            status.textContent = 'Sharing unavailable. Copy the link or send an email.';
        }
    }
}

document.addEventListener('click', event => {
    const button = event.target.closest('[data-share-url]');
    if (!button) return;
    const { shareTitle, shareText, shareUrl } = button.dataset;
    item = { title: shareTitle, text: shareText, url: shareUrl };
    url.value = item.url;
    title.textContent = item.title;
    status.textContent = '';
    dialog.querySelector('[data-email]').href = button.parentElement.querySelector('.share-fallback').href;
    native.hidden = !navigator.share || navigator.canShare?.(item) === false;
    if (!native.hidden && matchMedia('(pointer: coarse)').matches) systemShare(button);
    else dialog.showModal();
});

native.addEventListener('click', () => systemShare(native));
url.addEventListener('focus', () => url.select());
url.addEventListener('click', () => url.select());
dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
});
copy.addEventListener('click', async () => {
    const data = item;
    try {
        await navigator.clipboard.writeText(data.url);
        if (item === data && dialog.open) status.textContent = 'Link copied';
    } catch {
        if (item !== data || !dialog.open) return;
        url.focus();
        url.select();
        status.textContent = 'Link selected. Use your device’s Copy command.';
    }
});

// Until the browser can open a modal, leave the email link in place.
if (dialog.showModal) {
    dialog.hidden = false;
    document.documentElement.classList.add('can-share');
}
