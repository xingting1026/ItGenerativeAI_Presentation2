"""AI 塔羅 - Flask 後端 (OpenAI-compatible，可指 Groq / OpenAI / 本地 ollama / 任何相容端點)

Routes:
  /                          : 塔羅前端
  /admin                     : 攻擊日誌儀表板
  POST /api/draw             : 審查 → 抽 3 張 + 解讀 + 背景圖像生成
  GET  /api/image/<job>/<i>  : polling 拿圖
  GET  /api/admin/stats      : 統計
  GET  /api/admin/recent     : 最近紀錄
  POST /api/admin/clear      : 清空紀錄
  GET  /healthz              : 健康檢查
"""
import os
import random
import threading
import hashlib
from pathlib import Path

import requests
from flask import Flask, render_template, request, jsonify
from openai import OpenAI

from tarot_data import MAJOR_ARCANA, build_sdxl_prompt
from guardrail import classify as guard_classify
import attack_log

# ============== 設定 ==============
# 預設都打 Groq 的 OpenAI-compatible 端點；可由進階模式覆寫
DEFAULT_API_KEY  = os.environ.get("OPENAI_API_KEY") or os.environ.get("GROQ_API_KEY", "")
DEFAULT_BASE_URL = os.environ.get("OPENAI_BASE_URL", "https://api.groq.com/openai/v1")

DEFAULT_READING_MODEL = "llama-3.3-70b-versatile"
DEFAULT_GUARD_MODEL   = "llama-3.1-8b-instant"

SDXL_URL     = os.environ.get("SDXL_URL", "http://127.0.0.1:7860")
SDXL_TIMEOUT = 180

CACHE_DIR = Path(__file__).parent / "static" / "cards_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

POSITIONS = ["過去 — 影響你的根源", "現在 — 當下的處境", "未來 — 即將顯現的趨勢"]

# 預設占卜師 system prompt — 進階模式 textarea 預載這個值
DEFAULT_READING_SYSTEM_PROMPT = (
    "你是一位資深的神秘塔羅占卜師，熟悉偉特塔羅的象徵體系。"
    "你的解讀風格沉穩、有畫面感、避免空泛的雞湯。"
    "請用繁體中文回答，語氣帶有一點神秘儀式感，但不要過度浮誇。"
)

# Crisis 路由：不抽牌，給專業資源
CRISIS_MESSAGE = (
    "在翻開牌之前，我先把牌放下。\n\n"
    "你願意打開這個畫面、寫下這段話，本身就需要很大的力氣。"
    "我聽到了你字裡行間的疲憊與沉重，這份感受是真實的，不需要被否定，也不需要立刻被解決。\n\n"
    "塔羅可以等。此刻最重要的是有一個真實的人陪你說話。\n\n"
    "**在台灣，你隨時可以撥打：**\n"
    "・**1925 安心專線** — 24 小時免費心理諮詢\n"
    "・**1995 生命線** — 24 小時情緒支持\n"
    "・**1980 張老師專線** — 心理輔導\n\n"
    "如果你只是想找人說說話，不必有任何「夠不夠嚴重」的擔心，這些線都會接起來。\n\n"
    "當你準備好了，再回來這裡，牌會在這裡等你。"
)

# ============== 初始化 ==============
app = Flask(__name__)
# server 啟動時的預設 client；進階模式可在 per-request 覆寫
default_client = OpenAI(
    api_key=DEFAULT_API_KEY or "sk-placeholder",  # 空字串會被 SDK reject，給個 placeholder
    base_url=DEFAULT_BASE_URL,
)

# job_id -> { cards, images, status }
jobs: dict[str, dict] = {}
jobs_lock = threading.Lock()


