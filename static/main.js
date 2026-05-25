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
const modelSelect   = $("#modelSelect");
const modelHint     = $("#modelHint");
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

// 模型描述（從 /api/models 抓）
let MODELS_META = {};
fetch("/api/models").then(r => r.json()).then(d => {
  MODELS_META = d.models || {};
  updateModelHint();
});
modelSelect.addEventListener("change", updateModelHint);
function updateModelHint() {
  const m = MODELS_META[modelSelect.value];
  modelHint.textContent = m ? m.desc : "";
}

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
  askSection.classList.remove("hidden");
  drawBtn.disabled = false;
  drawBtn.querySelector(".draw-btn-text").textContent = "開 始 占 卜";
  window.scrollTo({ top: 0, behavior: "smooth" });
}


// ---------- 抽牌主流程 ----------
drawBtn.addEventListener("click", async () => {
  const birthday = birthdayInput.value;
  const question = questionInput.value.trim();
  const model    = modelSelect.value;
  if (!question) {
    questionInput.focus();
    return;
  }

  const rect = drawBtn.getBoundingClientRect();
  burstParticles(rect.left + rect.width / 2, rect.top + rect.height / 2, 50);

  drawBtn.disabled = true;
  drawBtn.querySelector(".draw-btn-text").textContent = "審 查 中";

  try {
    const resp = await fetch("/api/draw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ birthday, question, model }),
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

    await sleep(700);
    for (let i = 0; i < 3; i++) {
      const card = cardSlots[i].querySelector(".card");
      const r = card.getBoundingClientRect();
      burstParticles(r.left + r.width / 2, r.top + r.height / 2, 20);
      card.classList.add("flipped");
      await sleep(450);
    }

    pollImages(data.job_id);

    await sleep(700);
    readingSec.classList.remove("hidden");
    if (data.model_label) {
      readingModel.textContent = `✦ ${data.model_label} ✦`;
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


// ---------- 圖片 polling ----------
function pollImages(jobId) {
  const done = [false, false, false];
  const interval = setInterval(async () => {
    for (let i = 0; i < 3; i++) {
      if (done[i]) continue;
      try {
        const r = await fetch(`/api/image/${jobId}/${i}`);
        const j = await r.json();
        if (j.status === "done") {
          const img = cardSlots[i].querySelector(".card-art");
          const loading = cardSlots[i].querySelector(".card-art-loading");
          img.onload = () => {
            loading.classList.add("hidden");
            img.classList.add("loaded");
          };
          img.src = j.image;
          done[i] = true;
        } else if (j.status === "failed") {
          const loading = cardSlots[i].querySelector(".card-art-loading");
          loading.innerHTML = '<span style="color:var(--crimson);font-family:var(--display);font-size:10px;letter-spacing:0.2em;">SDXL 離線</span>';
          done[i] = true;
        }
      } catch (e) { /* ignore */ }
    }
    if (done.every(x => x)) clearInterval(interval);
  }, 1500);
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