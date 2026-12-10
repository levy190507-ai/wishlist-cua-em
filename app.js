import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://afmtmfadphrfnwazgvlo.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmbXRtZmFkcGhyZm53YXpndmxvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5MTI1NTcsImV4cCI6MjExMjQ4ODU1N30.Z45aZEEkkBZbxDC19R_w4eGDLXf5vpDFO0VtrS_glxc';
const INTERNAL_EMAIL_DOMAIN = 'wishlist.local';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let allItems = [];
let currentFilter = 'all';
let authMode = 'login';
let currentUser = null;
let isAdmin = false;
let realtimeChannel = null;

const authSection = document.getElementById('authSection');
const appSection = document.getElementById('appSection');
const authForm = document.getElementById('authForm');
const authMessage = document.getElementById('authMessage');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const tabLogin = document.getElementById('tabLogin');
const tabRegister = document.getElementById('tabRegister');

const userEmailDisplay = document.getElementById('userEmailDisplay');
const userRoleBadge = document.getElementById('userRoleBadge');
const permissionHint = document.getElementById('permissionHint');

const form = document.getElementById('wishlistForm');
const tbody = document.getElementById('wishlistBody');
const syncStatus = document.getElementById('syncStatus');
const notifyBanner = document.getElementById('notifyBanner');

const editModal = document.getElementById('editModal');
const editForm = document.getElementById('editForm');

function toInternalEmail(usernameInput) {
    const clean = usernameInput.trim().toLowerCase();
    if (clean.includes('@')) return clean;
    return `${clean}@${INTERNAL_EMAIL_DOMAIN}`;
}

function formatDisplayName(user, profileUsername) {
    if (profileUsername) return profileUsername;
    if (user?.user_metadata?.username) return user.user_metadata.username;
    const email = user?.email || '';
    return email.endsWith(`@${INTERNAL_EMAIL_DOMAIN}`) ? email.split('@')[0] : email;
}

window.switchAuthMode = (mode) => {
    authMode = mode;
    authMessage.textContent = '';
    if (mode === 'login') {
        tabLogin.classList.add('active');
        tabRegister.classList.remove('active');
        authSubmitBtn.textContent = 'Đăng nhập';
    } else {
        tabRegister.classList.add('active');
        tabLogin.classList.remove('active');
        authSubmitBtn.textContent = 'Tạo tài khoản';
    }
};

authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawUsername = document.getElementById('authUsername').value.trim();
    const password = document.getElementById('authPassword').value;

    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(rawUsername) && !rawUsername.includes('@')) {
        authMessage.style.color = '#e74c3c';
        authMessage.textContent = 'Tên đăng nhập dài 3-30 ký tự (chữ không dấu, số, ., _, -).';
        return;
    }

    const email = toInternalEmail(rawUsername);
    const cleanUsername = rawUsername.includes('@') ? rawUsername.split('@')[0] : rawUsername.toLowerCase();

    authMessage.textContent = 'Đang xử lý...';
    authMessage.style.color = '#555';

    if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
            authMessage.style.color = '#e74c3c';
            authMessage.textContent = 'Sai tên đăng nhập hoặc mật khẩu.';
            return;
        }
        authForm.reset();
        authMessage.textContent = '';
    } else {
        const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
                data: { username: cleanUsername }
            }
        });
        if (error) {
            authMessage.style.color = '#e74c3c';
            authMessage.textContent = 'Không tạo được tài khoản (tên có thể đã tồn tại): ' + error.message;
            return;
        }
        if (data.session) {
            authForm.reset();
            authMessage.textContent = '';
        } else {
            const { error: loginErr } = await supabase.auth.signInWithPassword({ email, password });
            if (!loginErr) {
                authForm.reset();
                authMessage.textContent = '';
            } else {
                authMessage.style.color = '#2e7d32';
                authMessage.textContent = 'Tạo tài khoản thành công! Bấm sang tab Đăng nhập để vào.';
            }
        }
    }
});

window.handleLogout = async () => {
    await supabase.auth.signOut();
};

async function fetchUserProfile(userId) {
    const { data, error } = await supabase
        .from('user_roles')
        .select('role, username')
        .eq('user_id', userId)
        .maybeSingle();

    if (error || !data) return { role: 'user', username: null };
    return data;
}

