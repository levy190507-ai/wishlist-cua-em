import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://afmtmfadphrfnwazgvlo.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFmbXRtZmFkcGhyZm53YXpndmxvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5MTI1NTcsImV4cCI6MjExMjQ4ODU1N30.Z45aZEEkkBZbxDC19R_w4eGDLXf5vpDFO0VtrS_glxc';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let allItems = [];
let currentFilter = 'all';

const form = document.getElementById('wishlistForm');
const tbody = document.getElementById('wishlistBody');
const syncStatus = document.getElementById('syncStatus');
const notifyBanner = document.getElementById('notifyBanner');

async function loadItems() {
    const { data, error } = await supabase
        .from('wishlist')
        .select('*')
        .order('created_at', { ascending: false });

    if (error) {
        syncStatus.textContent = "Lỗi kết nối Supabase (kiểm tra lại bảng wishlist hoặc RLS)";
        syncStatus.style.backgroundColor = "#ffebee";
        syncStatus.style.color = "#c62828";
        console.error(error);
        return;
    }

    allItems = data || [];
    sortAndRender();
    syncStatus.textContent = "Đã đồng bộ trực tuyến";
    syncStatus.style.backgroundColor = "#e8f5e9";
    syncStatus.style.color = "#2e7d32";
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

supabase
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

form.addEventListener('submit', async (e) => {
    e.preventDefault();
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
        alert("Không thêm được món đồ: " + error.message);
        return;
    }

    form.reset();
    loadItems();
});

window.togglePurchased = async (id, currentStatus) => {
    await supabase.from('wishlist').update({ purchased: !currentStatus }).eq('id', id);
    loadItems();
};

window.changePriority = async (id, newPriority) => {
    await supabase.from('wishlist').update({ priority: newPriority }).eq('id', id);
    loadItems();
};

window.deleteItem = async (id) => {
    if (confirm("Bạn có chắc muốn xóa món này khỏi danh sách không?")) {
        await supabase.from('wishlist').delete().eq('id', id);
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
                <select class="priority-select" onchange="changePriority(${item.id}, this.value)">
                    <option value="high" ${item.priority === 'high' ? 'selected' : ''}>Rất cần / Cực thích</option>
                    <option value="med" ${item.priority === 'med' ? 'selected' : ''}>Thích vừa vừa</option>
                    <option value="low" ${item.priority === 'low' ? 'selected' : ''}>Mua sau cũng được</option>
                </select>
            </td>
            <td style="text-align: center;">
                <input type="checkbox" class="checkbox-status" 
                    ${item.purchased ? 'checked' : ''} 
                    onchange="togglePurchased(${item.id}, ${item.purchased})">
            </td>
            <td style="text-align: center;">
                <button class="btn-delete" onclick="deleteItem(${item.id})" title="Xóa">✕</button>
            </td>
        </tr>
    `).join('');
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

loadItems();