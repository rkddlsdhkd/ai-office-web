/* AI 비서실 — GitHub Pages 정적 대시보드
 * 비밀값은 어디에도 두지 않습니다. 여기서 쓰는 값은 공개 값(Google 클라이언트 ID, 릴레이 주소)과
 * 로그인 후 서버가 발급한 세션 토큰(브라우저 sessionStorage에만 보관)뿐입니다.
 */
(function () {
  "use strict";

  const CFG = window.AI_OFFICE_CONFIG || {};
  const RELAY_URL = String(CFG.RELAY_URL || "").replace(/\/+$/, "");
  const CLIENT_ID = String(CFG.GOOGLE_CLIENT_ID || "");

  const TOKEN_KEY = "aiOffice.token";
  const EMAIL_KEY = "aiOffice.email";
  const MODE_KEY = "aiOffice.mode";
  const TURNS_KEY = "aiOffice.turns";
  const TARGET_KEY = "aiOffice.target";

  const OFFICE_POLL_MS = 25000;
  const ROOM_POLL_MS = 28000;

  const SPEAKER = {
    pickle: { name: "피클", emoji: "🥒", cls: "pickle" },
    muse: { name: "메타 뮤즈", emoji: "🎨", cls: "muse" },
    gemini: { name: "제미나이", emoji: "✨", cls: "gemini" },
    me: { name: "나", emoji: "🙂", cls: "me" },
  };

  const TURN_CHOICES = [3, 4, 6, 9];
  const DEFAULT_TURNS = 4;

  const state = {
    token: sessionStorage.getItem(TOKEN_KEY) || "",
    email: sessionStorage.getItem(EMAIL_KEY) || "",
    tab: "office",
    target: sessionStorage.getItem(TARGET_KEY) === "pickle" ? "pickle" : "muse",
    mode: sessionStorage.getItem(MODE_KEY) === "meeting" ? "meeting" : "single",
    gemini: null,
    turns: TURN_CHOICES.includes(Number(sessionStorage.getItem(TURNS_KEY)))
      ? Number(sessionStorage.getItem(TURNS_KEY))
      : DEFAULT_TURNS,
    office: [],
    room: [],
    officeAcked: new Set(),
    roomAcked: new Set(),
    lastSeq: 0,
    timer: null,
    busy: false,
  };

  const $ = (id) => document.getElementById(id);

  const dom = {
    login: $("login-screen"),
    loginMessage: $("login-message"),
    gsiButton: $("gsi-button"),
    app: $("app-screen"),
    meEmail: $("me-email"),
    logout: $("logout"),
    tabs: Array.from(document.querySelectorAll(".tab")),
    panelOffice: $("tab-office"),
    panelRoom: $("tab-room"),
    targetSeg: $("target-seg"),
    officeThread: $("office-thread"),
    officeForm: $("office-form"),
    officeInput: $("office-input"),
    officeStatus: $("office-status"),
    modeSeg: $("mode-seg"),
    turnPills: $("turn-pills"),
    pillsNote: document.querySelector(".pills-note"),
    geminiChip: $("gemini-chip"),
    roomThread: $("room-thread"),
    roomForm: $("room-form"),
    roomInput: $("room-input"),
    roomStatus: $("room-status"),
    roomHint: $("room-hint"),
    clearRoom: $("clear-room"),
    undoClear: $("undo-clear"),
    toast: $("toast"),
  };

  let clearedSnapshot = null;
  let toastTimer = null;
  let eventsBound = false;

  // ---------------------------------------------------------------- utils
  function notConfigured() {
    return (
      !RELAY_URL ||
      !CLIENT_ID ||
      RELAY_URL.indexOf("YOUR-SERVICE") !== -1 ||
      CLIENT_ID.indexOf("YOUR_GOOGLE_CLIENT_ID") !== -1
    );
  }

  function showLoginMessage(text) {
    if (!text) {
      dom.loginMessage.hidden = true;
      dom.loginMessage.textContent = "";
      return;
    }
    dom.loginMessage.hidden = false;
    dom.loginMessage.textContent = text;
  }

  function toast(text) {
    dom.toast.hidden = false;
    dom.toast.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.hidden = true;
    }, 3600);
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function timeLabel(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  }

  function speakerFor(source) {
    if (source === "pickle") return SPEAKER.pickle;
    if (source === "gemini") return SPEAKER.gemini;
    return SPEAKER.muse;
  }

  function parseMeetingMessage(message) {
    const match = /^\[자동 회의 (\d+)\/(\d+)\]\s*([^\n]*)\n+([\s\S]*)$/.exec(message || "");
    if (!match) return { topic: null, body: message || "", index: null, max: null };
    const body = match[4].replace(/^\[원래 지시\]\n?/, "").trim();
    return { topic: match[3].trim(), body, index: Number(match[1]), max: Number(match[2]) };
  }

  function nearBottom(node) {
    return node.scrollHeight - node.scrollTop - node.clientHeight < 80;
  }

  function scrollToBottom(node) {
    node.scrollTop = node.scrollHeight;
  }

  // ------------------------------------------------------------------ api
  async function api(path, options) {
    const opts = Object.assign({ method: "GET" }, options || {});
    opts.headers = Object.assign({}, opts.headers || {});
    if (state.token) opts.headers.Authorization = `Bearer ${state.token}`;
    if (opts.body) opts.headers["Content-Type"] = "application/json";

    let response;
    try {
      response = await fetch(`${RELAY_URL}${path}`, opts);
    } catch (error) {
      throw new Error("릴레이 서버에 닿지 않아요. 잠시 뒤 다시 시도해 주세요.");
    }

    if (response.status === 401) {
      logout("세션이 만료됐어요. 다시 로그인해 주세요.");
      throw new Error("unauthorized");
    }

    let body = null;
    try {
      body = await response.json();
    } catch (error) {
      body = null;
    }

    if (!response.ok) {
      const detail = (body && body.detail) || `요청이 실패했어요 (${response.status})`;
      throw new Error(typeof detail === "string" ? detail : "요청이 실패했어요.");
    }
    return body || {};
  }

  // ---------------------------------------------------------------- login
  function mountGoogleButton() {
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      const google = window.google;
      if (google && google.accounts && google.accounts.id) {
        clearInterval(timer);
        google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: onGoogleCredential,
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        google.accounts.id.renderButton(dom.gsiButton, {
          type: "standard",
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "signin_with",
          locale: "ko",
          width: 280,
        });
      } else if (attempts > 40) {
        clearInterval(timer);
        showLoginMessage("Google 로그인을 불러오지 못했어요. 새로고침해 주세요.");
      }
    }, 250);
  }

  async function onGoogleCredential(response) {
    if (!response || !response.credential) return;
    showLoginMessage("");
    try {
      const result = await api("/api/auth/google", {
        method: "POST",
        body: JSON.stringify({ credential: response.credential }),
      });
      state.token = result.token;
      state.email = result.email || "";
      sessionStorage.setItem(TOKEN_KEY, state.token);
      sessionStorage.setItem(EMAIL_KEY, state.email);
      startApp();
    } catch (error) {
      showLoginMessage(
        error.message === "허용되지 않은 계정입니다."
          ? error.message
          : error.message === "unauthorized"
            ? "로그인에 실패했어요. 다시 시도해 주세요."
            : error.message
      );
    }
  }

  function logout(message) {
    if (!state.token && dom.app.hidden) return;
    state.token = "";
    state.email = "";
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EMAIL_KEY);
    clearTimeout(state.timer);
    state.timer = null;
    dom.app.hidden = true;
    dom.login.hidden = false;
    dom.gsiButton.replaceChildren();
    showLoginMessage(message || "");
    mountGoogleButton();
  }

  // --------------------------------------------------------------- render
  function bubbleRow(kind, text, opts) {
    const options = opts || {};
    const who = SPEAKER[kind];
    const row = el("div", `row ${who.cls}`);
    row.append(el("div", "avatar", who.emoji));

    const stack = el("div", "stack");
    const meta = el("div", "meta");
    meta.append(el("span", "name", who.name));
    if (options.badge) meta.append(el("span", "badge", options.badge));
    stack.append(meta);

    const bubble = el("div", "bubble");
    if (options.topic) bubble.append(el("span", "topic", `주제 · ${options.topic}`));
    bubble.append(document.createTextNode(text || ""));
    stack.append(bubble);

    if (options.time) stack.append(el("div", "time", options.time));
    row.append(stack);
    return row;
  }

  function dividerNode(item) {
    const who = speakerFor(item.source);
    const done = item.status === "done";
    const label = done
      ? `🤝 회의 ${item.turn_index}/${item.max_turns} · ${who.name} 답변 완료`
      : `🤝 회의 ${item.turn_index}/${item.max_turns} · ${who.name}에게 전달 중`;
    return el("div", done ? "divider done" : "divider", label);
  }

  function itemNodes(item) {
    const nodes = [];
    const isMeeting = Number(item.max_turns) > 1;

    if (isMeeting && Number(item.turn_index) >= 2) {
      nodes.push(dividerNode(item));
    } else {
      const parsed = isMeeting
        ? parseMeetingMessage(item.message)
        : { topic: null, body: item.message, index: 1, max: item.max_turns };
      const badge = isMeeting ? `회의 ${item.turn_index}/${item.max_turns}` : "";
      nodes.push(
        bubbleRow("me", parsed.body, {
          topic: isMeeting ? parsed.topic : null,
          badge,
          time: timeLabel(item.created_at),
        })
      );
    }

    if (item.reply) {
      const who = speakerFor(item.source);
      const badge = isMeeting ? `회의 ${item.turn_index}/${item.max_turns}` : "";
      nodes.push(
        bubbleRow(who.cls, item.reply, { badge, time: timeLabel(item.replied_at) })
      );
    }
    return nodes;
  }

  function renderThread(thread, items) {
    const stick = nearBottom(thread) || thread.childElementCount === 0;
    thread.replaceChildren();
    items.forEach((item) => itemNodes(item).forEach((node) => thread.append(node)));
    if (stick) scrollToBottom(thread);
  }

  function updateStatus() {
    const officePending = state.office.some((item) => item.status === "pending");
    const roomPending = state.room.some((item) => item.status === "pending");
    dom.officeStatus.hidden = !officePending;
    dom.roomStatus.hidden = !roomPending;
  }

  function updateRoomHint() {
    dom.roomHint.textContent =
      state.mode === "meeting" ? `${state.turns}턴 회의 · 뮤즈·제미나이·피클` : "1회 질문";
  }

  function updateGeminiChip() {
    if (!dom.geminiChip) return;
    if (state.gemini === true) {
      dom.geminiChip.hidden = false;
      dom.geminiChip.classList.remove("off");
      dom.geminiChip.textContent = "✨ 제미나이 연결됨 — 뮤즈 → 제미나이 → 피클 3자 토론";
    } else if (state.gemini === false) {
      dom.geminiChip.hidden = false;
      dom.geminiChip.classList.add("off");
      dom.geminiChip.textContent = "제미나이 키가 아직 없어 뮤즈·피클 2자로 진행해요.";
    } else {
      dom.geminiChip.hidden = true;
    }
  }

  async function checkGemini() {
    try {
      const response = await fetch(`${RELAY_URL}/healthz`);
      const body = await response.json();
      state.gemini = Boolean(body && body.gemini);
    } catch (error) {
      state.gemini = null;
    }
    updateGeminiChip();
  }

  function updatePlaceholders() {
    dom.officeInput.placeholder =
      state.target === "pickle"
        ? "피클에게 한 가지 질문을 적어 주세요"
        : "메타 뮤즈에게 한 가지 질문을 적어 주세요";
    dom.roomInput.placeholder =
      state.mode === "meeting"
        ? `회의 주제를 적어 주세요 (${state.turns}턴)`
        : "메타 뮤즈에게 한 가지 질문을 적어 주세요";
  }

  function syncControls() {
    dom.targetSeg.querySelectorAll(".seg").forEach((button) => {
      button.classList.toggle("active", button.dataset.target === state.target);
    });
    dom.modeSeg.querySelectorAll(".seg").forEach((button) => {
      button.classList.toggle("active", button.dataset.mode === state.mode);
    });
    dom.turnPills.hidden = state.mode !== "meeting";
    if (dom.pillsNote) dom.pillsNote.hidden = state.mode !== "meeting";
    dom.turnPills.querySelectorAll(".pill").forEach((button) => {
      button.classList.toggle("active", Number(button.dataset.turns) === state.turns);
    });
    updatePlaceholders();
    updateRoomHint();
  }

  // --------------------------------------------------------------- polling
  function schedulePoll() {
    clearTimeout(state.timer);
    if (!state.token) return;
    const delay = state.tab === "office" ? OFFICE_POLL_MS : ROOM_POLL_MS;
    state.timer = setTimeout(poll, delay);
  }

  async function poll() {
    try {
      if (state.tab === "office") await pollOffice(true);
      else await pollRoom();
    } catch (error) {
      if (error.message !== "unauthorized") toast(error.message);
    }
    schedulePoll();
  }

  async function pollOffice(acknowledge) {
    const result = await api("/api/muse-chat/replies?limit=50");
    const incoming = (result.items || []).filter((item) => !item.meeting_id);
    if (!incoming.length) {
      updateStatus();
      return;
    }

    const byId = new Map(state.office.map((item) => [item.id, item]));
    incoming.forEach((item) => byId.set(item.id, item));
    state.office = Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
    renderThread(dom.officeThread, state.office);
    updateStatus();

    if (acknowledge !== false) {
      const ids = incoming
        .filter((item) => item.status === "done" && !item.acked && !state.officeAcked.has(item.id))
        .map((item) => item.id);
      if (ids.length) {
        ids.forEach((id) => state.officeAcked.add(id));
        try {
          await api("/api/muse-chat/ack", {
            method: "POST",
            body: JSON.stringify({ ids }),
          });
        } catch (error) {
          /* ack 실패는 화면 표시를 막지 않습니다. 다음 폴링에서 다시 시도합니다. */
        }
      }
    }
  }

  async function pollRoom() {
    const query = state.lastSeq
      ? `/api/agent-chat/feed?since=${state.lastSeq}&limit=100`
      : "/api/agent-chat/feed?limit=100";

    const result = await api(query);
    const items = result.items || [];
    if (result.last_seq != null) {
      state.lastSeq = Math.max(state.lastSeq, Number(result.last_seq) || 0);
    }
    if (!items.length) {
      updateStatus();
      return;
    }

    const byId = new Map(state.room.map((item) => [item.id, item]));
    items.forEach((item) => byId.set(item.id, item));
    state.room = Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
    renderThread(dom.roomThread, state.room);
    updateStatus();
    acknowledgeRoom();
  }

  async function acknowledgeRoom() {
    const ids = state.room
      .filter((item) => item.status === "done" && !item.acked && !state.roomAcked.has(item.id))
      .map((item) => item.id);
    if (!ids.length) return;
    ids.forEach((id) => state.roomAcked.add(id));
    try {
      await api("/api/muse-chat/ack", { method: "POST", body: JSON.stringify({ ids }) });
    } catch (error) {
      /* 표시에는 영향이 없습니다. */
    }
  }

  // ------------------------------------------------------------------ send
  async function sendFromOffice(event) {
    event.preventDefault();
    const text = dom.officeInput.value.trim();
    if (!text || state.busy) return;

    state.busy = true;
    const button = dom.officeForm.querySelector(".send-button");
    button.disabled = true;
    try {
      const result = await api("/api/muse-chat/send", {
        method: "POST",
        body: JSON.stringify({ message: text, target: state.target, meeting_turns: 1 }),
      });
      const item = result.item;
      const byId = new Map(state.office.map((entry) => [entry.id, entry]));
      byId.set(item.id, item);
      state.office = Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
      renderThread(dom.officeThread, state.office);
      updateStatus();
      dom.officeInput.value = "";
      setTimeout(() => poll().catch(() => {}), 2500);
    } catch (error) {
      if (error.message !== "unauthorized") toast(error.message);
    } finally {
      state.busy = false;
      button.disabled = false;
    }
  }

  async function sendFromRoom(event) {
    event.preventDefault();
    const text = dom.roomInput.value.trim();
    if (!text || state.busy) return;

    state.busy = true;
    const button = dom.roomForm.querySelector(".send-button");
    button.disabled = true;
    try {
      const meetingTurns = state.mode === "meeting" ? state.turns : 1;
      const result = await api("/api/muse-chat/send", {
        method: "POST",
        body: JSON.stringify({ message: text, target: "muse", meeting_turns: meetingTurns }),
      });
      const item = result.item;
      const byId = new Map(state.room.map((entry) => [entry.id, entry]));
      byId.set(item.id, item);
      state.room = Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
      state.lastSeq = Math.max(state.lastSeq, Number(item.seq) || 0);
      renderThread(dom.roomThread, state.room);
      updateStatus();
      dom.roomInput.value = "";
      scrollToBottom(dom.roomThread);
      setTimeout(() => poll().catch(() => {}), 2500);
    } catch (error) {
      if (error.message !== "unauthorized") toast(error.message);
    } finally {
      state.busy = false;
      button.disabled = false;
    }
  }

  // ------------------------------------------------------------------- UI
  function setTab(tab) {
    state.tab = tab;
    dom.tabs.forEach((button) => {
      const active = button.dataset.tab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    dom.panelOffice.hidden = tab !== "office";
    dom.panelRoom.hidden = tab !== "room";
    updateStatus();

    if (tab === "office") {
      pollOffice().catch((error) => {
        if (error.message !== "unauthorized") toast(error.message);
      });
    } else {
      pollRoom().catch((error) => {
        if (error.message !== "unauthorized") toast(error.message);
      });
    }
    schedulePoll();
  }

  function bindEvents() {
    if (eventsBound) return;
    eventsBound = true;

    dom.tabs.forEach((button) => {
      button.addEventListener("click", () => {
        if (button.dataset.tab !== state.tab) setTab(button.dataset.tab);
      });
    });

    dom.logout.addEventListener("click", () => logout(""));

    dom.targetSeg.addEventListener("click", (event) => {
      const button = event.target.closest(".seg");
      if (!button) return;
      state.target = button.dataset.target === "pickle" ? "pickle" : "muse";
      sessionStorage.setItem(TARGET_KEY, state.target);
      syncControls();
    });

    dom.modeSeg.addEventListener("click", (event) => {
      const button = event.target.closest(".seg");
      if (!button) return;
      state.mode = button.dataset.mode === "meeting" ? "meeting" : "single";
      sessionStorage.setItem(MODE_KEY, state.mode);
      syncControls();
    });

    dom.turnPills.addEventListener("click", (event) => {
      const button = event.target.closest(".pill");
      if (!button) return;
      const turns = Number(button.dataset.turns);
      if (TURN_CHOICES.includes(turns)) {
        state.turns = turns;
        sessionStorage.setItem(TURNS_KEY, String(turns));
        syncControls();
      }
    });

    dom.officeForm.addEventListener("submit", sendFromOffice);
    dom.roomForm.addEventListener("submit", sendFromRoom);

    [dom.officeInput, dom.roomInput].forEach((input) => {
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          input.form.requestSubmit();
        }
      });
    });

    dom.clearRoom.addEventListener("click", () => {
      if (!state.room.length) return;
      clearedSnapshot = state.room.slice();
      state.room = [];
      dom.roomThread.replaceChildren();
      dom.undoClear.disabled = false;
      updateStatus();
      toast("화면에서만 정리했어요. 서버 기록은 그대로예요.");
    });

    dom.undoClear.addEventListener("click", () => {
      if (!clearedSnapshot) return;
      state.room = clearedSnapshot;
      clearedSnapshot = null;
      dom.undoClear.disabled = true;
      renderThread(dom.roomThread, state.room);
      updateStatus();
    });
  }

  // ----------------------------------------------------------------- boot
  async function startApp() {
    clearTimeout(state.timer);
    dom.login.hidden = true;
    dom.app.hidden = false;
    dom.meEmail.textContent = state.email;
    syncControls();
    bindEvents();
    checkGemini();

    setTab(state.tab);
  }

  function init() {
    if (notConfigured()) {
      showLoginMessage(
        "설정이 필요해요 — config.js의 GOOGLE_CLIENT_ID와 RELAY_URL을 실제 값으로 채운 뒤 다시 열어 주세요."
      );
      return;
    }
    if (state.token) {
      startApp();
      return;
    }
    mountGoogleButton();
  }

  init();
})();