async function applySession(session) {
    if (!session || !session.user) {
        currentUser = null;
        isAdmin = false;
        authSection.style.display = 'block';
        appSection.style.display = 'none';
        syncStatus.textContent = 'Vui lòng đăng nhập để sử dụng';
        syncStatus.style.backgroundColor = '#fff0f3';
        syncStatus.style.color = '#ff477e';
        if (realtimeChannel) {
            supabase.removeChannel(realtimeChannel);
            realtimeChannel = null;
        }
        return;
    }

    currentUser = session.user;
    const profile = await fetchUserProfile(currentUser.id);
    isAdmin = profile.role === 'admin';

    authSection.style.display = 'none';
    appSection.style.display = 'block';
    userEmailDisplay.textContent = `Xin chào, ${formatDisplayName(currentUser, profile.username)}`;

    if (isAdmin) {
        userRoleBadge.textContent = 'Quản trị viên (Admin)';
        userRoleBadge.classList.add('admin');
        permissionHint.textContent = 'Admin: Toàn quyền thêm, sửa, xóa dữ liệu';
    } else {
        userRoleBadge.textContent = 'Thành viên';
        userRoleBadge.classList.remove('admin');
        permissionHint.textContent = 'Thành viên: Xem & thêm món mới';
    }

    setupRealtime();
    await loadItems();
}

function setupRealtime() {
    if (realtimeChannel) return;
    realtimeChannel = supabase
        .channel('wishlist-realtime')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'wishlist' }, (payload) => {
            showNewItemAlert(payload.new.name);
            loadItems();
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'wishlist' }, () => {
            loadItems();
        })
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'wishlist' }, () => {
            loadItems();
        })
        .subscribe();
}

async function loadItems() {
    const { data, error } = await supabase
        .from('wishlist')
        .select('*')
        .order('created_at', { ascending: false });

    if (error) {
        syncStatus.textContent = 'Lỗi tải dữ liệu từ Supabase';
        syncStatus.style.backgroundColor = '#ffebee';
        syncStatus.style.color = '#c62828';
        return;
    }

    allItems = data || [];
    sortAndRender();
    syncStatus.textContent = 'Đã đồng bộ trực tuyến';
    syncStatus.style.backgroundColor = '#e8f5e9';
    syncStatus.style.color = '#2e7d32';
}

function sortAndRender() {
    allItems.sort((a, b) => {
        if (a.purchased !== b.purchased) return a.purchased ? 1 : -1;
        return new Date(b.created_at) - new Date(a.created_at);
    });
    updateCounts();
    renderTable();
}

function showNewItemAlert(itemName) {
    const timeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    notifyBanner.textContent = `Cập nhật mới lúc ${timeStr}: "${itemName}" vừa được thêm vào danh sách!`;
    notifyBanner.style.display = 'block';
    document.title = `(1) Mới: ${itemName} - Wishlist`;
}

form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentUser) return;

    const name = document.getElementById('itemName').value.trim();
    let link = document.getElementById('itemLink').value.trim();
    const priority = document.getElementById('itemPriority').value;

    if (!name) return;
    if (link && !link.startsWith('http://') && !link.startsWith('https://')) {
        link = 'https://' + link;
    }

    const { error } = await supabase.from('wishlist').insert([
        { name: name, link: link, priority: priority, purchased: false }
    ]);

    if (error) {
        alert('Không thêm được món đồ: ' + error.message);
        return;
    }

    form.reset();
    loadItems();
});

window.togglePurchased = async (id, currentStatus) => {
    if (!isAdmin) return;
    const { error } = await supabase.from('wishlist').update({ purchased: !currentStatus }).eq('id', id);
    if (error) alert('Không cập nhật được: ' + error.message);
    loadItems();
};

window.changePriority = async (id, newPriority) => {
    if (!isAdmin) return;
    const { error } = await supabase.from('wishlist').update({ priority: newPriority }).eq('id', id);
    if (error) alert('Không cập nhật được: ' + error.message);
    loadItems();
};

