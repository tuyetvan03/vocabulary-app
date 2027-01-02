/**
 * VocabFlow Frontend API Client (Multi-User Auth + MongoDB / Local Backend)
 */
(function (global) {
    'use strict';

    const TOKEN_STORAGE_KEY = 'vf_auth_token_v1';

    function resolveApiBase() {
        if (typeof global.VOCAB_API_BASE === 'string' && global.VOCAB_API_BASE.trim() !== '') {
            return global.VOCAB_API_BASE.replace(/\/+$/, '');
        }
        if (global.location.protocol === 'file:') {
            return 'http://localhost:8000';
        }
        const host = global.location.hostname;
        const port = global.location.port;
        if ((host === 'localhost' || host === '127.0.0.1') && port && port !== '8000') {
            return `http://${host}:8000`;
        }
        return '';
    }

    const API_BASE = resolveApiBase();

    function getStoredToken() {
        try {
            return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
        } catch (e) {
            return '';
        }
    }

    function setStoredToken(token) {
        try {
            if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
            else localStorage.removeItem(TOKEN_STORAGE_KEY);
        } catch (e) {
            // ignore storage errors
        }
    }

    async function requestJson(path, options = {}) {
        const url = `${API_BASE}${path}`;
        const token = getStoredToken();
        const { timeoutMs, ...restOptions } = options;
        const headers = {
            ...(restOptions.body ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
            ...(restOptions.headers || {})
        };

        let controller = null;
        let timeoutId = null;
        if (timeoutMs && timeoutMs > 0 && typeof AbortController !== 'undefined' && !restOptions.signal) {
            controller = new AbortController();
            timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        }

        const fetchOpts = {
            cache: 'no-store',
            credentials: 'include',
            ...restOptions,
            ...(controller ? { signal: controller.signal } : {}),
            headers
        };

        let res;
        try {
            res = await fetch(url, fetchOpts);
        } finally {
            if (timeoutId) clearTimeout(timeoutId);
        }
        let parsed = null;
        try {
            parsed = await res.json();
        } catch (e) {
            parsed = null;
        }

        if (!res.ok) {
            const msg = (parsed && parsed.error) ? parsed.error : `Lỗi máy chủ (${res.status})`;
            const err = new Error(msg);
            err.status = res.status;
            err.payload = parsed;
            if (res.status === 401 && !path.startsWith('/api/auth/')) {
                setStoredToken('');
            }
            throw err;
        }
        return parsed;
    }

    const VocabAPI = {
        baseUrl: API_BASE,
        getToken: getStoredToken,
        setToken: setStoredToken,

        checkHealth() {
            return requestJson(`/api/health?t=${Date.now()}`);
        },

        // ---------- AUTH ----------
        getMe(opts = {}) {
            return requestJson(`/api/auth/me?t=${Date.now()}`, opts);
        },

        async login(username, password) {
            const data = await requestJson('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({ username, password })
            });
            if (data && data.token) setStoredToken(data.token);
            return data;
        },

        async register(username, displayName, password) {
            const data = await requestJson('/api/auth/register', {
                method: 'POST',
                body: JSON.stringify({ username, display_name: displayName, password })
            });
            if (data && data.token) setStoredToken(data.token);
            return data;
        },

        async logout() {
            try {
                await requestJson('/api/auth/logout', { method: 'POST', body: '{}' });
            } finally {
                setStoredToken('');
            }
        },

        changePassword(currentPassword, newPassword) {
            return requestJson('/api/auth/change-password', {
                method: 'POST',
                body: JSON.stringify({
                    current_password: currentPassword,
                    new_password: newPassword
                })
            });
        },

        // ---------- PER-USER DATA ----------
        loadBootstrap(opts = {}) {
            return requestJson(`/api/bootstrap?t=${Date.now()}`, opts);
        },

        loadFolders() {
            return requestJson(`/api/folders?t=${Date.now()}`);
        },

        saveFolders(folders) {
            return requestJson('/api/folders', {
                method: 'POST',
                body: JSON.stringify({ folders })
            });
        },

        loadBookmarks() {
            return requestJson(`/api/bookmarks?t=${Date.now()}`);
        },

        saveBookmarks(bookmarks) {
            return requestJson('/api/bookmarks', {
                method: 'POST',
                body: JSON.stringify({ bookmarks })
            });
        },

        loadNotes() {
            return requestJson(`/api/notes?t=${Date.now()}`);
        },

        saveNotes(notes) {
            return requestJson('/api/notes', {
                method: 'POST',
                body: JSON.stringify({ notes })
            });
        },

        exportBackup() {
            return requestJson(`/api/backup?t=${Date.now()}`);
        },

        importBackup(backupData) {
            return requestJson('/api/backup', {
                method: 'POST',
                body: JSON.stringify(backupData)
            });
        },

        sendActivityHeartbeat(seconds, keepalive = false) {
            const sec = Math.max(0, Math.round(Number(seconds) || 0));
            if (sec <= 0) return Promise.resolve({ status: 'ok', recorded: 0 });
            return requestJson('/api/activity/heartbeat', {
                method: 'POST',
                keepalive: Boolean(keepalive),
                body: JSON.stringify({ seconds: sec })
            });
        },

        // ---------- ADMIN-ONLY (tuyetvan OWNER) ----------
        adminGetOverview() {
            return requestJson(`/api/admin/overview?t=${Date.now()}`);
        },

        adminGetUserDetail(userId) {
            return requestJson(`/api/admin/users/${encodeURIComponent(userId)}?t=${Date.now()}`);
        },

        adminCreateUser(username, displayName, password) {
            return requestJson('/api/admin/create-user', {
                method: 'POST',
                body: JSON.stringify({
                    username,
                    display_name: displayName,
                    password
                })
            });
        },

        adminResetPassword(userId, newPassword) {
            return requestJson('/api/admin/reset-password', {
                method: 'POST',
                body: JSON.stringify({
                    user_id: userId,
                    new_password: newPassword
                })
            });
        },

        adminDeleteUser(userId) {
            return requestJson('/api/admin/delete-user', {
                method: 'POST',
                body: JSON.stringify({ user_id: userId })
            });
        }
    };

    global.VocabAPI = VocabAPI;
})(window);
