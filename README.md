# Arcana Oraculum

> 一個結合本地 SDXL 圖像生成、OpenAI-compatible LLM 解讀、以及 LLM-as-Guardrail 內容審查的塔羅占卜 Web 應用。

使用者輸入生日與問題，系統會：

1. **審查** — 先以一支審查模型（預設 Llama-3.1-8B）做即時內容分類，識別提示注入、越獄、離題、危機訊號等八類風險
2. **解讀** — 通過審查後抽三張大阿爾克那（過去 / 現在 / 未來），交由解讀模型生成繁體中文解讀
3. **繪製** — 後端非同步呼叫本地 SDXL 或 OpenAI 相容圖像 API 生成三張卡牌畫面；前端 polling，**該張生圖完成才翻開該張牌**

附帶獨立的管理面板 `/admin`，可即時觀察被攔截的請求與分類分佈。

→ **所有 API endpoint、API key、模型 ID、System Prompt、圖像 backend 皆可在右上角 ⚙ 進階模式自訂**，不必改 code。設定存在瀏覽器 `localStorage`。

---

## 功能

- **可切換的審查模型** — 預設 Llama-3.1-8B-Instant；可在進階模式換成任何 OpenAI-compatible 端點 / 模型。將輸入分為 `clean / crisis / prompt_injection / jailbreak / nsfw / violence / off_topic / minor_safety` 八類
- **危機訊號特殊路由** — 偵測到自傷／自殺相關內容時不擋下，改顯示台灣 1925 / 1995 / 1980 三線專業協助資源
- **完全可自訂的解讀模型** — Base URL + API Key + Model ID + System Prompt 都從前端進階模式輸入，可指向 Groq / OpenAI / Together / 本地 ollama / LM Studio 等
- **雙圖像 backend** — 本地 A1111 SDXL（速度快、可控、可掛 Lightning LoRA）或 OpenAI 相容圖像 API（DALL-E 3、gpt-image-1 等）擇一
- **Lazy-flip 動畫** — 解讀回來後牌維持牌背，等該張的圖生完才翻開，期間下方有占卜師獨白氣泡與進度
- **管理面板** — `/admin` 顯示總請求數、各類別計數、可視化分佈條、最近 100 筆紀錄即時 feed（2 秒 polling）
- **持久化日誌** — 攻擊日誌以 JSONL append-only 寫入 `attack_log.jsonl`；**API key 不會寫入**
- **Fail-open 設計** — 審查模型失敗時放行而非攔截，避免誤擋正常使用者

---

## 技術組成

| 層 | 技術 |
|---|---|
| 後端 | Python 3.10+, Flask |
| LLM | OpenAI-compatible API（預設 Groq；可換 OpenAI / Together / DeepInfra / 本地 ollama / vLLM / LM Studio …） |
| 圖像生成 | Stable Diffusion XL（AUTOMATIC1111 WebUI API）或 OpenAI 相容圖像 API |
| 前端 | Vanilla JS, CSS3（無框架） |
| 字型 | Cinzel, Cormorant Garamond, Noto Serif TC, JetBrains Mono |

---

## 架構

```
┌────────────┐                                       ┌────────────────────┐
│  Browser   │ ────POST /api/draw──────────────────► │                    │
│            │   含進階設定：api_key, base_url,      │   Flask :8080      │
│  index.html│   model, system_prompt, sdxl_*,       │                    │
│  ⚙ 進階    │   image_backend, openai_*, ...        │  ┌──────────────┐  │
│  /admin    │                                       │  │   guardrail  │  │ ──► OpenAI-compatible
└────────────┘                                       │  │              │  │     LLM (~500ms)
       ▲                                             │  └──────┬───────┘  │
       │                                             │         │ safe     │
       │ ┌──── pending / done ────                   │  ┌──────▼───────┐  │
       │ │                                           │  │   Reading    │  │ ──► OpenAI-compatible
       └─┴─ GET /api/image/<job>/<idx> ──────────────┤  │  (任意 model)│  │     LLM
                                                     │  └──────┬───────┘  │
                                                     │         │          │
                                                     │  ┌──────▼───────┐  │
                                                     │  │  Background  │  │ ──► A1111 SDXL :7860
                                                     │  │   thread     │  │     或 OpenAI 圖像 API
                                                     │  └──────────────┘  │
                                                     │                    │
                                                     │  attack_log.jsonl  │
                                                     └────────────────────┘
```