window.openEditModal = (id) => {
    if (!isAdmin) return;
    const item = allItems.find(i => i.id === id);
    if (!item) return;

    document.getElementById('editItemId').value = item.id;
    document.getElementById('editItemName').value = item.name;
    document.getElementById('editItemLink').value = item.link || '';
    document.getElementById('editItemPriority').value = item.priority || 'med';
    document.getElementById('editItemPurchased').checked = Boolean(item.purchased);
    editModal.style.display = 'flex';
};

window.closeEditModal = () => {
    editModal.style.display = 'none';
};

editForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isAdmin) return;

    const id = Number(document.getElementById('editItemId').value);
    const name = document.getElementById('editItemName').value.trim();
    let link = document.getElementById('editItemLink').value.trim();
    const priority = document.getElementById('editItemPriority').value;
    const purchased = document.getElementById('editItemPurchased').checked;

    if (!name) return;
    if (link && !link.startsWith('http://') && !link.startsWith('https://')) {
        link = 'https://' + link;
    }

    const { error } = await supabase
        .from('wishlist')
        .update({ name, link, priority, purchased })
        .eq('id', id);

    if (error) {
        alert('Lỗi lưu chỉnh sửa: ' + error.message);
        return;
    }

    closeEditModal();
    loadItems();
});

window.deleteItem = async (id) => {
    if (!isAdmin) return;
    if (confirm('Bạn có chắc muốn xóa món này khỏi danh sách không?')) {
        const { error } = await supabase.from('wishlist').delete().eq('id', id);
        if (error) alert('Không xóa được: ' + error.message);
        loadItems();
    }
};

window.setFilter = (filterType, btnElement) => {
    currentFilter = filterType;
    document.querySelectorAll('.filter-buttons button').forEach(btn => btn.classList.remove('active'));
    btnElement.classList.add('active');
    renderTable();
};

function updateCounts() {
    const total = allItems.length;
    const purchased = allItems.filter(i => i.purchased).length;
    const unpurchased = total - purchased;

    document.getElementById('countAll').textContent = total;
    document.getElementById('countPurchased').textContent = purchased;
    document.getElementById('countUnpurchased').textContent = unpurchased;
}

function renderTable() {
    const filtered = allItems.filter(item => {
        if (currentFilter === 'purchased') return item.purchased;
        if (currentFilter === 'unpurchased') return !item.purchased;
        return true;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Chưa có món đồ nào trong mục này.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((item, index) => `
        <tr class="${item.purchased ? 'purchased' : ''}">
            <td><strong>${index + 1}</strong></td>
            <td class="item-name">${escapeHtml(item.name)}</td>
            <td>
                ${item.link
                    ? `<a href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer" class="btn-link">Mở link mua ↗</a>`
                    : '<span style="color:#aaa; font-size:0.85rem;">Không có link</span>'}
            </td>
            <td>
                <select class="priority-select" ${isAdmin ? '' : 'disabled'} onchange="changePriority(${item.id}, this.value)">
                    <option value="high" ${item.priority === 'high' ? 'selected' : ''}>Rất cần / Cực thích</option>
                    <option value="med" ${item.priority === 'med' ? 'selected' : ''}>Thích vừa vừa</option>
                    <option value="low" ${item.priority === 'low' ? 'selected' : ''}>Mua sau cũng được</option>
                </select>
            </td>
            <td style="text-align: center;">
                <input type="checkbox" class="checkbox-status"
                    ${item.purchased ? 'checked' : ''}
                    ${isAdmin ? '' : 'disabled'}
                    onchange="togglePurchased(${item.id}, ${item.purchased})">
            </td>
            <td style="text-align: center;">
                ${isAdmin
                    ? `<div class="action-group">
                        <button type="button" class="btn-edit" onclick="openEditModal(${item.id})">Sửa</button>
                        <button type="button" class="btn-delete" onclick="deleteItem(${item.id})" title="Xóa">✕</button>
                       </div>`
                    : '<span style="color:#bbb; font-size:0.82rem;">Chỉ Admin</span>'}
            </td>
        </tr>
    `).join('');
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

supabase.auth.onAuthStateChange((_event, session) => {
    applySession(session);
});

supabase.auth.getSession().then(({ data: { session } }) => {
    applySession(session);
});