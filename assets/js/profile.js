// Nếu trang home.html có lưu timestamp vào localStorage thì hiển thị ở đây
    const last = localStorage.getItem('esp32_last_seen');
    if (last) document.getElementById('lastOnline').textContent = new Date(Number(last)).toLocaleString();