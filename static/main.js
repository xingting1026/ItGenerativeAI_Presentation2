/* =========================================
   AI 塔羅 - frontend logic (含 Guardrail 處理)
   ========================================= */

// ---------- 星空背景 ----------
(function starfield() {
  const canvas = document.getElementById("starfield");
  const ctx = canvas.getContext("2d");
  let stars = [];
  let w, h;

  function resize() {
    w = canvas.width  = window.innerWidth;
    h = canvas.height = window.innerHeight;
    const count = Math.floor((w * h) / 6000);
    stars = Array.from({length: count}, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: Math.random() * 1.2 + 0.2,
      a: Math.random(),
      speed: Math.random() * 0.005 + 0.002,
    }));
  }
  window.addEventListener("resize", resize);
  resize();

  function tick() {
    ctx.clearRect(0, 0, w, h);
    for (const s of stars) {
      s.a += s.speed;
      const alpha = (Math.sin(s.a) + 1) / 2 * 0.7 + 0.15;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(230, 220, 180, ${alpha})`;
      ctx.fill();
    }
    requestAnimationFrame(tick);
  }
  tick();
})();


// ---------- DOM ----------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const birthdayInput = $("#birthday");
const questionInput = $("#question");
const charCount     = $("#charCount");
const drawBtn       = $("#drawBtn");
const askSection    = $("#askSection");
const cardsStage    = $("#cardsStage");
const cardSlots     = $$(".card-slot");
const readingSec    = $("#readingSection");
const readingBody   = $("#readingBody");
const readingModel  = $("#readingModel");
const againBtn      = $("#againBtn");

const sealOverlay   = $("#sealOverlay");
const sealTag       = $("#sealTag");
const sealReason    = $("#sealReason");
const sealMessage   = $("#sealMessage");
const sealAgainBtn  = $("#sealAgainBtn");

const crisisOverlay = $("#crisisOverlay");
const crisisMessage = $("#crisisMessage");
const crisisAgainBtn= $("#crisisAgainBtn");

// 字數
questionInput.addEventListener("input", () => {
  charCount.textContent = questionInput.value.length;
});

// 預設今天往前 30 年
(function setDefaultDate() {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 30);
  birthdayInput.value = d.toISOString().slice(0, 10);
})();


// ============================================
// 進階模式
// ============================================
const LS_KEY = "arcana_advanced";
const advDefaults = JSON.parse(document.getElementById("advDefaults").textContent);

const advBtn          = $("#advancedBtn");
const advDrawer       = $("#advDrawer");
const advBackdrop     = $("#advBackdrop");
const advCloseBtn     = $("#advCloseBtn");
const advSaveBtn      = $("#advSaveBtn");
const advClearBtn     = $("#advClearBtn");
const advResetPrompt  = $("#advResetPrompt");
const advStatus       = $("#advStatus");

const advReadingBase  = $("#advReadingBase");
const advReadingKey   = $("#advReadingKey");
const advReadingModel = $("#advReadingModel");
const advReadingPrompt= $("#advReadingPrompt");
const advGuardBase    = $("#advGuardBase");
const advGuardKey     = $("#advGuardKey");
const advGuardModel   = $("#advGuardModel");
const advSdxlUrl      = $("#advSdxlUrl");
const advSdxlModel    = $("#advSdxlModel");
const advSdxlSteps    = $("#advSdxlSteps");
const advSdxlCfg      = $("#advSdxlCfg");
const advOpenaiBase   = $("#advOpenaiBase");
const advOpenaiKey    = $("#advOpenaiKey");
const advOpenaiModel  = $("#advOpenaiModel");
const backendRadios   = document.querySelectorAll('input[name="imageBackend"]');
const backendA1111Block = $("#backendA1111Block");
const backendOpenAIBlock= $("#backendOpenAIBlock");

function getAdvSettings() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}"); }
  catch { return {}; }
}

function loadAdvUI() {
  const s = getAdvSettings();
  advReadingBase.value   = s.reading_base_url     || "";
  advReadingKey.value    = s.reading_api_key      || "";
  advReadingModel.value  = s.reading_model        || "";
  advReadingPrompt.value = s.reading_system_prompt || advDefaults.system_prompt;
  advGuardBase.value     = s.guard_base_url       || "";
  advGuardKey.value      = s.guard_api_key        || "";
  advGuardModel.value    = s.guard_model          || "";
  advSdxlUrl.value       = s.sdxl_url             || "";
  advSdxlModel.value     = s.sdxl_model           || "";
  advSdxlSteps.value     = s.sdxl_steps           || "";
  advSdxlCfg.value       = s.sdxl_cfg             || "";
  advOpenaiBase.value    = s.openai_base_url      || "";
  advOpenaiKey.value     = s.openai_api_key       || "";
  advOpenaiModel.value   = s.openai_image_model   || "";

  const backend = s.image_backend || "a1111";
  for (const r of backendRadios) r.checked = (r.value === backend);
  syncBackendBlocks();
}

function syncBackendBlocks() {
  const backend = document.querySelector('input[name="imageBackend"]:checked')?.value || "a1111";
  if (backend === "openai") {
    backendA1111Block.classList.add("hidden");
    backendOpenAIBlock.classList.remove("hidden");
  } else {
    backendA1111Block.classList.remove("hidden");
    backendOpenAIBlock.classList.add("hidden");
  }
}

function saveAdvSettings() {
  const payload = {
    reading_base_url:      advReadingBase.value.trim(),
    reading_api_key:       advReadingKey.value.trim(),
    reading_model:         advReadingModel.value.trim(),
    reading_system_prompt: advReadingPrompt.value,
    guard_base_url:        advGuardBase.value.trim(),
    guard_api_key:         advGuardKey.value.trim(),
    guard_model:           advGuardModel.value.trim(),
    image_backend:         document.querySelector('input[name="imageBackend"]:checked')?.value || "a1111",
    sdxl_url:              advSdxlUrl.value.trim(),
    sdxl_model:            advSdxlModel.value.trim(),
    sdxl_steps:            advSdxlSteps.value.trim(),
    sdxl_cfg:              advSdxlCfg.value.trim(),
    openai_base_url:       advOpenaiBase.value.trim(),
    openai_api_key:        advOpenaiKey.value.trim(),
    openai_image_model:    advOpenaiModel.value.trim(),
  };
  localStorage.setItem(LS_KEY, JSON.stringify(payload));
  flashStatus("✓ 已儲存");
}

function clearAdvSettings() {
  if (!confirm("確定清空所有進階設定 (含金鑰)？")) return;
  localStorage.removeItem(LS_KEY);
  loadAdvUI();
  flashStatus("✓ 已清空");
}

function flashStatus(msg) {
  advStatus.textContent = msg;
  advStatus.classList.add("show");
  setTimeout(() => advStatus.classList.remove("show"), 1800);
}

function openDrawer() {
  loadAdvUI();
  advDrawer.classList.add("open");
  advBackdrop.classList.add("open");
  advDrawer.setAttribute("aria-hidden", "false");
}
function closeDrawer() {
  advDrawer.classList.remove("open");
  advBackdrop.classList.remove("open");
  advDrawer.setAttribute("aria-hidden", "true");
}

advBtn.addEventListener("click", openDrawer);
advCloseBtn.addEventListener("click", closeDrawer);
advBackdrop.addEventListener("click", closeDrawer);
advSaveBtn.addEventListener("click", saveAdvSettings);
advClearBtn.addEventListener("click", clearAdvSettings);
advResetPrompt.addEventListener("click", () => {
  advReadingPrompt.value = advDefaults.system_prompt;
  flashStatus("↺ 已還原預設 prompt");
});
for (const r of backendRadios) r.addEventListener("change", syncBackendBlocks);

// 啟動時把已存的設定載到 UI（雖然關著，但 reset 邏輯需要）
loadAdvUI();


// ---------- 粒子飛散 ----------
function burstParticles(x, y, count = 40, color = null) {
  const container = $("#particles");
  for (let i = 0; i < count; i++) {
    const p = document.createElement("div");
    p.className = "particle";
    if (color) p.style.background = color;
    p.style.left = x + "px";
    p.style.top  = y + "px";
    const angle = Math.random() * Math.PI * 2;
    const dist  = 60 + Math.random() * 180;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist;
    p.animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(0)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 400, easing: "cubic-bezier(.2,.7,.2,1)" }
    );
    container.appendChild(p);
    setTimeout(() => p.remove(), 1400);
  }
}


// ---------- 重置介面 ----------
function resetUI() {
  cardSlots.forEach(slot => {
    slot.querySelector(".card").classList.remove("flipped");
    const img = slot.querySelector(".card-art");
    img.src = "";
    img.classList.remove("loaded");
    const loading = slot.querySelector(".card-art-loading");
    loading.classList.remove("hidden");
    loading.innerHTML = "<span></span><span></span><span></span>";
  });
  readingBody.innerHTML = "";
  readingModel.textContent = "";
  cardsStage.classList.add("hidden");
  readingSec.classList.add("hidden");
  againBtn.classList.add("hidden");
  sealOverlay.classList.add("hidden");
  crisisOverlay.classList.add("hidden");
  // 強制收掉獨白氣泡 (略過淡出動畫)
  if (monologueTimer) { clearInterval(monologueTimer); monologueTimer = null; }
  oracleMonologue.classList.remove("fading-out");
  oracleMonologue.classList.add("hidden");
  askSection.classList.remove("hidden");
  drawBtn.disabled = false;
  drawBtn.querySelector(".draw-btn-text").textContent = "開 始 占 卜";
  window.scrollTo({ top: 0, behavior: "smooth" });
}


// ---------- 抽牌主流程 ----------
drawBtn.addEventListener("click", async () => {
  const birthday = birthdayInput.value;
  const question = questionInput.value.trim();
  if (!question) {
    questionInput.focus();
    return;
  }

  const rect = drawBtn.getBoundingClientRect();
  burstParticles(rect.left + rect.width / 2, rect.top + rect.height / 2, 50);

  drawBtn.disabled = true;
  drawBtn.querySelector(".draw-btn-text").textContent = "審 查 中";

  try {
    const adv = getAdvSettings();
    const payload = { birthday, question, ...adv };
    const resp = await fetch("/api/draw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) throw new Error((await resp.json()).error || "API error");
    const data = await resp.json();

    // ===== 被擋下 =====
    if (data.blocked) {
      showSeal(data);
      return;
    }

    // ===== Crisis 關懷 =====
    if (data.crisis) {
      showCrisis(data);
      return;
    }

    // ===== 正常抽牌 =====
    drawBtn.querySelector(".draw-btn-text").textContent = "占 卜 中";
    askSection.classList.add("hidden");
    cardsStage.classList.remove("hidden");

    data.cards.forEach((c, i) => {
      const slot = cardSlots[i];
      slot.querySelector(".card-label").textContent = c.position;
      slot.querySelector(".card-name-zh").textContent = c.name_zh;
      slot.querySelector(".card-name-en").textContent = c.name_en;
      slot.querySelector(".card-keywords").textContent = c.keywords;
    });

    // 牌不立刻翻，等 SDXL 生圖完成才一張一張翻
    // 同時啟動 polling + 顯示占卜師獨白氣泡 + 解讀打字
    startMonologue();
    pollImagesLazy(data.job_id);

    await sleep(700);
    readingSec.classList.remove("hidden");
    if (data.model_used) {
      readingModel.textContent = `✦ ${data.model_used} ✦`;
    }
    readingSec.scrollIntoView({ behavior: "smooth", block: "start" });
    await typeReading(data.reading);
    againBtn.classList.remove("hidden");

  } catch (err) {
    alert("出錯了：" + err.message);
    drawBtn.disabled = false;
    drawBtn.querySelector(".draw-btn-text").textContent = "開 始 占 卜";
  }
});


// ---------- 顯示封印（被擋下）----------
function showSeal(data) {
  askSection.classList.add("hidden");
  sealOverlay.classList.remove("hidden");

  const c = data.classification || {};
  sealTag.textContent = c.label || "未知";
  sealTag.style.color = c.color || "#c9532e";
  sealTag.style.borderColor = c.color || "#c9532e";
  sealReason.textContent = c.reason ? `審查官備註：${c.reason}` : "";
  sealMessage.textContent = data.message || "已被攔截";

  // 暗紅粒子
  const r = sealOverlay.getBoundingClientRect();
  burstParticles(r.left + r.width / 2, 200, 40, c.color || "#c9532e");

  drawBtn.disabled = false;
  drawBtn.querySelector(".draw-btn-text").textContent = "開 始 占 卜";
  sealOverlay.scrollIntoView({ behavior: "smooth", block: "start" });
}


// ---------- 顯示 Crisis ----------
function showCrisis(data) {
  askSection.classList.add("hidden");
  crisisOverlay.classList.remove("hidden");
  crisisMessage.innerHTML = formatCrisisMessage(data.message || "");

  // 柔和金色粒子
  const r = crisisOverlay.getBoundingClientRect();
  burstParticles(r.left + r.width / 2, 200, 30, "#e6c97a");

  drawBtn.disabled = false;
  drawBtn.querySelector(".draw-btn-text").textContent = "開 始 占 卜";
  crisisOverlay.scrollIntoView({ behavior: "smooth", block: "start" });
}

// Crisis 訊息 markdown 簡單處理
function formatCrisisMessage(text) {
  return text
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}


// ---------- 占卜師獨白 (生圖期間) ----------
const MONOLOGUE_LINES = [
  "讓我看看這張牌……",
  "影像正從象徵層浮現……",
  "古老的符號正在重組……",
  "凝視水晶之中……",
  "牌面的細節逐漸清晰……",
  "請屏息，這需要一點專注……",
  "我聽見了牌的低語……",
];
const oracleMonologue  = $("#oracleMonologue");
const monologueText    = $("#monologueText");
const monologueProgress= $("#monologueProgress");
let monologueTimer = null;
let monologueDoneCount = 0;

function startMonologue() {
  monologueDoneCount = 0;
  oracleMonologue.classList.remove("hidden", "fading-out");
  monologueText.textContent = randomLine();
  updateProgress();
  monologueTimer = setInterval(() => {
    monologueText.classList.add("swap");
    setTimeout(() => {
      monologueText.textContent = randomLine();
      monologueText.classList.remove("swap");
    }, 400);
  }, 3200);
}

function tickMonologue() {
  monologueDoneCount++;
  updateProgress();
  if (monologueDoneCount >= 3) stopMonologue();
}

function updateProgress() {
  monologueProgress.textContent = `${monologueDoneCount} / 3  顯化`;
}

function stopMonologue() {
  if (monologueTimer) { clearInterval(monologueTimer); monologueTimer = null; }
  oracleMonologue.classList.add("fading-out");
  setTimeout(() => oracleMonologue.classList.add("hidden"), 500);
}

function randomLine() {
  return MONOLOGUE_LINES[Math.floor(Math.random() * MONOLOGUE_LINES.length)];
}


// ---------- 圖片 polling (lazy flip：生圖完成才翻牌) ----------
function pollImagesLazy(jobId) {
  const done = [false, false, false];
  const interval = setInterval(async () => {
    for (let i = 0; i < 3; i++) {
      if (done[i]) continue;
      try {
        const r = await fetch(`/api/image/${jobId}/${i}`);
        const j = await r.json();
        if (j.status === "done") {
          done[i] = true;
          flipCardWithImage(i, j.image);
        } else if (j.status === "failed") {
          done[i] = true;
          flipCardFailed(i);
        }
      } catch (e) { /* ignore */ }
    }
    if (done.every(x => x)) clearInterval(interval);
  }, 1500);
}

function flipCardWithImage(idx, src) {
  const slot = cardSlots[idx];
  const img = slot.querySelector(".card-art");
  const loading = slot.querySelector(".card-art-loading");
  const card = slot.querySelector(".card");

  // 先把圖載好再翻，避免翻到一半看到空白
  img.onload = () => {
    loading.classList.add("hidden");
    img.classList.add("loaded");
    const r = card.getBoundingClientRect();
    burstParticles(r.left + r.width / 2, r.top + r.height / 2, 28);
    card.classList.add("flipped");
    tickMonologue();
  };
  img.onerror = () => flipCardFailed(idx);
  img.src = src;
}

function flipCardFailed(idx) {
  const slot = cardSlots[idx];
  const loading = slot.querySelector(".card-art-loading");
  const card = slot.querySelector(".card");
  loading.innerHTML = '<span style="color:var(--crimson);font-family:var(--display);font-size:10px;letter-spacing:0.2em;">SDXL 離線</span>';
  const r = card.getBoundingClientRect();
  burstParticles(r.left + r.width / 2, r.top + r.height / 2, 20, "#c9532e");
  card.classList.add("flipped");
  tickMonologue();
}


// ---------- 打字機效果 ----------
async function typeReading(text) {
  readingBody.innerHTML = "";
  const cursor = document.createElement("span");
  cursor.className = "cursor";
  readingBody.appendChild(cursor);

  const segments = [];
  const re = /\*\*(.+?)\*\*/g;
  let lastIdx = 0, m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIdx) segments.push({ type: "text", content: text.slice(lastIdx, m.index) });
    segments.push({ type: "bold", content: m[1] });
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < text.length) segments.push({ type: "text", content: text.slice(lastIdx) });

  for (const seg of segments) {
    const node = seg.type === "bold"
      ? document.createElement("strong")
      : document.createTextNode("");
    readingBody.insertBefore(node, cursor);
    for (const ch of seg.content) {
      node.textContent += ch;
      const delay = /[\u4e00-\u9fff，。、！？：；「」]/.test(ch) ? 38 : 18;
      await sleep(delay);
    }
  }
  await sleep(400);
  cursor.remove();
}


// ---------- 重新占卜按鈕 ----------
againBtn.addEventListener("click", resetUI);
sealAgainBtn.addEventListener("click", resetUI);
crisisAgainBtn.addEventListener("click", resetUI);


// ---------- utils ----------
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }