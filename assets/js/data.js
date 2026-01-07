// ===== API CONFIG =====
const API_BASE = new URLSearchParams(location.search).get("api") || "http://localhost:3000";
const SERVER_TZ = "Asia/Ho_Chi_Minh";
const tzFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: SERVER_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false
});
const $ = (selector) => document.querySelector(selector);

// ===== Elements & state =====
const tbody = $("#tbody");
const countEl = $("#count");
const pageInfo = $("#pageInfo");
let items = [];
let total = 0;
let currentPage = 1;
let pageSize = parseInt($("#pageSize")?.value, 10) || 10;

function withDisplayTime(list) {
  return list.map((it) => ({
    ...it,
    _displayTime: showServerTime(it.createdAt)
  }));
}

function matchesQuery(it, normalizedQuery) {
  if (!normalizedQuery) return true;
  
  // Nếu query là số nguyên, tìm kiếm chính xác theo ID
  if (/^\d+$/.test(normalizedQuery)) {
    return String(it.id).trim() === normalizedQuery.trim();
  }
  
  // Nếu là số (có thể có dấu chấm), so sánh chính xác trên các trường số
  if (/^\d+(\.\d+)?$/.test(normalizedQuery)) {
    const numQuery = Number(normalizedQuery);
    if (Number.isFinite(numQuery)) {
      const numericFields = [
        Number(it.temperature),
        Number(it.humidity),
        Number(it.light),
        Number(it.dust),
        Number(it.co2),
        Number(it.rain)
      ];
      if (numericFields.some(val => Number.isFinite(val) && val === numQuery)) {
        return true;
      }
    }
  }
  
  // Tìm kiếm trong tất cả các trường (text search)
  const fields = [
    String(it.id),
    String(it.temperature || ''),
    String(it.humidity || ''),
    String(it.light || ''),
    String(it.dust || ''),
    String(it.co2 || ''),
    String(it.rain || ''),
    String(it.warning || ''),
    it._displayTime || '',
    String(it.createdAt || '')
  ];
  
  return fields.some((value) => {
    if (!value) return false;
    return value.toLowerCase().includes(normalizedQuery.toLowerCase());
  });
}

function showServerTime(value) {
  if (value == null) return "";
  const raw = String(value);
  const date = new Date(raw);
  if (!Number.isNaN(date.getTime())) {
    const parts = tzFormatter.formatToParts(date).reduce((acc, part) => {
      acc[part.type] = part.value;
      return acc;
    }, {});
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
  }
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(raw)) {
    return raw.replace("T", " ");
  }
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (match) return `${match[1]} ${match[2]}`;
  return raw;
}

function createTimeMatcher(raw) {
  if (!raw) return null;
  // Không xử lý time matcher cho số nguyên (ID)
  if (/^\d+$/.test(raw)) return null;
  
  const absolutePattern = /^\d{4}-\d{2}-\d{2}(?: \d{2}(?::\d{2}(?::\d{2})?)?)?$/;
  const timeOnlyPattern = /^\d{1,2}:\d{2}(?::\d{2})?$/;

  if (absolutePattern.test(raw)) {
    const len = raw.length;
    return (formatted) => {
      if (len === 19) return formatted === raw;
      if (len === 10) return formatted.startsWith(`${raw} `);
      return formatted.startsWith(raw);
    };
  }
  if (timeOnlyPattern.test(raw)) {
    return (formatted) => formatted.includes(raw);
  }
  return null;
}

async function fetchAllData(sortBy, order) {
  const perPage = 100;
  const buildUrl = (page) => {
    const url = new URL(`${API_BASE}/table/data`);
    url.searchParams.set("page", String(page));
    url.searchParams.set("pageSize", String(perPage));
    url.searchParams.set("sortBy", sortBy);
    url.searchParams.set("order", order);
    url.searchParams.set("tz", SERVER_TZ);
    return url;
  };

  const firstRes = await fetch(buildUrl(1).toString());
  if (!firstRes.ok) throw new Error(`HTTP ${firstRes.status}`);
  const firstJson = await firstRes.json();
  let aggregated = Array.isArray(firstJson.items) ? firstJson.items : [];
  const totalServer = Number(firstJson.total ?? aggregated.length ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalServer / perPage));

  if (totalPages > 1) {
    for (let page = 2; page <= totalPages; page++) {
      const res = await fetch(buildUrl(page).toString());
      if (!res.ok) break;
      const json = await res.json();
      const arr = Array.isArray(json.items) ? json.items : [];
      if (arr.length === 0) break;
      aggregated = aggregated.concat(arr);
      if (aggregated.length >= totalServer) break;
    }
  }

  return { all: aggregated, totalServer };
}