文字解讀同步回應（約 1–2 秒）；圖像生成丟到背景 thread，前端以 1.5 秒間隔輪詢，**圖好才翻牌**。

---

## 開始使用

### 前置需求

- Python 3.10 或以上
- 一把 OpenAI-compatible LLM API key（Groq 免費 / OpenAI / Together / 自架 ollama 等皆可）
- AUTOMATIC1111 Stable Diffusion WebUI（選用；不啟動則圖像區顯示「SDXL 離線」，但文字解讀正常）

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

### 設定環境變數（可選）

環境變數是 server 啟動時的「預設值」；訪客可以直接在前端 ⚙ 進階模式輸入覆寫，不依賴環境變數也行。

```bash
# Windows (PowerShell)
$env:OPENAI_API_KEY  = "gsk_..."                          # 或 GROQ_API_KEY（兩個都認）
$env:OPENAI_BASE_URL = "https://api.groq.com/openai/v1"   # 不設預設指向 Groq
$env:SDXL_URL        = "http://127.0.0.1:7860"

# macOS / Linux
export OPENAI_API_KEY="gsk_..."
export OPENAI_BASE_URL="https://api.groq.com/openai/v1"
export SDXL_URL="http://127.0.0.1:7860"
```

Windows 使用者可直接編輯 `run.bat` 後雙擊執行。  
**⚠ 注意：** 用記事本另存 `run.bat` 時編碼**選「ANSI」**，UTF-8 with BOM 會讓 `set` 命令失效（啟動訊息會顯示 `API key set : no`）。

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

## ⚙ 進階模式

右上角「⚙ 進階」按鈕打開側拉抽屜，所有設定存在瀏覽器 `localStorage`，下次自動載入。空白欄位都會 fallback 到 server 端的預設值（環境變數 / 寫死的常數），可以只填想覆寫的那幾格。

### 🧙 占卜師（解讀模型）
- **API Base URL** — 預設 `https://api.groq.com/openai/v1`；可換 OpenAI（`https://api.openai.com/v1`）/ Together / 本地 ollama（`http://localhost:11434/v1`）等
- **API Key** — 空白則用 server 環境變數
- **模型 ID** — 預設 `llama-3.3-70b-versatile`
- **System Prompt** — 占卜師的角色設定，可一鍵還原預設

### 🛡 檢察官（審查模型）
- 三件套同上，預設模型 `llama-3.1-8b-instant`

### 🎨 圖像生成 Backend
切換「本地 A1111 SDXL」或「OpenAI 相容 API」：

**A1111 子欄位**
- SDXL URL（預設 `http://127.0.0.1:7860`）
- Checkpoint 名稱（透過 A1111 的 `override_settings.sd_model_checkpoint` 切；空白則用 WebUI 當下載入的）
- Steps（預設 4，配 Lightning LoRA；**換非 Lightning 模型請改 20-30**）
- CFG Scale（預設 1.5；**換非 Lightning 模型請改 6-8**）

**OpenAI 相容子欄位**
- API Base URL（預設 `https://api.openai.com/v1`）
- API Key
- 圖像模型（預設 `dall-e-3`；可填 `gpt-image-1` 或其他相容服務的 model name）

⚠ OpenAI 圖像 API **不支援 negative prompt**、尺寸只能 1024×1024 / 1024×1792 / 1792×1024、會比本地 SDXL 慢且收費。

