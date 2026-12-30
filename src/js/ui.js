// Shared UI helpers for every page in src/html.
// Loaded in <head> (not deferred) so the saved theme is applied before first paint.

const UI = (() => {
    const THEME_KEY = 'appTheme';
    const USER_KEY = 'user';
    const REMEMBERED_USERNAME_KEY = 'rememberedUsername';

    // ---------- Safe storage (never throws) ----------

    const store = {
        get(storage, key) {
            try { return storage.getItem(key); } catch { return null; }
        },
        set(storage, key, value) {
            try { storage.setItem(key, value); } catch { /* storage unavailable */ }
        },
        remove(storage, key) {
            try { storage.removeItem(key); } catch { /* storage unavailable */ }
        }
    };

    // ---------- App theme (light / dark) ----------

    const getTheme = () => store.get(localStorage, THEME_KEY) || 'dark';

    const applyTheme = (theme) => {
        document.documentElement.setAttribute('data-theme', theme);
    };

    const themeListeners = [];

    const syncThemeToggles = () => {
        const isDark = getTheme() === 'dark';
        document.querySelectorAll('[data-theme-toggle]').forEach(btn => {
            btn.textContent = isDark ? '☀️' : '🌙';
            btn.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
            btn.setAttribute('aria-label', btn.title);
        });
    };

    const setTheme = (theme) => {
        store.set(localStorage, THEME_KEY, theme);
        applyTheme(theme);
        syncThemeToggles();
        themeListeners.forEach(fn => fn(theme));
    };

    const toggleTheme = () => setTheme(getTheme() === 'dark' ? 'light' : 'dark');

    const onThemeChange = (fn) => themeListeners.push(fn);

    // Wires any element with [data-theme-toggle] and keeps its label in sync
    const bindThemeToggles = () => {
        document.querySelectorAll('[data-theme-toggle]').forEach(btn => {
            btn.addEventListener('click', toggleTheme);
        });
        syncThemeToggles();
    };

    applyTheme(getTheme());

    // Wires [data-toggle-password="<inputId>"] buttons to show/hide a password
    const bindPasswordToggles = () => {
        document.querySelectorAll('[data-toggle-password]').forEach(btn => {
            const input = document.getElementById(btn.dataset.togglePassword);
            btn.addEventListener('click', () => {
                const show = input.type === 'password';
                input.type = show ? 'text' : 'password';
                btn.textContent = show ? '🙈' : '👁';
                btn.title = show ? 'Hide password' : 'Show password';
                btn.setAttribute('aria-label', btn.title);
                input.focus();
            });
        });
    };

    // ---------- Session ----------
    // "Remember me" keeps the user in localStorage; otherwise sessionStorage
    // (cleared when the app closes).

    const getUser = () => {
        const raw = store.get(sessionStorage, USER_KEY) || store.get(localStorage, USER_KEY);
        if (!raw) return null;
        try { return JSON.parse(raw); } catch { return null; }
    };

    const setUser = (user, remember) => {
        clearUser();
        store.set(remember ? localStorage : sessionStorage, USER_KEY, JSON.stringify(user));
        if (remember) {
            store.set(localStorage, REMEMBERED_USERNAME_KEY, user.username);
        } else {
            store.remove(localStorage, REMEMBERED_USERNAME_KEY);
        }
    };

    const clearUser = () => {
        store.remove(localStorage, USER_KEY);
        store.remove(sessionStorage, USER_KEY);
    };

    const getRememberedUsername = () => store.get(localStorage, REMEMBERED_USERNAME_KEY) || '';

    // Profile images are kept on this device until the backend can store them
    const avatarKey = (username) => `avatar:${username}`;
    const getAvatar = (username) => store.get(localStorage, avatarKey(username));
    const setAvatar = (username, dataUrl) => {
        if (dataUrl) store.set(localStorage, avatarKey(username), dataUrl);
        else store.remove(localStorage, avatarKey(username));
    };

    // ---------- Helpers ----------

    const escapeHtml = (value) => String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const countWords = (text) => {
        const trimmed = String(text || '').trim();
        return trimmed ? trimmed.split(/\s+/).length : 0;
    };

    // Shrinks an uploaded image to a small square data URL so it fits in storage
    const resizeImage = (file, size = 160) => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read the image.'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('That file is not a supported image.'));
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = size;
                canvas.height = size;
                const ctx = canvas.getContext('2d');
                const side = Math.min(img.width, img.height);
                ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
                resolve(canvas.toDataURL('image/jpeg', 0.85));
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });

    const setLoading = (button, loading) => {
        button.classList.toggle('is-loading', loading);
        button.disabled = loading;
    };

    // ---------- Toasts ----------

    const toast = (message, type = 'info', duration = 3200) => {
        let region = document.querySelector('.toast-region');
        if (!region) {
            region = document.createElement('div');
            region.className = 'toast-region';
            region.setAttribute('role', 'status');
            region.setAttribute('aria-live', 'polite');
            document.body.appendChild(region);
        }
        const el = document.createElement('div');
        el.className = `toast ${type}`;
        el.textContent = message;
        region.appendChild(el);
        setTimeout(() => {
            el.classList.add('leaving');
            el.addEventListener('animationend', () => el.remove(), { once: true });
        }, duration);
    };

    // ---------- Confirm dialog ----------

    const confirmDialog = ({ title, message, confirmText = 'Confirm', danger = false }) => new Promise(resolve => {
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-dialog small" role="alertdialog" aria-modal="true" aria-labelledby="confirmTitle">
                <div class="modal-header"><h2 id="confirmTitle">${escapeHtml(title)}</h2></div>
                <div class="modal-body"><p class="muted">${escapeHtml(message)}</p></div>
                <div class="modal-footer">
                    <button class="btn btn-ghost" data-action="cancel">Cancel</button>
                    <button class="btn ${danger ? 'btn-danger' : ''}" data-action="confirm">${escapeHtml(confirmText)}</button>
                </div>
            </div>`;
        const close = (result) => {
            document.removeEventListener('keydown', onKey);
            modal.remove();
            resolve(result);
        };
        const onKey = (e) => { if (e.key === 'Escape') close(false); };
        modal.addEventListener('click', (e) => {
            if (e.target === modal) close(false);
            const action = e.target.closest('[data-action]')?.dataset.action;
            if (action) close(action === 'confirm');
        });
        document.addEventListener('keydown', onKey);
        document.body.appendChild(modal);
        modal.querySelector('[data-action="confirm"]').focus();
    });

    return {
        getTheme, setTheme, toggleTheme, onThemeChange, bindThemeToggles, bindPasswordToggles,
        getUser, setUser, clearUser, getRememberedUsername,
        getAvatar, setAvatar,
        escapeHtml, countWords, resizeImage, setLoading,
        toast, confirmDialog
    };
})();
