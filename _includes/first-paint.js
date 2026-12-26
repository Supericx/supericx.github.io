// Inline before paint. The cached frame is a hint until the scene starts.
(() => {
    const root = document.documentElement;
    const params = new URLSearchParams(location.search);
    let scene = params.get('scene');
    let still;
    try {
        scene = scene || localStorage.getItem('beach-scene');
        if (!params.has('scene') && !params.has('weather')) still = JSON.parse(localStorage.getItem('beach-still'));
    } catch { /* Storage may be unavailable. */ }

    const age = Number.isFinite(still?.at) ? Date.now() - still.at : -1;
    if (age >= 0 && age < 3600000 && typeof still.image === 'string'
        && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(still.image)) {
        root.style.setProperty('--still', 'url(' + still.image + ')');
        if (typeof still.bands === 'string' && /^linear-gradient\([\d\s.,%rgb()]+\)$/.test(still.bands)) {
            root.style.setProperty('--still-bands', still.bands);
        }
        for (const name of ['--paper-light', '--color-muted', '--paper-shadow-x', '--sun-x']) {
            const value = still.light?.[name];
            if (typeof value === 'string' && /^(?:rgb\(\d+ \d+ \d+\)|-?[\d.]+(?:px)?)$/.test(value)) {
                root.style.setProperty(name, value);
            }
        }
    } else if (scene && scene !== 'auto') {
        root.dataset.scene = scene;
    } else {
        const hour = new Date().getHours();
        if (hour < 6 || hour >= 20) root.dataset.scene = 'night';
    }
})();
