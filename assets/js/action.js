const API_BASE = getApiBase();

let logs = [];
let totalAvailable = 0;
let isLoading = false;

function fmtTimeVN(iso) {
  if (!iso) return "";
  const d = new Date(String(iso).replace(" ", "T"));
  const parts = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  })
    .formatToParts(d)
    .reduce((acc, part) => {
      acc[part.type] = part.value;
      return acc;
    }, {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

const tbody = document.getElementById("tbody");
const countEl = document.getElementById("count");
const pageInfo = document.getElementById("pageInfo");
const prevBtn = document.getElementById("prev");
const nextBtn = document.getElementById("next");
const pageSizeSel = document.getElementById("pageSize");
let currentPage = 1;
let pageSize = parseInt(pageSizeSel?.value, 10) || 10;

function withinRange(tsISO, mode) {
  const target = new Date(String(tsISO).replace(" ", "T")).getTime();
  const now = Date.now();
  if (mode === "today") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return target >= start.getTime();
  }
  if (mode === "7d") {
    return target >= now - 7 * 24 * 3600 * 1000;
  }
  return true;
}

function computeKPI(rows, device) {
  const filtered = rows.filter((row) => row.device === device);
  const on = filtered.filter((row) => row.val === "ON").length;
  const off = filtered.filter((row) => row.val === "OFF").length;
  const ok = filtered.filter((row) => row.status === "ok").length;
  const pending = filtered.filter((row) => row.status === "pending").length;
  return { on, off, ok, pending };
}

function updateKPIs(rows) {
  const mapping = [
    ["d1", "den1"],
    ["d2", "den2"],
    ["d3", "den3"]
  ];
  for (const [prefix, dev] of mapping) {
    const stats = computeKPI(rows, dev);
    const onEl = document.getElementById(`${prefix}On`);
    const offEl = document.getElementById(`${prefix}Off`);
    if (onEl) onEl.textContent = `ON: ${stats.on}`;
    if (offEl) offEl.textContent = `OFF: ${stats.off}`;
  }
}

function deviceMeta(raw) {
  const upper = String(raw || "").toUpperCase();
  if (upper.includes("LED")) return { id: "den1", label: "Den" };
  if (upper.includes("FAN")) return { id: "den2", label: "Quat" };
  if (upper.includes("AIR") || upper.includes("CONDITIONER"))
    return { id: "den3", label: "Dieu hoa" };
  return { id: upper.toLowerCase() || "unknown", label: raw || "Unknown" };
}

function mapApiItem(item) {
  const meta = deviceMeta(item.device);
  return {
    ts: item.createdAt,
    id: `ACT-${item.id}`,
    device: meta.id,
    deviceLabel: meta.label,
    act: "SET",
    val: String(item.action || "").toUpperCase(),
    note: item.note || "",
    status: "ok",
    origin: "backend",
    displayTime: fmtTimeVN(item.createdAt)
  };
}

function renderLoading() {
  tbody.innerHTML =
    '<tr><td colspan="7" style="text-align:center;padding:20px">Dang tai du lieu...</td></tr>';
  if (countEl) countEl.textContent = "Dang tai...";
  if (pageInfo) pageInfo.textContent = "Dang tai...";
  if (prevBtn) prevBtn.disabled = true;
  if (nextBtn) nextBtn.disabled = true;
}

function renderEmpty() {
  tbody.innerHTML =
    '<tr><td colspan="7" style="text-align:center;padding:20px">Khong co du lieu</td></tr>';
}

function apply() {
  if (isLoading) {
    renderLoading();
    return;
  }

  const dev = document.getElementById("dev").value;
  const time = document.getElementById("time").value;
  const stateEl = document.getElementById("state");
  const state = stateEl ? stateEl.value : "all";
  const rawInput = document.getElementById("q").value.trim();
  const normalizedInput = rawInput.replace("T", " ").replace(/\s+/g, " ").trim();
  const searchLower = normalizedInput.toLowerCase();

  const absolutePattern = /^\d{4}-\d{2}-\d{2}(?: \d{2}(?::\d{2}(?::\d{2})?)?)?$/;
  const timeOnlyPattern = /^\d{1,2}:\d{2}(?::\d{2})?$/;
  let timeMatcher = null;
  if (absolutePattern.test(normalizedInput)) {
    const target = normalizedInput;
    const len = target.length;
    timeMatcher = (formatted) => {
      if (len === 19) return formatted === target;
      if (len === 10) return formatted.startsWith(`${target} `);
      return formatted.startsWith(target);
    };
  } else if (timeOnlyPattern.test(normalizedInput)) {
    const target = normalizedInput;
    timeMatcher = (formatted) => formatted.includes(target);
  }

  let rows = [...logs].sort(
    (a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime()
  );
  const rowsInTime = rows.filter((row) => withinRange(row.ts, time));
  updateKPIs(rowsInTime);
  rows = rowsInTime;

  if (dev !== "all") rows = rows.filter((row) => row.device === dev);

  if (state !== "all") {
    const targetState = state === "on" ? "ON" : "OFF";
    rows = rows.filter((row) => String(row.val).toUpperCase() === targetState);
  }

  if (normalizedInput) {
    rows = rows.filter((row) => {
      const id = (row.id || "").toLowerCase();
      const note = (row.note || "").toLowerCase();
      const device = (row.device || "").toLowerCase();
      const deviceLabel = (row.deviceLabel || "").toLowerCase();
      const displayTime = row.displayTime || (row.displayTime = fmtTimeVN(row.ts));
      return (
        id.includes(searchLower) ||
        note.includes(searchLower) ||
        device.includes(searchLower) ||
        deviceLabel.includes(searchLower) ||
        (timeMatcher ? timeMatcher(displayTime) : false)
      );
    });
  }

  const total = rows.length;
  if (countEl) countEl.textContent = `${total} ban ghi`;

  const pages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  if (currentPage > pages) currentPage = pages;
  const start = (currentPage - 1) * pageSize;
  const pageRows = rows.slice(start, start + pageSize);

  if (pageRows.length === 0) {
    renderEmpty();
  } else {
    tbody.innerHTML = pageRows
      .map(
        (row) => `
      <tr>
        <td>${row.displayTime || fmtTimeVN(row.ts)}</td>
        <td>${row.id}</td>
        <td>${row.deviceLabel || row.device}</td>
        <td>${row.act}</td>
        <td>${row.val}</td>
        <td>${row.origin || "-"}</td>
        <td>${row.note || "-"}</td>
      </tr>
    `
      )
      .join("");
  }

  const pageLabel = `Trang ${currentPage}/${pages}`;
  if (pageInfo) {
    pageInfo.textContent = totalAvailable
      ? `${pageLabel} (tong ${totalAvailable})`
      : pageLabel;
  }
  if (prevBtn) prevBtn.disabled = currentPage <= 1;
  if (nextBtn) nextBtn.disabled = currentPage >= pages;
}

async function loadFromApi() {
  isLoading = true;
  apply();
  try {
    const aggregated = [];
    const pageSizeApi = 100;
    let page = 1;
    let reportedTotal = null;

    while (true) {
      const url = new URL(`${API_BASE}/table/action`);
      url.searchParams.set("page", page);
      url.searchParams.set("pageSize", pageSizeApi);
      url.searchParams.set("order", "desc");

      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const items = Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data)
        ? data
        : [];

      aggregated.push(...items);
      if (typeof data.total === "number") {
        reportedTotal = data.total;
      }

      if (
        (reportedTotal !== null && aggregated.length >= reportedTotal) ||
        items.length < pageSizeApi
      ) {
        break;
      }
      page += 1;
    }

    logs = aggregated.map(mapApiItem);
    totalAvailable = reportedTotal ?? logs.length;
    currentPage = 1;
  } catch (error) {
    console.warn("Load API failed:", error);
    if (countEl)
      countEl.textContent =
        "Khong the tai du lieu (API loi hoac khong the truy cap)";
    renderEmpty();
  } finally {
    isLoading = false;
    apply();
  }
}

["dev", "time", "state"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("change", () => {
      currentPage = 1;
      apply();
    });
  }
});

const searchBtn = document.getElementById("btnSearch");
if (searchBtn) {
  searchBtn.addEventListener("click", () => {
    currentPage = 1;
    apply();
  });
}

const searchInput = document.getElementById("q");
if (searchInput) {
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      currentPage = 1;
      apply();
    }
  });
}

if (prevBtn) {
  prevBtn.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      apply();
    }
  });
}

if (nextBtn) {
  nextBtn.addEventListener("click", () => {
    currentPage += 1;
    apply();
  });
}

if (pageSizeSel) {
  pageSizeSel.addEventListener("change", (event) => {
    pageSize = parseInt(event.target.value, 10) || 10;
    currentPage = 1;
    apply();
  });
}

loadFromApi();
