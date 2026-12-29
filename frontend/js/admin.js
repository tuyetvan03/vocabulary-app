/**
 * VocabFlow Admin Studio v2 Controller — Owner-Only (tuyetvan)
 * Features: 7-day daily usage bar chart (system-wide + per-user), inline sparklines,
 * live presence indicators, user details, password reset, account creation & deletion.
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
    const kpiUsersSub = document.getElementById('kpi-users-sub');
    const kpiTimeToday = document.getElementById('kpi-time-today');
    const kpiTime7d = document.getElementById('kpi-time-7d');
    const kpiWords = document.getElementById('kpi-words');
    const kpiStructureSub = document.getElementById('kpi-structure-sub');
    const kpiBookmarks = document.getElementById('kpi-bookmarks');
    const kpiStarBar = document.getElementById('kpi-star-bar');
    const storagePill = document.getElementById('admin-storage-pill');
    const usersCountNote = document.getElementById('admin-users-count-note');

    const chartTitle = document.getElementById('chart-active-title');
    const chartUserPills = document.getElementById('chart-user-pills');
    const chartStatToday = document.getElementById('chart-stat-today');
    const chartStatTotal = document.getElementById('chart-stat-total');
    const chartStatAvg = document.getElementById('chart-stat-avg');
    const chartStatPeak = document.getElementById('chart-stat-peak');
    const chartStage = document.getElementById('chart-7d-stage');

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
    const rowMenu = document.getElementById('admin-row-menu');

    let allUsersCache = [];
    let systemActivity7d = [];
    let selectedChartTarget = 'ALL'; // 'ALL' or user.id
    let resetTargetUser = null;
    let activeMenuAnchor = null;

    function closeRowMenu() {
        if (rowMenu) rowMenu.classList.add('hidden');
        if (activeMenuAnchor) {
            activeMenuAnchor.classList.remove('open');
            activeMenuAnchor = null;
        }
    }

    function openRowMenu(uid, anchorBtn) {
        if (!rowMenu || !anchorBtn) return;
        if (activeMenuAnchor === anchorBtn && !rowMenu.classList.contains('hidden')) {
            closeRowMenu();
            return;
        }
        closeRowMenu();

        const user = allUsersCache.find(u => u.id === uid);
        if (!user) return;
        const isOwner = Boolean(user.is_admin);

        rowMenu.innerHTML = `
            <button type="button" class="admin-menu-item js-menu-chart" data-uid="${escapeHtml(uid)}">
                <i class="fa-solid fa-chart-column"></i> Xem biểu đồ 7 ngày
            </button>
            <button type="button" class="admin-menu-item js-menu-reset" data-uid="${escapeHtml(uid)}">
                <i class="fa-solid fa-key"></i> Đặt lại mật khẩu
            </button>
            ${!isOwner ? `
            <div class="admin-menu-divider"></div>
            <button type="button" class="admin-menu-item is-danger js-menu-delete" data-uid="${escapeHtml(uid)}">
                <i class="fa-solid fa-trash-can"></i> Xóa tài khoản
            </button>` : ''}
        `;

        rowMenu.classList.remove('hidden');
        activeMenuAnchor = anchorBtn;
        anchorBtn.classList.add('open');

        const rect = anchorBtn.getBoundingClientRect();
        const menuRect = rowMenu.getBoundingClientRect();
        const margin = 10;

        let top = rect.bottom + 6;
        let left = rect.right - menuRect.width;

        if (top + menuRect.height > window.innerHeight - margin) {
            top = rect.top - menuRect.height - 6;
        }
        if (top < margin) top = margin;
        if (left < margin) left = margin;
        if (left + menuRect.width > window.innerWidth - margin) {
            left = window.innerWidth - menuRect.width - margin;
        }

        rowMenu.style.top = `${Math.round(top)}px`;
        rowMenu.style.left = `${Math.round(left)}px`;

        const btnChart = rowMenu.querySelector('.js-menu-chart');
        if (btnChart) {
            btnChart.addEventListener('click', () => {
                closeRowMenu();
                selectedChartTarget = uid;
                renderChartUserPills();
                renderMain7DayChart();
                renderUsersList();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        }
        const btnReset = rowMenu.querySelector('.js-menu-reset');
        if (btnReset) {
            btnReset.addEventListener('click', () => {
                closeRowMenu();
                openResetPwModal(uid);
            });
        }
        const btnDel = rowMenu.querySelector('.js-menu-delete');
        if (btnDel) {
            btnDel.addEventListener('click', () => {
                closeRowMenu();
                handleDeleteUser(uid);
            });
        }
    }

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

    function formatDurationShort(totalSeconds) {
        const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
        if (sec === 0) return '0p';
        if (sec < 60) return `${sec}s`;
        const mins = Math.round(sec / 60);
        if (mins < 60) return `${mins}p`;
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        return m > 0 ? `${h}g ${m}p` : `${h}g`;
    }

    function formatDurationDetailed(totalSeconds) {
        const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
        if (sec === 0) return '0 phút';
        if (sec < 60) return `${sec} giây`;
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        if (h > 0) return m > 0 ? `${h} giờ ${m} phút` : `${h} giờ`;
        return `${m} phút`;
    }

    function formatTime(isoStr) {
        if (!isoStr) return 'Chưa có';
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

    function formatRelativeActive(user) {
        const iso = user.last_active_at || user.last_login_at;
        if (!iso) return { label: 'Chưa hoạt động', online: false };
        const d = new Date(iso);
        if (isNaN(d.getTime())) return { label: 'Chưa hoạt động', online: false };
        const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
        if (diffSec < 300) return { label: 'Đang hoạt động', online: true };
        if (diffSec < 3600) return { label: `${Math.floor(diffSec / 60)} phút trước`, online: false };
        if (diffSec < 86400) return { label: `${Math.floor(diffSec / 3600)} giờ trước`, online: false };
        return { label: formatTime(iso), online: false };
    }

    function parseVnDateMeta(dateKey, isLast) {
        // dateKey = "YYYY-MM-DD"
        const parts = String(dateKey || '').split('-');
        if (parts.length !== 3) return { dayLabel: dateKey, shortDate: '' };
        const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
        const dayLabel = isLast ? 'Hôm nay' : weekdays[dt.getDay()];
        const shortDate = `${parts[2]}/${parts[1]}`;
        return { dayLabel, shortDate };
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

    // ---------------- 7-DAY STUDY TIME CHART ----------------
    function renderChartUserPills() {
        if (!chartUserPills) return;
        const pills = [
            `<button type="button" class="chart-pill-btn ${selectedChartTarget === 'ALL' ? 'active' : ''}" data-target="ALL">
                <i class="fa-solid fa-layer-group"></i> Toàn hệ thống
             </button>`
        ];
        allUsersCache.forEach(u => {
            const active = selectedChartTarget === u.id ? 'active' : '';
            pills.push(
                `<button type="button" class="chart-pill-btn ${active}" data-target="${escapeHtml(u.id)}">
                    ${escapeHtml(u.display_name || u.username)}
                 </button>`
            );
        });
        chartUserPills.innerHTML = pills.join('');
        chartUserPills.querySelectorAll('.chart-pill-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                selectedChartTarget = btn.dataset.target || 'ALL';
                renderChartUserPills();
                renderMain7DayChart();
                renderUsersList();
            });
        });
    }

    function renderMain7DayChart() {
        if (!chartStage) return;

        let daysSeries = systemActivity7d;
        let heading = 'Tổng toàn hệ thống — 7 ngày gần nhất';

        if (selectedChartTarget !== 'ALL') {
            const targetUser = allUsersCache.find(u => u.id === selectedChartTarget);
            if (targetUser && targetUser.activity && Array.isArray(targetUser.activity.days)) {
                daysSeries = targetUser.activity.days;
                heading = `${targetUser.display_name || targetUser.username} (@${targetUser.username}) — 7 ngày gần nhất`;
            } else {
                selectedChartTarget = 'ALL';
            }
        }

        if (chartTitle) chartTitle.textContent = heading;

        const safeDays = Array.isArray(daysSeries) ? daysSeries : [];
        const secs = safeDays.map(d => Number(d.seconds || 0));
        const totalSec = secs.reduce((a, b) => a + b, 0);
        const todaySec = secs.length > 0 ? secs[secs.length - 1] : 0;
        const peakSec = secs.length > 0 ? Math.max(...secs) : 0;
        const avgSec = safeDays.length > 0 ? Math.round(totalSec / safeDays.length) : 0;

        if (chartStatToday) chartStatToday.textContent = formatDurationShort(todaySec);
        if (chartStatTotal) chartStatTotal.textContent = formatDurationShort(totalSec);
        if (chartStatAvg) chartStatAvg.textContent = formatDurationShort(avgSec);
        if (chartStatPeak) chartStatPeak.textContent = formatDurationShort(peakSec);

        // Compute clean nice Y-axis scale (minimum 10 mins = 600s when sparse so bars don't look distorted)
        const scaleMaxSec = Math.max(peakSec, 60);
        const midSec = Math.round(scaleMaxSec / 2);

        const barsHtml = safeDays.map((item, idx) => {
            const isToday = idx === safeDays.length - 1;
            const s = Number(item.seconds || 0);
            const pct = s > 0 ? Math.max(6, Math.round((s / scaleMaxSec) * 100)) : 2;
            const meta = parseVnDateMeta(item.date, isToday);
            const tip = `${meta.dayLabel} (${meta.shortDate}): ${formatDurationDetailed(s)}`;
            return `
                <div class="chart-bar-col ${isToday ? 'is-today' : ''}" title="${escapeHtml(tip)}">
                    <span class="chart-bar-val">${formatDurationShort(s)}</span>
                    <div class="chart-bar-track">
                        <div class="chart-bar-fill ${s === 0 ? 'is-zero' : ''}" style="height: ${pct}%;"></div>
                    </div>
                    <div class="chart-bar-x">
                        <span class="chart-x-day">${escapeHtml(meta.dayLabel)}</span>
                        <span class="chart-x-date">${escapeHtml(meta.shortDate)}</span>
                    </div>
                </div>
            `;
        }).join('');

        chartStage.innerHTML = `
            <div class="chart-7d-plot">
                <div class="chart-y-axis">
                    <span>${formatDurationShort(scaleMaxSec)}</span>
                    <span>${formatDurationShort(midSec)}</span>
                    <span>0p</span>
                </div>
                <div class="chart-bars-area">
                    <div class="chart-gridlines">
                        <div class="chart-gridline"></div>
                        <div class="chart-gridline"></div>
                        <div class="chart-gridline"></div>
                    </div>
                    ${barsHtml}
                </div>
            </div>
        `;
    }

    function buildMiniSparklineHtml(user) {
        const days = (user.activity && Array.isArray(user.activity.days)) ? user.activity.days : [];
        if (days.length === 0) return '';
        const maxSec = Math.max(...days.map(d => Number(d.seconds || 0)), 60);
        const bars = days.map((d, idx) => {
            const s = Number(d.seconds || 0);
            const h = s > 0 ? Math.max(18, Math.round((s / maxSec) * 100)) : 12;
            const isToday = idx === days.length - 1;
            return `<span class="spark-bar ${isToday ? 'is-today' : ''} ${s === 0 ? 'is-zero' : ''}" style="height:${h}%;" title="${escapeHtml(d.date)}: ${formatDurationDetailed(s)}"></span>`;
        }).join('');
        return `<button type="button" class="mini-sparkline js-select-chart" data-uid="${escapeHtml(user.id)}" title="Nhấp để xem biểu đồ 7 ngày của ${escapeHtml(user.display_name || user.username)}">${bars}</button>`;
    }

    function buildStarProportionBar(red, blue, green) {
        const total = red + blue + green;
        if (total <= 0) return '<div class="bento-star-bar"></div>';
        const pr = (red / total) * 100;
        const pb = (blue / total) * 100;
        const pg = (green / total) * 100;
        return `
            <div class="bento-star-bar" title="Đỏ: ${red} · Xanh dương: ${blue} · Xanh lá: ${green}">
                <span class="bento-star-seg seg-red" style="width:${pr}%;"></span>
                <span class="bento-star-seg seg-blue" style="width:${pb}%;"></span>
                <span class="bento-star-seg seg-green" style="width:${pg}%;"></span>
            </div>
        `;
    }

    // ---------------- USER ROSTER RENDER ----------------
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
                ? `Hiển thị ${filtered.length} / ${allUsersCache.length} tài khoản khớp "${q}"`
                : `Tổng cộng ${allUsersCache.length} tài khoản · Nhấp vào biểu đồ nhỏ ở từng dòng để lọc biểu đồ 7 ngày phía trên`;
        }

        if (usersTbody) {
            if (filtered.length === 0) {
                usersTbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 34px; color: var(--text-muted);">Không tìm thấy tài khoản nào phù hợp.</td></tr>`;
            } else {
                usersTbody.innerHTML = filtered.map(u => {
                    const st = u.stats || {};
                    const act = u.activity || {};
                    const isOwner = Boolean(u.is_admin);
                    const isSelected = selectedChartTarget === u.id;
                    const presence = formatRelativeActive(u);
                    const roleBadge = isOwner
                        ? '<span class="admin-role-badge is-owner"><i class="fa-solid fa-crown"></i> Quản trị</span>'
                        : '<span class="admin-role-badge is-user">Người dùng</span>';

                    return `
                        <tr class="${isSelected ? 'is-chart-selected' : ''}">
                            <td>
                                <div class="admin-user-cell">
                                    <div class="admin-avatar-wrap">
                                        <span class="admin-avatar ${isOwner ? 'is-owner' : ''}">${escapeHtml(getInitials(u))}</span>
                                        ${presence.online ? '<span class="online-presence-dot" title="Đang hoạt động"></span>' : ''}
                                    </div>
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
                                <div class="study-time-cell">
                                    <div class="study-time-nums">
                                        <span class="study-today-val ${(act.today_seconds || 0) === 0 ? 'is-zero' : ''}">
                                            Hôm nay: ${formatDurationShort(act.today_seconds || 0)}
                                        </span>
                                        <span class="study-7d-sub">7 ngày: <strong>${formatDurationShort(act.total_7d_seconds || 0)}</strong></span>
                                    </div>
                                    ${buildMiniSparklineHtml(u)}
                                </div>
                            </td>
                            <td>
                                <div class="vocab-metric-cell">
                                    <span class="vocab-metric-main">${(st.words || 0).toLocaleString('vi-VN')} từ</span>
                                    <span class="vocab-metric-sub">${st.folders || 0} thư mục · ${st.lessons || 0} bài · ${st.notes || 0} ghi chú</span>
                                </div>
                            </td>
                            <td>
                                <div class="star-summary-cell">
                                    <div class="star-row-top">
                                        <span class="mini-star-tag s-red" title="Rất khó nhớ">● ${st.red || 0}</span>
                                        <span class="mini-star-tag s-blue" title="Nửa nhớ nửa quên">● ${st.yellow || 0}</span>
                                        <span class="mini-star-tag s-green" title="Hơi khó nhớ">● ${st.green || 0}</span>
                                    </div>
                                    ${buildStarProportionBar(st.red || 0, st.yellow || 0, st.green || 0)}
                                </div>
                            </td>
                            <td class="admin-time-cell">
                                <div><strong>${escapeHtml(presence.label)}</strong></div>
                                <div>Tạo: ${escapeHtml(formatTime(u.created_at))}</div>
                            </td>
                            <td style="text-align: right;">
                                <div class="admin-row-actions">
                                    <button type="button" class="admin-action-view js-admin-detail" data-uid="${escapeHtml(u.id)}">
                                        Chi tiết
                                    </button>
                                    <button type="button" class="admin-more-btn js-admin-more" data-uid="${escapeHtml(u.id)}" title="Thêm thao tác" aria-label="Thêm thao tác">
                                        <i class="fa-solid fa-ellipsis-vertical"></i>
                                    </button>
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
                    const act = u.activity || {};
                    const isOwner = Boolean(u.is_admin);
                    const presence = formatRelativeActive(u);
                    const roleBadge = isOwner
                        ? '<span class="admin-role-badge is-owner"><i class="fa-solid fa-crown"></i> Quản trị</span>'
                        : '<span class="admin-role-badge is-user">Người dùng</span>';
                    return `
                        <div class="admin-mobile-card">
                            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                                <div class="admin-user-cell">
                                    <div class="admin-avatar-wrap">
                                        <span class="admin-avatar ${isOwner ? 'is-owner' : ''}">${escapeHtml(getInitials(u))}</span>
                                        ${presence.online ? '<span class="online-presence-dot"></span>' : ''}
                                    </div>
                                    <div>
                                        <div class="admin-user-name-line">
                                            <strong>${escapeHtml(u.display_name || u.username)}</strong>
                                            ${roleBadge}
                                        </div>
                                        <div class="admin-user-handle">@${escapeHtml(u.username)} · ${escapeHtml(presence.label)}</div>
                                    </div>
                                </div>
                                ${buildMiniSparklineHtml(u)}
                            </div>
                            <div class="admin-mobile-metrics">
                                <div class="admin-mobile-metric">
                                    <strong style="color:var(--primary);">${formatDurationShort(act.today_seconds || 0)}</strong>
                                    <span>Hôm nay</span>
                                </div>
                                <div class="admin-mobile-metric">
                                    <strong>${formatDurationShort(act.total_7d_seconds || 0)}</strong>
                                    <span>7 ngày qua</span>
                                </div>
                                <div class="admin-mobile-metric">
                                    <strong>${(st.words || 0).toLocaleString('vi-VN')}</strong>
                                    <span>Từ vựng</span>
                                </div>
                            </div>
                            <div class="star-row-top" style="flex-wrap:wrap;">
                                <span class="mini-star-tag s-red">Đỏ: ${st.red || 0}</span>
                                <span class="mini-star-tag s-blue">Dương: ${st.yellow || 0}</span>
                                <span class="mini-star-tag s-green">Lá: ${st.green || 0}</span>
                                <span class="mini-star-tag" style="background:var(--bg-surface); color:var(--text-muted);">${st.folders || 0} thư mục · ${st.lessons || 0} bài</span>
                            </div>
                            <div class="admin-mobile-actions">
                                <button type="button" class="admin-action-view js-admin-detail" data-uid="${escapeHtml(u.id)}">
                                    <i class="fa-regular fa-eye"></i> Chi tiết
                                </button>
                                <button type="button" class="admin-action-view js-admin-more" data-uid="${escapeHtml(u.id)}">
                                    <i class="fa-solid fa-ellipsis"></i> Thao tác
                                </button>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }

        bindUserRowActions();
    }

    function bindUserRowActions() {
        document.querySelectorAll('.js-select-chart').forEach(btn => {
            btn.addEventListener('click', () => {
                closeRowMenu();
                selectedChartTarget = btn.dataset.uid || 'ALL';
                renderChartUserPills();
                renderMain7DayChart();
                renderUsersList();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        });
        document.querySelectorAll('.js-admin-detail').forEach(btn => {
            btn.addEventListener('click', () => {
                closeRowMenu();
                openUserDetailModal(btn.dataset.uid);
            });
        });
        document.querySelectorAll('.js-admin-more').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                openRowMenu(btn.dataset.uid, btn);
            });
        });
    }

    async function loadAdminOverview() {
        try {
            const data = await window.VocabAPI.adminGetOverview();
            showDashboard();

            const sum = data.summary || {};
            allUsersCache = Array.isArray(data.users) ? data.users : [];
            systemActivity7d = Array.isArray(data.system_activity_7d) ? data.system_activity_7d : [];

            if (kpiUsers) kpiUsers.textContent = (sum.total_users || 0).toLocaleString('vi-VN');
            if (kpiUsersSub) kpiUsersSub.textContent = `${sum.active_today_users || 0} tài khoản học hôm nay`;
            if (kpiTimeToday) kpiTimeToday.textContent = formatDurationShort(sum.total_today_seconds || 0);
            if (kpiTime7d) kpiTime7d.textContent = `Tổng 7 ngày: ${formatDurationShort(sum.total_7d_seconds || 0)}`;
            if (kpiWords) kpiWords.textContent = (sum.total_words || 0).toLocaleString('vi-VN');
            if (kpiStructureSub) {
                kpiStructureSub.textContent = `${sum.total_folders || 0} thư mục · ${sum.total_lessons || 0} bài · ${sum.total_notes || 0} ghi chú`;
            }
            if (kpiBookmarks) kpiBookmarks.textContent = (sum.total_bookmarks || 0).toLocaleString('vi-VN');

            let totalRed = 0, totalBlue = 0, totalGreen = 0;
            allUsersCache.forEach(u => {
                totalRed += (u.stats && u.stats.red) || 0;
                totalBlue += (u.stats && u.stats.yellow) || 0;
                totalGreen += (u.stats && u.stats.green) || 0;
            });
            if (kpiStarBar) {
                const t = totalRed + totalBlue + totalGreen;
                kpiStarBar.innerHTML = t > 0
                    ? `<span class="bento-star-seg seg-red" style="width:${(totalRed / t) * 100}%;"></span>
                       <span class="bento-star-seg seg-blue" style="width:${(totalBlue / t) * 100}%;"></span>
                       <span class="bento-star-seg seg-green" style="width:${(totalGreen / t) * 100}%;"></span>`
                    : '';
                kpiStarBar.title = `Đỏ: ${totalRed} · Xanh dương: ${totalBlue} · Xanh lá: ${totalGreen}`;
            }

            if (storagePill) {
                const isMongo = data.storage === 'mongodb';
                storagePill.innerHTML = `<span class="status-dot"></span> ${isMongo ? 'MongoDB Cloud' : 'Local Multi-User'}`;
            }

            renderChartUserPills();
            renderMain7DayChart();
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
            const act = data.activity || {};
            const days = Array.isArray(act.days) ? act.days : [];
            const folders = Array.isArray(data.folders) ? data.folders : [];

            if (detailTitle) {
                detailTitle.textContent = `${u.display_name || u.username} (@${u.username})`;
            }

            const maxDaySec = Math.max(...days.map(d => Number(d.seconds || 0)), 60);
            const detailChartHtml = days.length > 0 ? `
                <div class="detail-chart-box">
                    <div class="detail-chart-head">
                        <span><i class="fa-solid fa-clock" style="color:var(--primary); margin-right:6px;"></i>Thời gian dùng web 7 ngày gần nhất</span>
                        <span class="account-pill">Hôm nay: ${formatDurationShort(act.today_seconds || 0)} · 7 ngày: ${formatDurationShort(act.total_7d_seconds || 0)}</span>
                    </div>
                    <div class="detail-chart-bars">
                        ${days.map((d, i) => {
                            const s = Number(d.seconds || 0);
                            const pct = s > 0 ? Math.max(10, Math.round((s / maxDaySec) * 100)) : 5;
                            const isToday = i === days.length - 1;
                            const meta = parseVnDateMeta(d.date, isToday);
                            return `
                                <div class="detail-bar-col ${isToday ? 'is-today' : ''}" title="${escapeHtml(meta.dayLabel)} (${meta.shortDate}): ${formatDurationDetailed(s)}">
                                    <span class="detail-bar-num">${formatDurationShort(s)}</span>
                                    <div class="detail-bar-pill" style="height:${pct}%; ${s === 0 ? 'opacity:0.3;' : ''}"></div>
                                    <span class="detail-bar-day">${escapeHtml(meta.shortDate)}</span>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            ` : '';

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
                ${detailChartHtml}
                <div class="detail-stat-strip">
                    <div class="detail-stat-box"><strong>${(st.words || 0).toLocaleString('vi-VN')}</strong><span>Từ vựng</span></div>
                    <div class="detail-stat-box"><strong style="color:var(--star-red);">${st.red || 0}</strong><span>Sao đỏ</span></div>
                    <div class="detail-stat-box"><strong style="color:var(--star-blue);">${st.yellow || 0}</strong><span>Sao dương</span></div>
                    <div class="detail-stat-box"><strong style="color:var(--star-green);">${st.green || 0}</strong><span>Sao xanh lá</span></div>
                </div>
                <div style="font-size:13px; color:var(--text-muted);">
                    Ghi chú: <strong style="color:var(--text-main);">${st.notes || 0}</strong> ·
                    Tạo lúc: <strong style="color:var(--text-main);">${escapeHtml(formatTime(u.created_at))}</strong> ·
                    Hoạt động gần nhất: <strong style="color:var(--text-main);">${escapeHtml(formatTime(u.last_active_at || u.last_login_at))}</strong>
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
            `Bạn có chắc chắn muốn XÓA VĨNH VIỄN tài khoản "@${user.username}" (${user.display_name || user.username}) cùng toàn bộ từ vựng, dấu sao, ghi chú và lịch sử học của họ?`
        );
        if (!ok) return;

        try {
            const res = await window.VocabAPI.adminDeleteUser(uid);
            if (selectedChartTarget === uid) selectedChartTarget = 'ALL';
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
            showToast('Đã làm mới số liệu & biểu đồ 7 ngày.');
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

    if (searchInput) searchInput.addEventListener('input', renderUsersList);

    document.addEventListener('click', (e) => {
        if (rowMenu && !rowMenu.classList.contains('hidden')) {
            if (!rowMenu.contains(e.target) && (!activeMenuAnchor || !activeMenuAnchor.contains(e.target))) {
                closeRowMenu();
            }
        }
    });
    window.addEventListener('scroll', closeRowMenu, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeRowMenu(); });

    ['btn-close-detail', 'btn-close-detail-footer'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', () => modalDetail && modalDetail.classList.add('hidden'));
    });
    if (modalDetail) {
        modalDetail.addEventListener('click', (e) => { if (e.target === modalDetail) modalDetail.classList.add('hidden'); });
    }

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