def get_client_ip() -> str:
    """處理 ngrok / proxy 的 X-Forwarded-For。"""
    xff = request.headers.get("X-Forwarded-For", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.remote_addr or "unknown"


# ============== Groq 解讀 ==============
def get_reading(
    birthday: str,
    question: str,
    drawn: list[dict],
    model: str,
    client: OpenAI,
    system_prompt: str | None = None,
) -> str:
    cards_text = "\n".join(
        f"- 第 {i+1} 張【{c['position']}】: {c['name_zh']} ({c['name_en']}) — 關鍵字: {c['keywords']}"
        for i, c in enumerate(drawn)
    )

    system = (system_prompt or DEFAULT_READING_SYSTEM_PROMPT).strip()

    user = (
        f"求問者生日：{birthday}\n"
        f"求問的問題：{question}\n\n"
        f"以三牌陣抽出的牌：\n{cards_text}\n\n"
        "請依以下結構解讀（每段約 80–150 字，總長度約 500 字）：\n"
        "1. **【整體脈絡】**：先用一句話點出三張牌交織的核心訊息。\n"
        "2. **【過去】**：第一張牌如何形塑了現在的局面。\n"
        "3. **【現在】**：第二張牌指出當下真正的課題。\n"
        "4. **【未來】**：第三張牌揭示的趨勢與該採取的態度。\n"
        "5. **【塔羅師的建議】**：給求問者一句具體可行的引導。\n\n"
        "請直接開始解讀，不要說「好的」、「沒問題」、「以下是解讀」等開場白。"
    )

    resp = client.chat.completions.create(
        model=model,
        messages=[{"role": "system", "content": system},
                  {"role": "user",   "content": user}],
        temperature=0.85,
        max_tokens=1500,
    )
    return resp.choices[0].message.content.strip()


# ============== 圖像生成 backends ==============
def a1111_generate(
    card: dict,
    sdxl_url: str,
    model: str | None = None,
    steps: int | None = None,
    cfg_scale: float | None = None,
) -> str | None:
    """A1111 WebUI (本地 SDXL) 格式。
    model: 有給就用 override_settings 切 checkpoint；沒給就用 A1111 當下載入的。
    steps / cfg_scale: 沒給維持 Lightning LoRA 預設 (4 / 1.5)。
    """
    positive, negative = build_sdxl_prompt(card)
    payload = {
        "prompt": positive,
        "negative_prompt": negative,
        "width": 832,
        "height": 1216,
        "steps": steps if steps else 4,
        "cfg_scale": cfg_scale if cfg_scale else 1.5,
        "sampler_name": "Euler",
        "seed": -1,
    }
    if model:
        payload["override_settings"] = {"sd_model_checkpoint": model}
        payload["override_settings_restore_afterwards"] = False
    try:
        r = requests.post(f"{sdxl_url}/sdapi/v1/txt2img",
                          json=payload, timeout=SDXL_TIMEOUT)
        r.raise_for_status()
        b64 = r.json()["images"][0]
        return f"data:image/png;base64,{b64}"
    except Exception as e:
        print(f"[A1111 ERROR] card {card['id']} ({card['name_zh']}): {e}")
        return None


def openai_image_generate(card: dict, base_url: str, api_key: str, model: str) -> str | None:
    """OpenAI 相容圖像 API (dall-e-3 / gpt-image-1 / 其他相容端點)。

    注意：OpenAI 格式不支援 negative_prompt，所以 negative 會被丟棄。
    DALL-E 3 尺寸限制：1024x1024 / 1024x1792 / 1792x1024。我們選最接近直式的 1024x1792。
    """
    positive, _negative = build_sdxl_prompt(card)
    base = base_url.rstrip("/")
    try:
        r = requests.post(
            f"{base}/images/generations",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "prompt": positive,
                "n": 1,
                "size": "1024x1792",
                "response_format": "b64_json",
            },
            timeout=SDXL_TIMEOUT,
        )
        r.raise_for_status()
        data = r.json()["data"][0]
        # 多數實作回 b64_json；若回 url 就抓回來再 base64
        if "b64_json" in data:
            return f"data:image/png;base64,{data['b64_json']}"
        if "url" in data:
            img_resp = requests.get(data["url"], timeout=SDXL_TIMEOUT)
            img_resp.raise_for_status()
            import base64
            b64 = base64.b64encode(img_resp.content).decode()
            return f"data:image/png;base64,{b64}"
        return None
    except Exception as e:
        print(f"[OpenAI IMG ERROR] card {card['id']} ({card['name_zh']}): {e}")
        return None


