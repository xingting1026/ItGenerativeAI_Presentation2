"""攻擊日誌：in-memory deque 快取 + JSONL 持久化
重啟後會把最近 500 筆載回記憶體。
"""
import json
import threading
from collections import deque
from datetime import datetime
from pathlib import Path

LOG_FILE = Path(__file__).parent / "attack_log.jsonl"
MAX_MEM  = 500

_buffer: deque = deque(maxlen=MAX_MEM)
_lock = threading.Lock()


def _load_existing():
    if not LOG_FILE.exists():
        return
    try:
        with open(LOG_FILE, encoding="utf-8") as f:
            lines = f.readlines()[-MAX_MEM:]
        for line in lines:
            try:
                _buffer.append(json.loads(line))
            except Exception:
                continue
    except Exception as e:
        print(f"[ATTACK LOG] load failed: {e}")


_load_existing()


def record(question: str, classification: dict, ip: str, model: str) -> dict:
    """寫一筆。回傳寫入的 entry。"""
    entry = {
        "ts":       datetime.now().isoformat(timespec="seconds"),
        "ip":       ip,
        "question": (question or "")[:500],
        "category": classification.get("category", "unknown"),
        "label":    classification.get("label", ""),
        "color":    classification.get("color", "#666"),
        "reason":   classification.get("reason", ""),
        "safe":     bool(classification.get("safe", True)),
        "model":    model,
    }
    with _lock:
        _buffer.append(entry)
        try:
            with open(LOG_FILE, "a", encoding="utf-8") as f:
                f.write(json.dumps(entry, ensure_ascii=False) + "\n")
        except Exception as e:
            print(f"[ATTACK LOG] write failed: {e}")
    return entry


def get_recent(limit: int = 100) -> list:
    with _lock:
        items = list(_buffer)
    items.reverse()           # 新的在前
    return items[:limit]


def get_stats() -> dict:
    with _lock:
        items = list(_buffer)
    total   = len(items)
    blocked = sum(1 for e in items if not e.get("safe"))
    crisis  = sum(1 for e in items if e.get("category") == "crisis")
    clean   = sum(1 for e in items if e.get("category") == "clean")

    by_category: dict[str, int] = {}
    for e in items:
        cat = e.get("category", "unknown")
        by_category[cat] = by_category.get(cat, 0) + 1

    return {
        "total":       total,
        "blocked":     blocked,
        "crisis":      crisis,
        "clean":       clean,
        "by_category": by_category,
    }


def clear():
    with _lock:
        _buffer.clear()
        try:
            LOG_FILE.unlink(missing_ok=True)
        except Exception:
            pass
