"""Render app.js's view functions against a tiny DOM stub (no browser available yet)."""

import json
import pathlib

import quickjs

APP = (pathlib.Path(__file__).resolve().parents[1] / "app.js").read_text(encoding="utf-8")
APP = APP.replace(
    "  init();\n})();",
    "  window.__test = { itemNodes, parseMeetingMessage, state, syncControls, renderThread, TURN_CHOICES };\n  init();\n})();",
)

SHIM = r"""
class ClassList {
  constructor(node) { this.node = node; this.set = new Set(); }
  add(c) { this.set.add(c); }
  remove(c) { this.set.delete(c); }
  toggle(c, force) { const f = force === undefined ? !this.set.has(c) : !!force; if (f) this.set.add(c); else this.set.delete(c); return f; }
  contains(c) { return this.set.has(c); }
}
class TextNode {
  constructor(t) { this.nodeType = 3; this.text = String(t); }
  get textContent() { return this.text; }
}
class Node {
  constructor(tag) {
    this.nodeType = 1; this.tagName = (tag || "div").toUpperCase(); this.children = [];
    this._text = ""; this.classList = new ClassList(this); this.dataset = {}; this.attrs = {};
    this.hidden = false; this.disabled = false; this.style = {}; this.scrollTop = 0;
    this._listeners = {};
  }
  get className() { return Array.from(this.classList.set).join(" "); }
  set className(v) { this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this.children = []; this._text = String(v); }
  appendChild(n) { this.children.push(n); return n; }
  append() { for (const n of arguments) this.children.push(typeof n === "string" ? new TextNode(n) : n); }
  replaceChildren() { this.children = arguments.length ? Array.from(arguments) : []; this._text = ""; }
  get childElementCount() { return this.children.filter((c) => c.nodeType !== 3).length; }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  setAttribute(k, v) { this.attrs[k] = v; }
  getAttribute(k) { return this.attrs[k]; }
  querySelectorAll() { return []; }
  querySelector() { return null; }
  closest() { return null; }
  get scrollHeight() { return 100; }
  get clientHeight() { return 100; }
  get form() { return null; }
}
const nodes = {};
globalThis.document = {
  createElement: (t) => new Node(t),
  createTextNode: (t) => new TextNode(t),
  getElementById: (id) => (nodes[id] = nodes[id] || new Node("div")),
  querySelector: () => null,
  querySelectorAll: () => [],
};
globalThis.window = globalThis;
const store = {};
globalThis.sessionStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
globalThis.setTimeout = () => 0;
globalThis.clearTimeout = () => {};
globalThis.setInterval = () => 0;
globalThis.clearInterval = () => {};
globalThis.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
globalThis.serialize = function (node) {
  if (node.nodeType === 3) return { text: node.text };
  return { tag: node.tagName.toLowerCase(), cls: node.className, text: node._text || undefined, children: node.children.map(serialize) };
};
globalThis.window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com",
  RELAY_URL: "https://YOUR-SERVICE.onrender.com",
};
"""


def dump(node, depth=0):
    pad = "  " * depth
    if getattr(node, "nodeType", 1) == 3:
        return [f"{pad}#text {node.text!r}"]
    lines = [f'{pad}<{node.tagName.lower()} class="{node.className}">']
    for child in node.children:
        lines.extend(dump(child, depth + 1))
    return lines


def main():
    ctx = quickjs.Context()
    ctx.eval(SHIM)
    ctx.eval(APP)

    meeting_turn1 = {
        "id": "itm_1", "seq": 1, "source": "agent-room", "status": "done",
        "message": "[자동 회의 1/4] 12월 매장 이벤트\n\n[원래 지시]\n12월 매장 이벤트 기획안을 만들어 줘",
        "reply": "1) 크리스마스 요금제 상담 이벤트\n2) 기변 고객 리워드",
        "created_at": "2026-12-11T08:00:00Z", "replied_at": "2026-12-11T08:01:05Z",
        "meeting_id": "mtg_1", "turn_index": 1, "max_turns": 4, "turns_left": 3, "acked": False,
    }
    turn2 = dict(meeting_turn1, id="itm_2", seq=2, source="pickle", status="pending",
                 message="[자동 회의 2/4] 12월 매장 이벤트\n\n[상대 직전 답변 · 메타 뮤즈]\n1) 크리스마스 요금제 상담 이벤트",
                 reply=None, turn_index=2, turns_left=2)
    single = {
        "id": "itm_3", "seq": 3, "source": "web", "status": "done",
        "message": "이번 주 매장 일정 정리해 줘", "reply": "네, 정리했습니다.",
        "created_at": "2026-12-11T09:00:00Z", "replied_at": "2026-12-11T09:02:00Z",
        "meeting_id": None, "turn_index": 1, "max_turns": 1, "turns_left": 0, "acked": True,
    }
    gemini_turn = {
        "id": "itm_9", "seq": 9, "source": "gemini", "status": "done",
        "message": "[자동 회의 2/3] 12월 매장 이벤트\n\n[상대 직전 답변 · 메타 뮤즈]\n1) 크리스마스 요금제 상담 이벤트",
        "reply": "팩트: 지난해 12월 상담 전환율 18%. 리스크: 재고 3개뿐입니다.",
        "created_at": "2026-12-11T08:02:00Z", "replied_at": "2026-12-11T08:02:04Z",
        "meeting_id": "mtg_1", "turn_index": 2, "max_turns": 3, "turns_left": 1, "acked": False,
        "include_gemini": True,
    }

    for label, item in (
        ("meeting turn 1", meeting_turn1),
        ("meeting turn 2", turn2),
        ("gemini turn", gemini_turn),
        ("one question", single),
    ):
        raw = ctx.eval(
            f"JSON.stringify(window.__test.itemNodes({json.dumps(item, ensure_ascii=False)}).map(serialize))"
        )
        print(f"=== {label} ===")
        print(json.dumps(json.loads(raw), ensure_ascii=False, indent=1))
        print()

    parsed = ctx.eval(
        "JSON.stringify(window.__test.parseMeetingMessage("
        + json.dumps(meeting_turn1["message"], ensure_ascii=False)
        + "))"
    )
    print("parsed:", parsed)

    # --- gemini badge / colour -------------------------------------------
    raw = ctx.eval(
        f"JSON.stringify(window.__test.itemNodes({json.dumps(gemini_turn, ensure_ascii=False)}).map(serialize))"
    )
    nodes = json.loads(raw)
    assert nodes[0]["cls"] == "divider done", nodes[0]
    assert "제미나이 답변 완료" in nodes[0]["text"], nodes[0]
    assert nodes[1]["cls"] == "row gemini", nodes[1]
    assert "제미나이" in json.dumps(nodes[1], ensure_ascii=False)
    print("gemini badge: PASS (divider '제미나이 답변 완료', row class 'row gemini')")

    # --- 3·6·9 turn pills -------------------------------------------------
    pills = ctx.eval("JSON.stringify(window.__test.TURN_CHOICES || null)")
    assert json.loads(pills) == [3, 4, 6, 9], pills
    print("turn choices:", pills)


if __name__ == "__main__":
    main()
