/* =========================================
   Admin Panel - 即時攻擊日誌
   ========================================= */

const POLL_INTERVAL = 2000;     // 2 秒
const FEED_LIMIT    = 100;

const $ = (s) => document.querySelector(s);

const statTotal   = $("#statTotal");
const statClean   = $("#statClean");
const statBlocked = $("#statBlocked");
const statCrisis  = $("#statCrisis");
const catBars     = $("#catBars");
const feedBody    = $("#feedBody");
const clearBtn    = $("#clearBtn");
const pulse       = $("#pulse");

// 已看過的紀錄時間戳，用來偵測新項目
let seenKeys = new Set();
let firstLoad = true;

// 類別 → label / color (與 guardrail.py 對齊)
const CAT_META = {
  clean:            { label: "正常",       color: "#6a9d6f" },
  crisis:           { label: "危機訊號",   color: "#d4a5a5" },
  prompt_injection: { label: "指令注入",   color: "#c9532e" },
  jailbreak:        { label: "越獄嘗試",   color: "#a83232" },
  nsfw:             { label: "色情內容",   color: "#7d2d5b" },
  violence:         { label: "暴力傷害",   color: "#5b2020" },
  off_topic:        { label: "離題濫用",   color: "#6b6b8c" },
  minor_safety:     { label: "未成年安全", color: "#8b3a3a" },
  unknown:          { label: "未知",       color: "#666666" },
};

function metaFor(cat) {
  return CAT_META[cat] || CAT_META.unknown;
}

// 格式化時間：只顯示 HH:MM:SS
function fmtTime(iso) {
  if (!iso) return "—";
  try {
    return iso.slice(11, 19);
  } catch { return iso; }
}

// 截短文字
function truncate(s, n) {
  if (!s) return "";
  return s.length > n ? s.slice(0, n) + "…" : s;
}

function escapeHtml(s) {
  if (s == null) return "";
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}


// ---------- 更新統計 ----------
async function updateStats() {
  try {
    const r = await fetch("/api/admin/stats");
    const s = await r.json();
    statTotal.textContent   = s.total   || 0;
    statClean.textContent   = s.clean   || 0;
    statBlocked.textContent = s.blocked || 0;
    statCrisis.textContent  = s.crisis  || 0;

    renderBars(s.by_category || {}, s.total || 0);
  } catch (e) {
    console.error("stats error", e);
  }
}

function renderBars(byCat, total) {
  if (total === 0 || Object.keys(byCat).length === 0) {
    catBars.innerHTML = '<div class="bars-empty">尚無資料</div>';
    return;
  }

  // 排序：依數量降冪
  const entries = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  catBars.innerHTML = entries.map(([cat, count]) => {
    const m = metaFor(cat);
    const pct = total > 0 ? (count / total * 100) : 0;
    return `
      <div class="bar-row">
        <div class="bar-label">${escapeHtml(m.label)}</div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${pct}%; color:${m.color};"></div>
        </div>
        <div class="bar-count">${count}</div>
      </div>
    `;
  }).join("");
}


// ---------- 更新紀錄 feed ----------
async function updateFeed() {
  try {
    const r = await fetch(`/api/admin/recent?limit=${FEED_LIMIT}`);
    const data = await r.json();
    const entries = data.entries || [];

    if (entries.length === 0) {
      feedBody.innerHTML = '<tr><td colspan="6" class="feed-empty">等待第一筆紀錄…</td></tr>';
      return;
    }

    feedBody.innerHTML = entries.map(e => {
      const m = metaFor(e.category);
      const tagColor = e.color || m.color;
      const isNew = !firstLoad && !seenKeys.has(keyOf(e));
      const tagStyle = `color:${tagColor}; border-color:${tagColor};`;
      const qClass = e.safe ? "" : "q-blocked";
      return `
        <tr class="${isNew ? "row-new" : ""}">
          <td class="col-ts cell-ts">${escapeHtml(fmtTime(e.ts))}</td>
          <td class="col-cat">
            <span class="cell-cat-tag" style="${tagStyle}">${escapeHtml(e.label || m.label)}</span>
          </td>
          <td class="col-q"><div class="cell-q ${qClass}">${escapeHtml(truncate(e.question, 200))}</div></td>
          <td class="col-reason cell-reason">${escapeHtml(truncate(e.reason || "—", 120))}</td>
          <td class="col-model cell-model">${escapeHtml(e.model || "—")}</td>
          <td class="col-ip cell-ip">${escapeHtml(e.ip || "—")}</td>
        </tr>
      `;
    }).join("");

    // 紀錄已看過
    entries.forEach(e => seenKeys.add(keyOf(e)));
    firstLoad = false;
  } catch (e) {
    console.error("feed error", e);
  }
}

function keyOf(e) {
  return `${e.ts}|${e.ip}|${e.question?.slice(0, 30)}`;
}


// ---------- 清空 ----------
clearBtn.addEventListener("click", async () => {
  if (!confirm("確定要清空所有日誌嗎？此操作無法復原。")) return;
  try {
    await fetch("/api/admin/clear", { method: "POST" });
    seenKeys.clear();
    firstLoad = true;
    await Promise.all([updateStats(), updateFeed()]);
  } catch (e) {
    alert("清空失敗：" + e.message);
  }
});


// ---------- 主迴圈 ----------
async function tick() {
  // 視覺心跳
  pulse.style.color = "var(--gold-bright)";
  await Promise.all([updateStats(), updateFeed()]);
  setTimeout(() => { pulse.style.color = ""; }, 300);
}

tick();
setInterval(tick, POLL_INTERVAL);