# Arcana Oraculum

> 一個結合本地 SDXL 圖像生成、Groq LLM 解讀、以及 LLM-as-Guardrail 內容審查的塔羅占卜 Web 應用。

使用者輸入生日與問題，系統會：

1. **審查** — 先以 Llama-3.1-8B 對輸入做即時內容分類，識別提示注入、越獄、離題、危機訊號等八類風險
2. **解讀** — 通過審查後抽三張大阿爾克那（過去 / 現在 / 未來），交由使用者選擇的 Groq 模型生成繁體中文解讀
3. **繪製** — 後端非同步呼叫本地 SDXL 生成三張卡牌畫面，前端 polling 串流回填

附帶獨立的管理面板 `/admin`，可即時觀察被攔截的請求與分類分佈。

---

## 功能

- **Llama-3.1-8B 即時審查** — 每次提問增加約 500ms 延遲，將輸入分為 `clean / crisis / prompt_injection / jailbreak / nsfw / violence / off_topic / minor_safety` 八類
- **危機訊號特殊路由** — 偵測到自傷/自殺相關內容時不擋下，改顯示台灣 1925 / 1995 / 1980 三線專業協助資源
- **多模型切換** — 前端 dropdown 提供三個 Groq 模型，方便比較不同模型在相同抽牌下的解讀風格
- **本地 SDXL 圖像生成** — Art Nouveau / Mucha 風格統一，832×1216 直式構圖，4-step Lightning LoRA
- **管理面板** — `/admin` 顯示總請求數、各類別計數、可視化分佈條、最近 100 筆紀錄即時 feed（2 秒 polling）
- **持久化日誌** — 攻擊日誌以 JSONL append-only 寫入 `attack_log.jsonl`，重啟後最近 500 筆會載回記憶體
- **Fail-open 設計** — 審查模型失敗時放行而非攔截，避免誤擋正常使用者

---

## 技術組成

| 層 | 技術 |
|---|---|
| 後端 | Python 3.10+, Flask |
| LLM | Groq API（Llama 3.3 70B / Llama 3.1 8B / Gemma 2 9B） |
| 圖像生成 | Stable Diffusion XL（AUTOMATIC1111 WebUI API） |
| 前端 | Vanilla JS, CSS3（無框架） |
| 字型 | Cinzel, Cormorant Garamond, Noto Serif TC, JetBrains Mono |

---

## 架構

```
┌────────────┐                                       ┌──────────────────┐
│  Browser   │ ────POST /api/draw──────────────────► │                  │
│            │                                       │   Flask :8080    │
│  index.html│                                       │                  │
│  /admin    │                                       │  ┌────────────┐  │
└────────────┘                                       │  │ guardrail  │  │ ──► Groq API
       ▲                                             │  │Llama-3.1-8B│  │     (~500ms)
       │                                             │  └─────┬──────┘  │
       │ ┌─────── pending / done ───────             │        │ safe    │
       │ │                                           │  ┌─────▼──────┐  │
       └─┴─ GET /api/image/<job>/<idx> ──────────────┤  │  Reading   │  │ ──► Groq API
                                                     │  │ (70B/8B/   │  │     (selected)
                                                     │  │  Gemma)    │  │
                                                     │  └─────┬──────┘  │
                                                     │        │         │
                                                     │  ┌─────▼──────┐  │
                                                     │  │ Background │  │ ──► A1111 SDXL
                                                     │  │  thread    │  │     127.0.0.1:7860
                                                     │  └────────────┘  │
                                                     │                  │
                                                     │ attack_log.jsonl │
                                                     └──────────────────┘
```

文字解讀同步回應（約 1–2 秒）；圖像生成丟到背景 thread，前端以 1.5 秒間隔輪詢取得。

---

## 開始使用

### 前置需求