function render() {
  if (!tbody) return;
  tbody.innerHTML = items
    .map(
      (it) => `
    <tr>
      <td class="id">${it.id}</td>
      <td>${Number.isFinite(Number(it.temperature)) ? Number(it.temperature).toFixed(1) : ""}</td>
      <td>${Number.isFinite(Number(it.humidity)) ? Number(it.humidity).toFixed(0) : ""}</td>
      <td>${Number.isFinite(Number(it.light)) ? Number(it.light) : ""}</td>
      <td>${Number.isFinite(Number(it.dust)) ? Number(it.dust).toFixed(0) : ""}</td>
      <td>${Number.isFinite(Number(it.co2)) ? Number(it.co2).toFixed(0) : ""}</td>
      <td>${Number.isFinite(Number(it.rain)) ? Number(it.rain).toFixed(0) : ""}</td>
      <td>${typeof it.warning === "boolean" ? (it.warning ? "CẢNH BÁO" : "An toàn") : (it.warning ?? "")}</td>
      <td>${it._displayTime || showServerTime(it.createdAt)}</td>
    </tr>
  `
    )
    .join("");

  const pages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  if (pageInfo) pageInfo.textContent = `Trang ${currentPage}/${pages}`;
  const prevBtn = $("#prev");
  const nextBtn = $("#next");
  if (prevBtn) prevBtn.disabled = currentPage <= 1;
  if (nextBtn) nextBtn.disabled = currentPage >= pages;
  if (countEl) countEl.textContent = total;
}

async function fetchPage() {
  const sortBy = $("#sortBy").value;
  const order = $("#order").value;
  const rawQuery = $("#q").value.trim();
  const query = rawQuery.replace("T", " ").replace(/\s+/g, " ").trim();
  const timeMatcher = createTimeMatcher(query);

  // Nếu là tìm kiếm theo ID (chỉ số), luôn fetch toàn bộ dữ liệu
  if (query && /^\d+$/.test(query)) {
    try {
      const { all } = await fetchAllData(sortBy, order);
      const expanded = withDisplayTime(all);
      const filtered = expanded.filter((it) => matchesQuery(it, query));
      total = filtered.length;
      const start = (currentPage - 1) * pageSize;
      items = filtered.slice(start, start + pageSize);
      render();
      return;
    } catch (err) {
      console.error("Error fetching all data:", err);
      return;
    }
  }

  if (timeMatcher) {
    const { all } = await fetchAllData(sortBy, order);
    const expanded = withDisplayTime(all);
    const filtered = expanded.filter((it) => timeMatcher(it._displayTime));
    total = filtered.length;
    const start = (currentPage - 1) * pageSize;
    items = filtered.slice(start, start + pageSize);
    render();
    return;
  }

  if (query) {
    const { all } = await fetchAllData(sortBy, order);
    const expanded = withDisplayTime(all);
    const normalized = query.toLowerCase();
    const filtered = expanded.filter((it) => matchesQuery(it, normalized));
    total = filtered.length;
    const start = (currentPage - 1) * pageSize;
    items = filtered.slice(start, start + pageSize);
    render();
    return;
  }

  const url = new URL(`${API_BASE}/table/data`);
  url.searchParams.set("page", String(currentPage));
  url.searchParams.set("pageSize", String(pageSize));
  url.searchParams.set("sortBy", sortBy);
  url.searchParams.set("order", order);
  url.searchParams.set("tz", SERVER_TZ);
  if (query) url.searchParams.set("q", query);

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const serverItems = Array.isArray(json.items) ? json.items : [];
  items = withDisplayTime(serverItems);
  total = Number(json.total || 0);
  render();
}

$("#btnSearch").addEventListener("click", () => {
  currentPage = 1;
  fetchPage().catch(console.warn);
});

$("#q").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    currentPage = 1;
    fetchPage().catch(console.warn);
  }
});

$("#sortBy").addEventListener("change", () => {
  currentPage = 1;
  fetchPage().catch(console.warn);
});

$("#order").addEventListener("change", () => {
  currentPage = 1;
  fetchPage().catch(console.warn);
});

$("#pageSize").addEventListener("change", (event) => {
  pageSize = parseInt(event.target.value, 10) || 10;
  currentPage = 1;
  fetchPage().catch(console.warn);
});

$("#prev").addEventListener("click", () => {
  if (currentPage > 1) {
    currentPage -= 1;
    fetchPage().catch(console.warn);
  }
});

$("#next").addEventListener("click", () => {
  currentPage += 1;
  fetchPage().catch(console.warn);
});

fetchPage().catch(console.warn);
