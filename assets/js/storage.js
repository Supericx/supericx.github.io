// Storage is a cache. A blocked getter, full quota or malformed entry must
// never prevent navigation or changing a setting in the current document.
function openStorage(name) {
    function get(key) {
        try {
            return window[name].getItem(key);
        } catch {
            return null;
        }
    }

    function getJSON(key) {
        const value = get(key);
        if (value === null) return null;
        try {
            return JSON.parse(value);
        } catch {
            return null;
        }
    }

    // Use null to clear a key. Only the frame cache needs to know whether
    // a write succeeded, so it can stop capturing frames when storage is full.
    function set(key, value) {
        try {
            if (value === null) window[name].removeItem(key);
            else window[name].setItem(key, value);
            return true;
        } catch {
            return false;
        }
    }

    return { get, getJSON, set };
}

export const local = openStorage('localStorage');
export const session = openStorage('sessionStorage');