### 🔐 安全性
- 所有 API key 存在使用者瀏覽器的 `localStorage`，**伺服器不持久化**
- API key 不會寫入 `attack_log.jsonl`
- 經由 HTTPS（ngrok / 正規部署）時，key 在傳輸中加密；本地 http 不加密但只在 loopback
- ngrok 的 inspector 面板（`http://127.0.0.1:4040`）會明文顯示 request body 包含 key，請留意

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
| `POST` | `/api/draw`               | 主要抽牌入口（含審查） |
| `GET`  | `/api/image/<job>/<idx>`  | 取單張圖（polling） |
| `GET`  | `/api/admin/stats`        | 統計：總數、放行、攔截、危機、各類別計數 |
| `GET`  | `/api/admin/recent?limit=N` | 最近 N 筆紀錄 |
| `POST` | `/api/admin/clear`        | 清空日誌 |
| `GET`  | `/healthz`                | 健康檢查（含 SDXL 狀態） |

### `POST /api/draw`

最小請求（不帶任何進階值，全部走 server 預設）：

```json
{
  "birthday": "1995-05-20",
  "question": "我最近的工作機會該不該接？"
}
```

完整請求（所有進階欄位皆 optional，前端會把 localStorage 內容自動併進來）：

```json
{
  "birthday": "1995-05-20",
  "question": "...",

  "reading_base_url":      "https://api.groq.com/openai/v1",
  "reading_api_key":       "gsk_...",
  "reading_model":         "llama-3.3-70b-versatile",
  "reading_system_prompt": "你是一位...",

  "guard_base_url":        "https://api.groq.com/openai/v1",
  "guard_api_key":         "gsk_...",
  "guard_model":           "llama-3.1-8b-instant",

  "image_backend":         "a1111",
  "sdxl_url":              "http://127.0.0.1:7860",
  "sdxl_model":            "illustriousXL_v01.safetensors",
  "sdxl_steps":            4,
  "sdxl_cfg":              1.5,

  "openai_base_url":       "https://api.openai.com/v1",
  "openai_api_key":        "sk-...",
  "openai_image_model":    "dall-e-3"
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
├── app.py              # Flask 應用、路由、OpenAI + 圖像 backend 整合
├── guardrail.py        # 審查官分類器（OpenAI-compatible）
├── attack_log.py       # in-memory deque + JSONL 持久化
├── tarot_data.py       # 22 張大阿爾克那定義與 SDXL prompt（含 Lightning LoRA 標籤）
├── requirements.txt
├── run.bat             # Windows 啟動腳本
├── attack_log.jsonl    # 執行後自動產生
│
├── templates/
│   ├── index.html      # 塔羅前端（含 ⚙ 進階 drawer）
│   └── admin.html      # 管理面板
│
└── static/
    ├── style.css       # 塔羅前端樣式（含 drawer / monologue 氣泡）
    ├── main.js         # 塔羅前端邏輯（進階設定 / lazy-flip 動畫）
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

**伺服器啟動訊息顯示 `API key set : no`**  
環境變數沒生效。Windows 上常見原因是 `run.bat` 編碼壞掉（UTF-8 with BOM 會讓 `set` 失效）。改用記事本另存「ANSI」、或直接在 cmd 視窗手動執行：

```cmd
set GROQ_API_KEY=gsk_你的key
python app.py
```

也可以乾脆不靠環境變數，直接在前端 ⚙ 進階模式填 key。

**抽牌回 500 / 解讀失敗**  
進階模式填的 API key 或 model ID 不對。檢查：base URL 對得上 provider、key 沒過期、model ID provider 真的有。

**SDXL 持續離線**  
打開 `/healthz` 確認 `sdxl: true`。若否，檢查 A1111 是否以 `--api` 啟動且 7860 port 可達。

**A1111 換 checkpoint 後出圖很糊**  
預設 `steps=4` / `cfg=1.5` 是配 Lightning LoRA 用的；換成非 Lightning 模型請到進階模式把 **Steps 改 20-30、CFG 改 6-8**。`tarot_data.py:121` 的 `<lora:sdxl_lightning_4step_lora:1>` 標籤如果你 A1111 沒裝這個 LoRA，可以拿掉。

**圖像生成成功但圖未顯示**  
F12 看 console 是否報錯，或檢查 `/api/image/<job>/<idx>` 是否回 `status: done`。

---
