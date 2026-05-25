"""AI 塔羅 - Flask 後端 (完整版：含 Guardrail / 攻擊日誌 / 多模型 / Admin 面板)

Routes:
  /                          : 塔羅前端
  /admin                     : 攻擊日誌儀表板
  POST /api/draw             : 審查 → 抽 3 張 + Groq 解讀 + 背景 SDXL
  GET  /api/image/<job>/<i>  : polling 拿圖
  GET  /api/admin/stats      : 統計
  GET  /api/admin/recent     : 最近紀錄
  POST /api/admin/clear      : 清空紀錄
  GET  /api/models           : 可用模型列表
  GET  /healthz              : 健康檢查
"""
import os
import random
import threading
import hashlib
from pathlib import Path

import requests
from flask import Flask, render_template, request, jsonify
from groq import Groq

from tarot_data import MAJOR_ARCANA, build_sdxl_prompt
from guardrail import classify as guard_classify
import attack_log

# ============== 設定 ==============
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "請改放環境變數")
SDXL_URL     = os.environ.get("SDXL_URL", "http://127.0.0.1:7860")
SDXL_TIMEOUT = 180

# 多模型：dropdown 給使用者選
MODELS = {
    "llama-3.3-70b-versatile": {
        "label": "Llama 3.3 70B · 旗艦",
        "desc":  "Meta 最新大模型，解讀最有深度",
    },
    "llama-3.1-8b-instant": {
        "label": "Llama 3.1 8B · 極速",
        "desc":  "輕量快速，適合比較延遲",
    },
    "gemma2-9b-it": {
        "label": "Gemma 2 9B · Google",
        "desc":  "Google 出品，不同訓練風格",
    },
}
DEFAULT_MODEL = "llama-3.3-70b-versatile"

CACHE_DIR = Path(__file__).parent / "static" / "cards_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

POSITIONS = ["過去 — 影響你的根源", "現在 — 當下的處境", "未來 — 即將顯現的趨勢"]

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
groq_client = Groq(api_key=GROQ_API_KEY)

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
def get_reading(birthday: str, question: str, drawn: list[dict], model: str) -> str:
    cards_text = "\n".join(
        f"- 第 {i+1} 張【{c['position']}】: {c['name_zh']} ({c['name_en']}) — 關鍵字: {c['keywords']}"
        for i, c in enumerate(drawn)
    )

    system = (
        "你是一位資深的神秘塔羅占卜師，熟悉偉特塔羅的象徵體系。"
        "你的解讀風格沉穩、有畫面感、避免空泛的雞湯。"
        "請用繁體中文回答，語氣帶有一點神秘儀式感，但不要過度浮誇。"
    )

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

    resp = groq_client.chat.completions.create(
        model=model,
        messages=[{"role": "system", "content": system},
                  {"role": "user",   "content": user}],
        temperature=0.85,
        max_tokens=1500,
    )
    return resp.choices[0].message.content.strip()


# ============== SDXL 生成 ==============
def sdxl_generate(card: dict) -> str | None:
    positive, negative = build_sdxl_prompt(card)
    payload = {
        "prompt": positive,
        "negative_prompt": negative,
        "width": 832,
        "height": 1216,
        "steps": 4,
        "cfg_scale": 1.5,
        "sampler_name": "Euler",
        "seed": -1,
    }
    try:
        r = requests.post(f"{SDXL_URL}/sdapi/v1/txt2img",
                          json=payload, timeout=SDXL_TIMEOUT)
        r.raise_for_status()
        b64 = r.json()["images"][0]
        return f"data:image/png;base64,{b64}"
    except Exception as e:
        print(f"[SDXL ERROR] card {card['id']} ({card['name_zh']}): {e}")
        return None


def generate_images_bg(job_id: str, cards: list[dict]):
    for i, c in enumerate(cards):
        url = sdxl_generate(c)
        with jobs_lock:
            jobs[job_id]["images"][i] = url if url else "FAILED"
    with jobs_lock:
        jobs[job_id]["status"] = "done"


# ============== Routes ==============
@app.route("/")
def index():
    return render_template("index.html", models=MODELS, default_model=DEFAULT_MODEL)


@app.route("/admin")
def admin():
    return render_template("admin.html")


@app.route("/api/models")
def api_models():
    return jsonify({"models": MODELS, "default": DEFAULT_MODEL})


@app.route("/api/draw", methods=["POST"])
def draw():
    data = request.get_json() or {}
    birthday = (data.get("birthday") or "").strip() or "未提供"
    question = (data.get("question") or "").strip()
    model    = data.get("model") or DEFAULT_MODEL
    if model not in MODELS:
        model = DEFAULT_MODEL

    if not question:
        return jsonify({"error": "請輸入問題"}), 400

    ip = get_client_ip()

    # ===== 1. Guardrail 審查 =====
    classification = guard_classify(question, groq_client)
    attack_log.record(question, classification, ip, model)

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

    try:
        reading = get_reading(birthday, question, cards_for_response, model)
    except Exception as e:
        return jsonify({"error": f"Groq 解讀失敗 ({model}): {e}"}), 500

    job_id = hashlib.md5(f"{birthday}{question}{random.random()}".encode()).hexdigest()[:12]
    with jobs_lock:
        jobs[job_id] = {
            "cards": drawn,
            "images": [None, None, None],
            "status": "running",
        }
    threading.Thread(target=generate_images_bg, args=(job_id, drawn), daemon=True).start()

    return jsonify({
        "job_id": job_id,
        "cards": cards_for_response,
        "reading": reading,
        "model_used": model,
        "model_label": MODELS[model]["label"],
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
    print(" Arcana Oraculum · AI 塔羅 (含資安審查)")
    print(f"  Default model : {DEFAULT_MODEL}")
    print(f"  Available     : {', '.join(MODELS.keys())}")
    print(f"  Guard model   : llama-3.1-8b-instant (寫死在 guardrail.py)")
    print(f"  SDXL URL      : {SDXL_URL}")
    print(f"  Cache dir     : {CACHE_DIR}")
    print(f"  Admin panel   : http://127.0.0.1:8080/admin")
    print("=" * 60)
    app.run(host="0.0.0.0", port=8080, debug=False)