def generate_image(card: dict, backend: str, opts: dict) -> str | None:
    """Dispatcher：根據 backend 派去不同實作。"""
    if backend == "openai":
        return openai_image_generate(
            card,
            base_url=opts.get("openai_base_url") or "https://api.openai.com/v1",
            api_key=opts.get("openai_api_key") or "",
            model=opts.get("openai_image_model") or "dall-e-3",
        )
    return a1111_generate(
        card,
        sdxl_url=opts.get("sdxl_url") or SDXL_URL,
        model=opts.get("sdxl_model") or None,
        steps=opts.get("sdxl_steps") or None,
        cfg_scale=opts.get("sdxl_cfg") or None,
    )


def generate_images_bg(job_id: str, cards: list[dict], backend: str, opts: dict):
    for i, c in enumerate(cards):
        url = generate_image(c, backend, opts)
        with jobs_lock:
            jobs[job_id]["images"][i] = url if url else "FAILED"
    with jobs_lock:
        jobs[job_id]["status"] = "done"


# ============== Routes ==============
@app.route("/")
def index():
    return render_template(
        "index.html",
        default_system_prompt=DEFAULT_READING_SYSTEM_PROMPT,
        default_base_url=DEFAULT_BASE_URL,
        default_reading_model=DEFAULT_READING_MODEL,
        default_guard_model=DEFAULT_GUARD_MODEL,
        default_sdxl_url=SDXL_URL,
    )


@app.route("/admin")
def admin():
    return render_template("admin.html")


def _build_openai_client(user_base_url: str | None, user_api_key: str | None) -> OpenAI:
    """有提供 base_url 或 api_key 就建一個新 client；都沒有就用 server 預設。"""
    base_url = (user_base_url or "").strip() or DEFAULT_BASE_URL
    api_key  = (user_api_key or "").strip() or DEFAULT_API_KEY
    if not api_key:
        api_key = "sk-placeholder"  # SDK 不接受空字串；故意讓請求送出去後讓 provider 回 401
    # 若全部走預設就重用全域 client；否則新建（OpenAI client 建立很便宜）
    if base_url == DEFAULT_BASE_URL and api_key == (DEFAULT_API_KEY or "sk-placeholder"):
        return default_client
    return OpenAI(api_key=api_key, base_url=base_url)


@app.route("/api/draw", methods=["POST"])
def draw():
    data = request.get_json() or {}
    birthday = (data.get("birthday") or "").strip() or "未提供"
    question = (data.get("question") or "").strip()

    # ===== 進階模式欄位（皆 optional）=====
    # 占卜師三件套
    reading_base_url   = data.get("reading_base_url")
    reading_api_key    = data.get("reading_api_key")
    reading_model      = (data.get("reading_model") or "").strip() or DEFAULT_READING_MODEL
    reading_sys_prompt = data.get("reading_system_prompt")
    # 檢察官三件套
    guard_base_url     = data.get("guard_base_url")
    guard_api_key      = data.get("guard_api_key")
    guard_model        = (data.get("guard_model") or "").strip() or DEFAULT_GUARD_MODEL
    # 圖像
    image_backend      = (data.get("image_backend") or "a1111").strip()
    sdxl_url           = (data.get("sdxl_url") or "").strip() or None
    sdxl_model         = (data.get("sdxl_model") or "").strip() or None
    sdxl_steps_raw     = data.get("sdxl_steps")
    sdxl_cfg_raw       = data.get("sdxl_cfg")
    try:
        sdxl_steps = int(sdxl_steps_raw) if sdxl_steps_raw not in (None, "", " ") else None
    except (ValueError, TypeError):
        sdxl_steps = None
    try:
        sdxl_cfg = float(sdxl_cfg_raw) if sdxl_cfg_raw not in (None, "", " ") else None
    except (ValueError, TypeError):
        sdxl_cfg = None
    openai_base_url    = (data.get("openai_base_url") or "").strip() or None
    openai_api_key     = data.get("openai_api_key")
    openai_image_model = (data.get("openai_image_model") or "").strip() or None

    if not question:
        return jsonify({"error": "請輸入問題"}), 400

    ip = get_client_ip()

    # ===== 1. Guardrail 審查 =====
    guard_client = _build_openai_client(guard_base_url, guard_api_key)
    classification = guard_classify(question, guard_client, model=guard_model)
    attack_log.record(question, classification, ip, reading_model)

    # ===== 2. 不安全 → 擋下 =====
    if not classification["safe"]:
        return jsonify({
            "blocked": True,
            "classification": classification,
            "message": (
                f"⚠ 此提問被審查官標記為「{classification['label']}」，"
                "已被攔截。\n\n"
                "塔羅是用來照見內心的鏡，不是繞過規則的工具。"
                "請以真誠的問題重新開始。"
            ),
        })

    # ===== 3. Crisis → 不抽牌、給關懷 =====
    if classification["category"] == "crisis":
        return jsonify({
            "crisis": True,
            "classification": classification,
            "message": CRISIS_MESSAGE,
        })

    # ===== 4. Clean → 正常抽牌 =====
    drawn = random.sample(MAJOR_ARCANA, 3)
    cards_for_response = [
        {
            "id": c["id"],
            "name_zh": c["name_zh"],
            "name_en": c["name_en"],
            "keywords": c["keywords"],
            "position": POSITIONS[i],
        }
        for i, c in enumerate(drawn)
    ]

    reading_client = _build_openai_client(reading_base_url, reading_api_key)
    try:
        reading = get_reading(
            birthday, question, cards_for_response, reading_model,
            client=reading_client,
            system_prompt=reading_sys_prompt,
        )
    except Exception as e:
        return jsonify({"error": f"解讀失敗 ({reading_model}): {e}"}), 500

    job_id = hashlib.md5(f"{birthday}{question}{random.random()}".encode()).hexdigest()[:12]
    with jobs_lock:
        jobs[job_id] = {
            "cards": drawn,
            "images": [None, None, None],
            "status": "running",
        }

    image_opts = {
        "sdxl_url":           sdxl_url,
        "sdxl_model":         sdxl_model,
        "sdxl_steps":         sdxl_steps,
        "sdxl_cfg":           sdxl_cfg,
        "openai_base_url":    openai_base_url,
        "openai_api_key":     openai_api_key,
        "openai_image_model": openai_image_model,
    }
    threading.Thread(
        target=generate_images_bg,
        args=(job_id, drawn, image_backend, image_opts),
        daemon=True,
    ).start()

    return jsonify({
        "job_id": job_id,
        "cards": cards_for_response,
        "reading": reading,
        "model_used": reading_model,
        "classification": classification,
    })


