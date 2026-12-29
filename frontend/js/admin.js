/**
 * VocabFlow Admin Dashboard Controller (Strictly Owner tuyetvan Only)
 */
document.addEventListener('DOMContentLoaded', () => {
    const adminGate = document.getElementById('admin-gate');
    const adminApp = document.getElementById('admin-app');
    const gateDeniedBox = document.getElementById('admin-gate-denied');
    const loginForm = document.getElementById('admin-login-form');
    const loginUsername = document.getElementById('admin-username');
    const loginPassword = document.getElementById('admin-password');
    const btnTogglePw = document.getElementById('btn-toggle-admin-pw');

    const kpiUsers = document.getElementById('kpi-users');
    const kpiWords = document.getElementById('kpi-words');
    const kpiBookmarks = document.getElementById('kpi-bookmarks');
    const kpiStructure = document.getElementById('kpi-structure');
    const storagePill = document.getElementById('admin-storage-pill');
    const usersCountNote = document.getElementById('admin-users-count-note');
    const searchInput = document.getElementById('admin-user-search');
    const usersTbody = document.getElementById('admin-users-tbody');
    const usersCards = document.getElementById('admin-users-cards');

    const modalDetail = document.getElementById('modal-admin-detail');
    const detailTitle = document.getElementById('detail-modal-title');
    const detailBody = document.getElementById('detail-modal-body');

    const modalCreate = document.getElementById('modal-admin-create');
    const createForm = document.getElementById('admin-create-form');
    const createErr = document.getElementById('admin-create-err');

    const modalResetPw = document.getElementById('modal-admin-reset-pw');
    const resetPwForm = document.getElementById('admin-reset-pw-form');
    const resetPwLabel = document.getElementById('reset-pw-target-label');
    const resetPwInput = document.getElementById('reset-pw-input');
    const resetErr = document.getElementById('admin-reset-err');

    const toast = document.getElementById('toast');
    const toastMsg = document.getElementById('toast-msg');

    let allUsersCache = [];
    let resetTargetUser = null;

    function escapeHtml(str) {
        if (str === undefined || str === null) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function showToast(msg) {
        if (!toast || !toastMsg) return;
        toastMsg.textContent = msg;
        toast.classList.remove('hidden');
        setTimeout(() => toast.classList.add('hidden'), 3200);
    }

    function applyTheme(isLight) {
        document.body.classList.toggle('light-mode', isLight);
        localStorage.setItem('theme_preference', isLight ? 'light' : 'dark');
        const label = isLight ? 'Tối' : 'Sáng';
        const iconClass = isLight ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        ['btn-admin-gate-theme', 'btn-admin-theme'].forEach(id => {
            const btn = document.getElementById(id);
            if (!btn) return;
            const ic = btn.querySelector('i');
            const sp = btn.querySelector('span');
            if (ic) ic.className = iconClass;
            if (sp) sp.textContent = label;
        });
    }

    function formatTime(isoStr) {
        if (!isoStr) return 'Chưa đăng nhập';
        try {
            const d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            return d.toLocaleString('vi-VN', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
        } catch (e) {
            return isoStr;
        }
    }

    function getInitials(u) {
        const text = String(u.display_name || u.username || 'U').trim();
        const parts = text.split(/\s+/).filter(Boolean);
        if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
        return text.slice(0, 2).toUpperCase();
    }

    function showGateError(msg) {
        if (!gateDeniedBox) return;
        if (!msg) {
            gateDeniedBox.textContent = '';
            gateDeniedBox.classList.add('hidden');
            return;
        }
        gateDeniedBox.textContent = msg;
        gateDeniedBox.classList.remove('hidden');
    }

    function showGate(errorMsg = '') {
        if (adminApp) adminApp.classList.add('hidden');
        if (adminGate) adminGate.classList.remove('hidden');
        showGateError(errorMsg);
    }

    function showDashboard() {
        if (adminGate) adminGate.classList.add('hidden');
        if (adminApp) adminApp.classList.remove('hidden');
        showGateError('');
    }

    function renderUsersList() {
        const q = (searchInput ? searchInput.value : '').trim().toLowerCase();
        const filtered = allUsersCache.filter(u => {
            if (!q) return true;
            return (
                String(u.username || '').toLowerCase().includes(q) ||
                String(u.display_name || '').toLowerCase().includes(q)
            );
        });

        if (usersCountNote) {
            usersCountNote.textContent = q
                ? `Hiển thị ${filtered.length} / ${allUsersCache.length} tài khoản khớp từ khóa "${q}"`
                : `Tổng cộng ${allUsersCache.length} tài khoản đã đăng ký trên hệ thống`;
        }

        if (usersTbody) {
            if (filtered.length === 0) {
                usersTbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 32px; color: var(--text-muted);">Không tìm thấy tài khoản nào phù hợp.</td></tr>`;
            } else {
                usersTbody.innerHTML = filtered.map(u => {
                    const st = u.stats || {};
                    const isOwner = Boolean(u.is_admin);
                    const roleBadge = isOwner
                        ? '<span class="admin-role-badge is-owner"><i class="fa-solid fa-crown"></i> Quản trị</span>'
                        : '<span class="admin-role-badge is-user">Người dùng</span>';

                    return `
                        <tr>
                            <td>
                                <div class="admin-user-cell">
                                    <span class="admin-avatar ${isOwner ? 'is-owner' : ''}">${escapeHtml(getInitials(u))}</span>
                                    <div>
                                        <div class="admin-user-name-line">
                                            <strong>${escapeHtml(u.display_name || u.username)}</strong>
                                            ${roleBadge}
                                        </div>
                                        <div class="admin-user-handle">@${escapeHtml(u.username)}</div>
                                    </div>
                                </div>
                            </td>
                            <td>
                                <span class="admin-mono-num">${st.folders || 0}</span> thư mục ·
                                <span class="admin-mono-num">${st.lessons || 0}</span> bài
                            </td>
                            <td><span class="admin-mono-num">${(st.words || 0).toLocaleString('vi-VN')}</span></td>
                            <td>
                                <div class="admin-star-chips">
                                    <span class="admin-mono-num">${(st.bookmarks || 0).toLocaleString('vi-VN')}</span>
                                    <span class="mini-star-tag s-red" title="Sao đỏ (Rất khó nhớ)">● ${st.red || 0}</span>
                                    <span class="mini-star-tag s-blue" title="Sao xanh dương (Nửa nhớ nửa quên)">● ${st.yellow || 0}</span>
                                    <span class="mini-star-tag s-green" title="Sao xanh lá (Hơi khó nhớ)">● ${st.green || 0}</span>
                                </div>
                            </td>
                            <td><span class="admin-mono-num">${st.notes || 0}</span></td>
                            <td class="admin-time-cell">
                                <div>Tạo: <strong>${escapeHtml(formatTime(u.created_at))}</strong></div>
                                <div>Gần nhất: <strong>${escapeHtml(formatTime(u.last_login_at))}</strong></div>
                            </td>
                            <td style="text-align: right;">
                                <div class="admin-row-actions">
                                    <button type="button" class="tool-btn-sm js-admin-detail" data-uid="${escapeHtml(u.id)}" title="Xem danh sách thư mục & bài học">
                                        <i class="fa-regular fa-eye"></i> Chi tiết
                                    </button>
                                    <button type="button" class="tool-btn-sm js-admin-reset" data-uid="${escapeHtml(u.id)}" title="Đặt lại mật khẩu">
                                        <i class="fa-solid fa-key"></i> Đổi MK
                                    </button>
                                    ${!isOwner ? `
                                    <button type="button" class="tool-btn-sm danger-btn js-admin-delete" data-uid="${escapeHtml(u.id)}" title="Xóa tài khoản & dữ liệu">
                                        <i class="fa-solid fa-trash-can"></i>
                                    </button>` : ''}
                                </div>
                            </td>
                        </tr>
                    `;
                }).join('');
            }
        }

        if (usersCards) {
            if (filtered.length === 0) {
                usersCards.innerHTML = `<div style="text-align:center; padding: 24px; color: var(--text-muted);">Không tìm thấy tài khoản nào phù hợp.</div>`;
            } else {
                usersCards.innerHTML = filtered.map(u => {
                    const st = u.stats || {};
                    const isOwner = Boolean(u.is_admin);
                    const roleBadge = isOwner
                        ? '<span class="admin-role-badge is-owner"><i class="fa-solid fa-crown"></i> Quản trị</span>'
                        : '<span class="admin-role-badge is-user">Người dùng</span>';
                    return `
                        <div class="admin-mobile-card">
                            <div class="admin-user-cell">
                                <span class="admin-avatar ${isOwner ? 'is-owner' : ''}">${escapeHtml(getInitials(u))}</span>
                                <div>
                                    <div class="admin-user-name-line">
                                        <strong>${escapeHtml(u.display_name || u.username)}</strong>
                                        ${roleBadge}
                                    </div>
                                    <div class="admin-user-handle">@${escapeHtml(u.username)}</div>
                                </div>
                            </div>
                            <div class="admin-mobile-metrics">
                                <div class="admin-mobile-metric">
                                    <strong>${(st.words || 0).toLocaleString('vi-VN')}</strong>
                                    <span>Từ vựng</span>
                                </div>
                                <div class="admin-mobile-metric">
                                    <strong>${(st.bookmarks || 0).toLocaleString('vi-VN')}</strong>
                                    <span>Gắn sao</span>
                                </div>
                                <div class="admin-mobile-metric">
                                    <strong>${st.folders || 0}/${st.lessons || 0}</strong>
                                    <span>Thư mục/Bài</span>
                                </div>
                            </div>
                            <div class="admin-star-chips">
                                <span class="mini-star-tag s-red">Đỏ: ${st.red || 0}</span>
                                <span class="mini-star-tag s-blue">Dương: ${st.yellow || 0}</span>
                                <span class="mini-star-tag s-green">Lá: ${st.green || 0}</span>
                                <span class="mini-star-tag" style="background:var(--bg-surface); color:var(--text-muted);">Ghi chú: ${st.notes || 0}</span>
                            </div>
                            <div class="admin-time-cell" style="white-space:normal;">
                                Tạo: <strong>${escapeHtml(formatTime(u.created_at))}</strong> · Đăng nhập: <strong>${escapeHtml(formatTime(u.last_login_at))}</strong>
                            </div>
                            <div class="admin-mobile-actions">
                                <button type="button" class="tool-btn-sm js-admin-detail" data-uid="${escapeHtml(u.id)}">
                                    <i class="fa-regular fa-eye"></i> Chi tiết
                                </button>
                                <button type="button" class="tool-btn-sm js-admin-reset" data-uid="${escapeHtml(u.id)}">
                                    <i class="fa-solid fa-key"></i> Đổi MK
                                </button>
                                ${!isOwner ? `
                                <button type="button" class="tool-btn-sm danger-btn js-admin-delete" data-uid="${escapeHtml(u.id)}">
                                    <i class="fa-solid fa-trash-can"></i> Xóa
                                </button>` : ''}
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }

        bindUserRowActions();
    }

    function bindUserRowActions() {
        document.querySelectorAll('.js-admin-detail').forEach(btn => {
            btn.addEventListener('click', () => openUserDetailModal(btn.dataset.uid));
        });
        document.querySelectorAll('.js-admin-reset').forEach(btn => {
            btn.addEventListener('click', () => openResetPwModal(btn.dataset.uid));
        });
        document.querySelectorAll('.js-admin-delete').forEach(btn => {
            btn.addEventListener('click', () => handleDeleteUser(btn.dataset.uid));
        });
    }

    async function loadAdminOverview() {
        try {
            const data = await window.VocabAPI.adminGetOverview();
            showDashboard();

            const sum = data.summary || {};
            if (kpiUsers) kpiUsers.textContent = (sum.total_users || 0).toLocaleString('vi-VN');
            if (kpiWords) kpiWords.textContent = (sum.total_words || 0).toLocaleString('vi-VN');
            if (kpiBookmarks) kpiBookmarks.textContent = (sum.total_bookmarks || 0).toLocaleString('vi-VN');
            if (kpiStructure) kpiStructure.textContent = `${sum.total_folders || 0} · ${sum.total_lessons || 0} · ${sum.total_notes || 0}`;

            if (storagePill) {
                const isMongo = data.storage === 'mongodb';
                storagePill.innerHTML = `<i class="fa-solid fa-database"></i> ${isMongo ? 'MongoDB Cloud' : 'Local Multi-User'}`;
            }

            allUsersCache = Array.isArray(data.users) ? data.users : [];
            renderUsersList();
        } catch (err) {
            if (err && (err.status === 401 || err.status === 403)) {
                showGate(err.message || 'Chỉ tài khoản quản trị (tuyetvan) mới có quyền truy cập.');
            } else {
                showGate(err.message || 'Không thể tải dữ liệu quản trị.');
            }
        }
    }

    async function openUserDetailModal(uid) {
        if (!modalDetail || !detailBody) return;
        modalDetail.classList.remove('hidden');
        detailBody.innerHTML = '<p style="text-align:center; padding: 24px; color: var(--text-muted);">Đang tải chi tiết tài khoản...</p>';

        try {
            const data = await window.VocabAPI.adminGetUserDetail(uid);
            const u = data.user || {};
            const st = data.stats || {};
            const folders = Array.isArray(data.folders) ? data.folders : [];

            if (detailTitle) {
                detailTitle.textContent = `${u.display_name || u.username} (@${u.username})`;
            }

            const foldersHtml = folders.length === 0
                ? '<div class="account-section-box"><p class="account-section-desc" style="text-align:center;">Tài khoản này chưa tạo thư mục hoặc từ vựng nào (danh sách trống).</p></div>'
                : `<div class="detail-folder-list">${folders.map(f => `
                    <div class="detail-folder-item">
                        <div class="detail-folder-head">
                            <strong><i class="fa-solid fa-folder" style="color:var(--primary); margin-right:6px;"></i>${escapeHtml(f.name)}</strong>
                            <span class="account-pill">${f.lessons_count} bài · ${f.words_count.toLocaleString('vi-VN')} từ</span>
                        </div>
                        <div class="detail-lessons-list">
                            ${(f.lessons || []).length === 0
                                ? '<span style="font-size:12px; color:var(--text-muted);">Chưa có bài học</span>'
                                : f.lessons.map(l => `<span class="detail-lesson-pill">${escapeHtml(l.name)} <span>${l.words_count}</span></span>`).join('')}
                        </div>
                    </div>
                `).join('')}</div>`;

            detailBody.innerHTML = `
                <div class="detail-stat-strip">
                    <div class="detail-stat-box"><strong>${(st.words || 0).toLocaleString('vi-VN')}</strong><span>Từ vựng</span></div>
                    <div class="detail-stat-box"><strong style="color:var(--star-red);">${st.red || 0}</strong><span>Sao đỏ</span></div>
                    <div class="detail-stat-box"><strong style="color:var(--star-blue);">${st.yellow || 0}</strong><span>Sao dương</span></div>
                    <div class="detail-stat-box"><strong style="color:var(--star-green);">${st.green || 0}</strong><span>Sao xanh lá</span></div>
                </div>
                <div style="font-size:13px; color:var(--text-muted);">
                    Ghi chú cá nhân: <strong style="color:var(--text-main);">${st.notes || 0}</strong> ·
                    Tạo lúc: <strong style="color:var(--text-main);">${escapeHtml(formatTime(u.created_at))}</strong> ·
                    Đăng nhập gần nhất: <strong style="color:var(--text-main);">${escapeHtml(formatTime(u.last_login_at))}</strong>
                </div>
                ${foldersHtml}
            `;
        } catch (err) {
            detailBody.innerHTML = `<div class="auth-error-box">${escapeHtml(err.message || 'Lỗi tải dữ liệu')}</div>`;
        }
    }

    function openResetPwModal(uid) {
        const user = allUsersCache.find(u => u.id === uid);
        if (!user || !modalResetPw) return;
        resetTargetUser = user;
        if (resetPwLabel) {
            resetPwLabel.textContent = `Đặt mật khẩu mới cho tài khoản ${user.display_name || user.username} (@${user.username}):`;
        }
        if (resetPwInput) resetPwInput.value = '';
        if (resetErr) resetErr.classList.add('hidden');
        modalResetPw.classList.remove('hidden');
        if (resetPwInput) resetPwInput.focus();
    }

    async function handleDeleteUser(uid) {
        const user = allUsersCache.find(u => u.id === uid);
        if (!user) return;
        const ok = confirm(
            `Bạn có chắc chắn muốn XÓA VĨNH VIỄN tài khoản "@${user.username}" (${user.display_name || user.username}) cùng toàn bộ từ vựng, dấu sao và ghi chú của họ?`
        );
        if (!ok) return;

        try {
            const res = await window.VocabAPI.adminDeleteUser(uid);
            showToast(res.message || 'Đã xóa tài khoản.');
            await loadAdminOverview();
        } catch (err) {
            showToast(err.message || 'Không thể xóa tài khoản.');
        }
    }

    // Event wiring
    const savedTheme = localStorage.getItem('theme_preference') || 'light';
    applyTheme(savedTheme === 'light');

    ['btn-admin-gate-theme', 'btn-admin-theme'].forEach(id => {
        const btn = document.getElementById(id);
        if (btn) btn.addEventListener('click', () => applyTheme(!document.body.classList.contains('light-mode')));
    });

    if (btnTogglePw && loginPassword) {
        btnTogglePw.addEventListener('click', () => {
            const show = loginPassword.type === 'password';
            loginPassword.type = show ? 'text' : 'password';
            const ic = btnTogglePw.querySelector('i');
            if (ic) ic.className = show ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
        });
    }

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            showGateError('');
            const u = (loginUsername?.value || '').trim();
            const p = loginPassword?.value || '';
            const btn = document.getElementById('btn-admin-login-submit');
            if (btn) btn.disabled = true;
            try {
                const res = await window.VocabAPI.login(u, p);
                if (!res.user || !res.user.is_admin) {
                    showGateError(`Tài khoản "@${res.user ? res.user.username : u}" không có quyền Quản trị. Chỉ tài khoản tuyetvan mới được truy cập.`);
                    return;
                }
                loginForm.reset();
                await loadAdminOverview();
                showToast('Chào mừng Quản trị viên tuyetvan!');
            } catch (err) {
                showGateError(err.message || 'Đăng nhập quản trị thất bại.');
            } finally {
                if (btn) btn.disabled = false;
            }
        });
    }

    const btnRefresh = document.getElementById('btn-admin-refresh');
    if (btnRefresh) {
        btnRefresh.addEventListener('click', async () => {
            await loadAdminOverview();
            showToast('Đã làm mới danh sách tài khoản.');
        });
    }

    const btnLogout = document.getElementById('btn-admin-logout');
    if (btnLogout) {
        btnLogout.addEventListener('click', async () => {
            try { await window.VocabAPI.logout(); } catch (e) {}
            showGate('');
            showToast('Đã đăng xuất khỏi trang Quản trị.');
        });
    }

    if (searchInput) {
        searchInput.addEventListener('input', renderUsersList);
    }

    // Detail modal close
    ['btn-close-detail', 'btn-close-detail-footer'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', () => modalDetail && modalDetail.classList.add('hidden'));
    });
    if (modalDetail) {
        modalDetail.addEventListener('click', (e) => { if (e.target === modalDetail) modalDetail.classList.add('hidden'); });
    }

    // Create user modal
    const btnOpenCreate = document.getElementById('btn-open-create-user');
    if (btnOpenCreate && modalCreate) {
        btnOpenCreate.addEventListener('click', () => {
            if (createForm) createForm.reset();
            if (createErr) createErr.classList.add('hidden');
            modalCreate.classList.remove('hidden');
        });
    }
    ['btn-close-create', 'btn-cancel-create'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', () => modalCreate && modalCreate.classList.add('hidden'));
    });
    if (modalCreate) {
        modalCreate.addEventListener('click', (e) => { if (e.target === modalCreate) modalCreate.classList.add('hidden'); });
    }
    if (createForm) {
        createForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (createErr) createErr.classList.add('hidden');
            const u = (document.getElementById('new-u-username')?.value || '').trim();
            const d = (document.getElementById('new-u-display')?.value || '').trim();
            const p = document.getElementById('new-u-password')?.value || '';
            try {
                const res = await window.VocabAPI.adminCreateUser(u, d, p);
                modalCreate.classList.add('hidden');
                showToast(`Đã tạo tài khoản @${res.user.username} (danh sách trống)!`);
                await loadAdminOverview();
            } catch (err) {
                if (createErr) {
                    createErr.textContent = err.message || 'Không thể tạo tài khoản.';
                    createErr.classList.remove('hidden');
                }
            }
        });
    }

    // Reset password modal
    ['btn-close-reset-pw', 'btn-cancel-reset-pw'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', () => modalResetPw && modalResetPw.classList.add('hidden'));
    });
    if (modalResetPw) {
        modalResetPw.addEventListener('click', (e) => { if (e.target === modalResetPw) modalResetPw.classList.add('hidden'); });
    }
    if (resetPwForm) {
        resetPwForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!resetTargetUser) return;
            if (resetErr) resetErr.classList.add('hidden');
            const newPw = resetPwInput?.value || '';
            try {
                const res = await window.VocabAPI.adminResetPassword(resetTargetUser.id, newPw);
                modalResetPw.classList.add('hidden');
                showToast(res.message || 'Đã cập nhật mật khẩu mới.');
            } catch (err) {
                if (resetErr) {
                    resetErr.textContent = err.message || 'Không thể đặt lại mật khẩu.';
                    resetErr.classList.remove('hidden');
                }
            }
        });
    }

    // Bootstrap admin session check
    (async () => {
        try {
            const me = await window.VocabAPI.getMe();
            if (me && me.authenticated && me.user && me.user.is_admin) {
                await loadAdminOverview();
            } else if (me && me.authenticated && me.user) {
                showGate(`Bạn đang đăng nhập bằng "@${me.user.username}". Chỉ tài khoản quản trị (tuyetvan) mới có quyền xem trang này — vui lòng đăng nhập bằng tài khoản tuyetvan bên dưới.`);
            } else {
                showGate('');
            }
        } catch (err) {
            showGate('Không thể kết nối máy chủ API.');
        }
    })();
});