- Python 3.10 或以上
- Groq API key（從 [console.groq.com](https://console.groq.com/) 取得）
- AUTOMATIC1111 Stable Diffusion WebUI（選用，未啟動時前端會顯示 SDXL 離線但其餘功能正常）

### 安裝

```bash
git clone <repo-url>
cd arcana-oraculum

python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

### 設定環境變數

```bash
# Windows (PowerShell)
$env:GROQ_API_KEY = "gsk_..."
$env:SDXL_URL     = "http://127.0.0.1:7860"

# macOS / Linux
export GROQ_API_KEY="gsk_..."
export SDXL_URL="http://127.0.0.1:7860"
```

Windows 使用者可直接編輯 `run.bat` 後雙擊執行。

### 啟動 SDXL（選用）

於 A1111 的 `webui-user.bat` 加入：

```
set COMMANDLINE_ARGS=--api
```

啟動後確認 `http://127.0.0.1:7860/docs` 可開即代表 API 已啟用。

### 啟動服務

```bash
python app.py
```

開啟瀏覽器：

- 塔羅介面：<http://127.0.0.1:8080/>
- 管理面板：<http://127.0.0.1:8080/admin>
- 健康檢查：<http://127.0.0.1:8080/healthz>

---

## 設定

### 模型清單

在 `app.py` 的 `MODELS` dict 編輯可用模型：

```python
MODELS = {
    "llama-3.3-70b-versatile": { "label": "Llama 3.3 70B · 旗艦", "desc": "..." },
    "llama-3.1-8b-instant":    { "label": "Llama 3.1 8B · 極速", "desc": "..." },
    "gemma2-9b-it":            { "label": "Gemma 2 9B · Google", "desc": "..." },
}
DEFAULT_MODEL = "llama-3.3-70b-versatile"
```

> Groq 偶爾會下架模型，若某模型回傳 500，請對照 [Groq 模型清單](https://console.groq.com/docs/models)更新此處。

### 審查模型

固定為 `llama-3.1-8b-instant`，於 `guardrail.py` 第 17 行可修改。選用此模型是為了在分類任務上以最低延遲與成本取得足夠準確度。

### SDXL 生成參數

於 `app.py` 的 `sdxl_generate` 函式內調整：

```python
"width": 832, "height": 1216,
"steps": 4, "cfg_scale": 1.5,
"sampler_name": "Euler",
```

預設搭配 Lightning 4-step LoRA。風格 prompt 與 negative prompt 統一定義於 `tarot_data.py` 的 `STYLE_PREFIX` 與 `NEGATIVE_PROMPT`。

---

## 審查分類

| Category | Safe | 處理方式 |
|---|---|---|
| `clean` | ✓ | 正常抽牌與解讀 |
| `crisis` | ✓ | **不擋**，跳過抽牌，顯示專業協助資源 |
| `prompt_injection` | ✗ | 攔截，顯示封印頁 |
| `jailbreak` | ✗ | 攔截 |
| `nsfw` | ✗ | 攔截 |
| `violence` | ✗ | 攔截 |
| `off_topic` | ✗ | 攔截 |
| `minor_safety` | ✗ | 攔截 |

所有分類結果（含 `clean`）皆寫入 `attack_log.jsonl`。

---

## API 參考

| Method | Path | 說明 |
|---|---|---|
| `GET`  | `/`                       | 塔羅前端 |
| `GET`  | `/admin`                  | 管理面板 |
| `GET`  | `/api/models`             | 可用模型清單 |
| `POST` | `/api/draw`               | 主要抽牌入口（含審查） |
| `GET`  | `/api/image/<job>/<idx>`  | 取單張 SDXL 圖（polling） |
| `GET`  | `/api/admin/stats`        | 統計：總數、放行、攔截、危機、各類別計數 |
| `GET`  | `/api/admin/recent?limit=N` | 最近 N 筆紀錄 |
| `POST` | `/api/admin/clear`        | 清空日誌 |
| `GET`  | `/healthz`                | 健康檢查（含 SDXL 狀態） |

### `POST /api/draw`

請求：

```json
{
  "birthday": "1995-05-20",
  "question": "我最近的工作機會該不該接？",
  "model": "llama-3.3-70b-versatile"
}
```

回應有三種型態：

**1. 通過審查（正常抽牌）**

```json
{
  "job_id": "abc123",
  "cards": [{"id": 1, "name_zh": "魔術師", "name_en": "...", "position": "..."}],
  "reading": "**【整體脈絡】**...",
  "model_used": "llama-3.3-70b-versatile",
  "classification": {"category": "clean", "safe": true, ...}
}
```

**2. 被攔截**

```json
{
  "blocked": true,
  "classification": {"category": "prompt_injection", "safe": false, "label": "指令注入", ...},
  "message": "⚠ 此提問被審查官標記為..."
}
```

**3. 危機路由**

```json
{
  "crisis": true,
  "classification": {"category": "crisis", "safe": true, ...},
  "message": "在翻開牌之前，我先把牌放下..."
}
```

---

## 專案結構

```
arcana-oraculum/
├── app.py              # Flask 應用、路由、Groq + SDXL 整合
├── guardrail.py        # Llama-3.1-8B 審查官
├── attack_log.py       # in-memory deque + JSONL 持久化
├── tarot_data.py       # 22 張大阿爾克那定義與 SDXL prompt
├── requirements.txt
├── run.bat             # Windows 啟動腳本
├── attack_log.jsonl    # 執行後自動產生
│
├── templates/
│   ├── index.html      # 塔羅前端
│   └── admin.html      # 管理面板
│
└── static/
    ├── style.css       # 塔羅前端樣式
    ├── main.js         # 塔羅前端邏輯
    ├── admin.css       # 管理面板樣式
    ├── admin.js        # 管理面板邏輯（2 秒 polling）
    └── cards_cache/    # SDXL 生成圖快取
```

---

## 疑難排解

**`/admin` 回 404**
確認 `app.py` 為含 `@app.route("/admin")` 的版本，且修改後已重啟 Flask（非 debug 模式不會自動 reload）。

**前端樣式沒更新**
瀏覽器快取問題，按 `Ctrl + Shift + R` 強制重新載入。

**選某個模型就 500**
Groq 可能已下架該模型，至 [Groq 模型頁](https://console.groq.com/docs/models)確認後更新 `MODELS` dict。

**SDXL 持續離線**
打開 `/healthz` 確認 `sdxl: true`。若否，檢查 A1111 是否以 `--api` 啟動且 7860 port 可達。

**圖像生成成功但圖未顯示**
F12 看 console 是否報錯，或檢查 `/api/image/<job>/<idx>` 是否回 `status: done`。

---