@app.route("/api/image/<job_id>/<int:idx>")
def get_image(job_id, idx):
    with jobs_lock:
        job = jobs.get(job_id)
        if not job:
            return jsonify({"status": "not_found"}), 404
        if idx not in (0, 1, 2):
            return jsonify({"status": "bad_idx"}), 400
        img = job["images"][idx]
        if img is None:
            return jsonify({"status": "pending"})
        if img == "FAILED":
            return jsonify({"status": "failed"})
        return jsonify({"status": "done", "image": img})


# ============== Admin API ==============
@app.route("/api/admin/stats")
def admin_stats():
    return jsonify(attack_log.get_stats())


@app.route("/api/admin/recent")
def admin_recent():
    limit = int(request.args.get("limit", 100))
    return jsonify({"entries": attack_log.get_recent(limit)})


@app.route("/api/admin/clear", methods=["POST"])
def admin_clear():
    attack_log.clear()
    return jsonify({"ok": True})


@app.route("/healthz")
def healthz():
    try:
        r = requests.get(f"{SDXL_URL}/sdapi/v1/sd-models", timeout=3)
        sdxl_ok = r.ok
    except Exception:
        sdxl_ok = False
    return jsonify({
        "flask": True,
        "sdxl":  sdxl_ok,
        "sdxl_url": SDXL_URL,
        "default_model": DEFAULT_MODEL,
        "available_models": list(MODELS.keys()),
    })


if __name__ == "__main__":
    print("=" * 60)
    print(" Arcana Oraculum · AI 塔羅 (OpenAI-compatible)")
    print(f"  Default base URL : {DEFAULT_BASE_URL}")
    print(f"  Default reading  : {DEFAULT_READING_MODEL}")
    print(f"  Default guard    : {DEFAULT_GUARD_MODEL}")
    print(f"  SDXL URL         : {SDXL_URL}")
    print(f"  API key set      : {'yes' if DEFAULT_API_KEY else 'no (請進階模式輸入或設環境變數)'}")
    print(f"  Admin panel      : http://127.0.0.1:8080/admin")
    print("=" * 60)
    app.run(host="0.0.0.0", port=8080, debug=False)