(() => {
  const ROOT_ID = "teb-root";
  const MAX_BAR = 48;
  const MAX_RECENTS = 24;
  const RESERVED = new Set([
    "directory",
    "videos",
    "settings",
    "subscriptions",
    "inventory",
    "drops",
    "wallet",
    "jobs",
    "turbo",
    "prime",
    "search",
    "downloads",
    "p",
    "u",
    "login",
    "signup",
    "popout",
    "moderator",
    "embed",
    "clips",
  ]);

  const FALLBACK_TWITCH = [
    ["Kappa", "25"],
    ["LUL", "425618"],
    ["PogChamp", "305954156"],
    ["Kreygasm", "41"],
    ["4Head", "354"],
    ["ResidentSleeper", "245"],
    ["CoolCat", "58127"],
    ["Jebaited", "114836"],
    ["cmonBruh", "84608"],
    ["KappaPride", "55338"],
  ];

  const state = {
    channel: null,
    twitchId: null,
    emotes: [],
    pins: [],
    recents: [],
    settings: { clickToSend: true },
    pickerOpen: false,
    tab: "all",
    query: "",
    loading: false,
    error: "",
  };

  let injectTimer = 0;
  let lastUrl = "";

  init();

  function init() {
    lastUrl = location.href;
    const obs = new MutationObserver(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        onRouteChange();
      }
      scheduleInject();
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    onRouteChange();
    scheduleInject();
  }

  function onRouteChange() {
    const channel = getChannelLogin();
    if (channel === state.channel) return;
    state.channel = channel;
    state.twitchId = null;
    state.emotes = [];
    state.pins = [];
    state.recents = [];
    state.pickerOpen = false;
    state.query = "";
    if (channel) loadChannel(channel);
    else removeRoot();
  }

  function scheduleInject() {
    clearTimeout(injectTimer);
    injectTimer = setTimeout(ensureBar, 200);
  }

  function getChannelLogin() {
    const parts = location.pathname.split("/").filter(Boolean);
    if (!parts.length) return null;
    if (parts[0] === "popout" && parts[1]) return parts[1].toLowerCase();
    if (parts[0] === "moderator" && parts[1]) return parts[1].toLowerCase();
    if (parts[0] === "embed" && parts[1]) return parts[1].toLowerCase();
    if (RESERVED.has(parts[0])) return null;
    return parts[0].toLowerCase();
  }

  function api(url) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "TEB_FETCH", url }, (res) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!res?.ok) {
          reject(new Error(res?.error || `HTTP ${res?.status || "?"}`));
          return;
        }
        resolve(res.data);
      });
    });
  }

  function storageGet(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  function storageSet(obj) {
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
  }

  async function loadChannel(channel) {
    state.loading = true;
    state.error = "";
    render();
    try {
      const stored = await storageGet(["settings", "pins", "recents"]);
      state.settings = { clickToSend: true, ...(stored.settings || {}) };
      state.pins = stored.pins?.[channel] || [];
      state.recents = stored.recents?.[channel] || [];
      const emotes = await fetchAllEmotes(channel);
      state.emotes = emotes;
      state.loading = false;
      render();
    } catch (err) {
      state.loading = false;
      state.error = "Could not load emotes.";
      console.warn("[Twitch Emote Bar]", err);
      render();
    }
  }

  async function fetchAllEmotes(channel) {
    const list = [];
    const seen = new Set();

    const add = (emote) => {
      if (!emote?.name || !emote.url) return;
      const key = `${emote.source}:${emote.id || emote.name}`;
      if (seen.has(key) || seen.has(emote.name.toLowerCase())) return;
      seen.add(key);
      seen.add(emote.name.toLowerCase());
      list.push({ ...emote, key });
    };

    FALLBACK_TWITCH.forEach(([name, id]) => {
      add({
        id,
        name,
        url: twitchUrl(id),
        source: "twitch",
        scope: "global",
      });
    });

    const id = await resolveTwitchId(channel);
    state.twitchId = id;

    const jobs = [
      loadSevenTvGlobal(add),
      loadBttvGlobal(add),
      loadFfzGlobal(add),
      loadTwitchGlobals(add),
    ];
    if (id) {
      jobs.push(loadSevenTvChannel(id, add));
      jobs.push(loadBttvChannel(id, add));
      jobs.push(loadTwitchChannel(id, add));
    }
    jobs.push(loadFfzRoom(channel, add));

    await Promise.allSettled(jobs);
    return list;
  }

  async function resolveTwitchId(channel) {
    try {
      const ffz = await api(`https://api.frankerfacez.com/v1/room/${encodeURIComponent(channel)}`);
      const id = ffz?.room?.twitch_id || ffz?.room?._id;
      if (id) return String(id);
    } catch {
      /* try next */
    }
    try {
      const ivr = await api(`https://api.ivr.fi/v2/twitch/user?login=${encodeURIComponent(channel)}`);
      const user = Array.isArray(ivr) ? ivr[0] : ivr;
      if (user?.id) return String(user.id);
    } catch {
      /* ignore */
    }
    return null;
  }

  async function loadSevenTvGlobal(add) {
    const data = await api("https://7tv.io/v3/emote-sets/global");
    (data?.emotes || []).forEach((emote) => add(fromSevenTv(emote, "global")));
  }

  async function loadSevenTvChannel(id, add) {
    const data = await api(`https://7tv.io/v3/users/twitch/${encodeURIComponent(id)}`);
    const emotes = data?.emote_set?.emotes || [];
    emotes.forEach((emote) => add(fromSevenTv(emote, "channel")));
  }

  function fromSevenTv(emote, scope) {
    const id = emote.id || emote.data?.id;
    const host = emote.data?.host || emote.host;
    let url = id ? `https://cdn.7tv.app/emote/${id}/2x.webp` : "";
    if (host?.url) {
      const base = host.url.startsWith("//") ? `https:${host.url}` : host.url;
      const file =
        (host.files || []).find((f) => f.name === "2x.webp") ||
        (host.files || []).find((f) => String(f.name).startsWith("2x"));
      url = `${base}/${file ? file.name : "2x.webp"}`;
    }
    return {
      id,
      name: emote.name,
      url,
      source: "7tv",
      scope,
    };
  }

  async function loadBttvGlobal(add) {
    const data = await api("https://api.betterttv.net/3/cached/emotes/global");
    (Array.isArray(data) ? data : []).forEach((emote) => {
      add({
        id: emote.id,
        name: emote.code,
        url: `https://cdn.betterttv.net/emote/${emote.id}/2x`,
        source: "bttv",
        scope: "global",
      });
    });
  }

  async function loadBttvChannel(id, add) {
    const data = await api(`https://api.betterttv.net/3/cached/users/twitch/${encodeURIComponent(id)}`);
    [...(data?.channelEmotes || []), ...(data?.sharedEmotes || [])].forEach((emote) => {
      add({
        id: emote.id,
        name: emote.code,
        url: `https://cdn.betterttv.net/emote/${emote.id}/2x`,
        source: "bttv",
        scope: "channel",
      });
    });
  }

  async function loadFfzRoom(channel, add) {
    const data = await api(`https://api.frankerfacez.com/v1/room/${encodeURIComponent(channel)}`);
    Object.values(data?.sets || {}).forEach((set) => {
      (set.emoticons || []).forEach((emote) => add(fromFfz(emote, "channel")));
    });
  }

  async function loadFfzGlobal(add) {
    const data = await api("https://api.frankerfacez.com/v1/set/global");
    Object.values(data?.sets || {}).forEach((set) => {
      (set.emoticons || []).forEach((emote) => add(fromFfz(emote, "global")));
    });
  }

  function fromFfz(emote, scope) {
    const urls = emote.urls || {};
    const raw = urls["2"] || urls["4"] || urls["1"] || "";
    const url = raw.startsWith("//") ? `https:${raw}` : raw;
    return {
      id: String(emote.id),
      name: emote.name,
      url,
      source: "ffz",
      scope,
    };
  }

  async function loadTwitchGlobals(add) {
    const data = await api("https://api.twitchemotes.com/api/v4/channels/0");
    (data?.emotes || []).slice(0, 80).forEach((emote) => {
      add({
        id: String(emote.id),
        name: emote.code || emote.name,
        url: twitchUrl(emote.id),
        source: "twitch",
        scope: "global",
      });
    });
  }

  async function loadTwitchChannel(id, add) {
    const data = await api(`https://api.twitchemotes.com/api/v4/channels/${encodeURIComponent(id)}`);
    (data?.emotes || []).forEach((emote) => {
      add({
        id: String(emote.id),
        name: emote.code || emote.name,
        url: twitchUrl(emote.id),
        source: "twitch",
        scope: "channel",
      });
    });
  }

  function twitchUrl(id) {
    return `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/2.0`;
  }

  function barEmotes() {
    const used = new Set();
    const out = [];
    const push = (emote) => {
      if (!emote || used.has(emote.key || emote.name)) return;
      used.add(emote.key || emote.name);
      out.push(emote);
    };
    state.recents.forEach(push);
    state.pins.forEach(push);

    const ownCount = state.recents.length + state.pins.length;
    if (ownCount < 6) {
      state.emotes
        .filter((e) => e.scope === "channel")
        .slice(0, 8 - ownCount)
        .forEach(push);
    }
    if (out.length < 4) {
      state.emotes.filter((e) => e.source === "twitch").slice(0, 6).forEach(push);
    }
    return out.slice(0, MAX_BAR);
  }

  function pickerEmotes() {
    const q = state.query.trim().toLowerCase();
    return state.emotes.filter((emote) => {
      if (state.tab === "fav" && !state.pins.some((p) => p.key === emote.key)) return false;
      if (state.tab === "channel" && emote.scope !== "channel") return false;
      if (state.tab === "global" && emote.scope !== "global") return false;
      if (q && !emote.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function getChatContainer() {
    return (
      document.querySelector(".chat-input") ||
      document.querySelector('[data-test-selector="chat-input"]') ||
      document.querySelector('[data-a-target="chat-input"]')?.closest(".chat-input")
    );
  }

  function getChatEditor() {
    const root = document.querySelector('[data-a-target="chat-input"]');
    if (!root) return null;
    return (
      root.querySelector("textarea") ||
      root.querySelector('[contenteditable="true"]') ||
      root.querySelector('[role="textbox"]') ||
      (root.matches("textarea, [contenteditable='true'], [role='textbox']") ? root : null)
    );
  }

  function ensureBar() {
    if (!state.channel) return;
    const container = getChatContainer();
    if (!container) return;
    let root = document.getElementById(ROOT_ID);
    if (!root) {
      root = document.createElement("div");
      root.id = ROOT_ID;
      container.insertBefore(root, container.firstChild);
      render();
      return;
    }
    if (root.parentElement !== container) {
      container.insertBefore(root, container.firstChild);
    }
    if (!root.childElementCount) render();
  }

  function removeRoot() {
    document.getElementById(ROOT_ID)?.remove();
  }

  function render() {
    const container = getChatContainer();
    if (!container) return;
    let root = document.getElementById(ROOT_ID);
    if (!root) {
      root = document.createElement("div");
      root.id = ROOT_ID;
      container.insertBefore(root, container.firstChild);
    }

    root.innerHTML = "";
    const wrap = el("div", { class: "teb-wrap" });

    if (state.pickerOpen) wrap.appendChild(renderPicker());
    wrap.appendChild(renderBar());
    root.appendChild(wrap);
  }

  function renderBar() {
    const bar = el("div", { class: "teb-bar" });
    const scroller = el("div", { class: "teb-scroller", role: "list" });
    scroller.addEventListener("wheel", (event) => {
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        scroller.scrollLeft += event.deltaY;
        event.preventDefault();
      }
    }, { passive: false });

    if (state.loading && !state.emotes.length) {
      scroller.appendChild(el("div", { class: "teb-hint" }, "Loading emotes…"));
    } else if (state.error && !state.emotes.length) {
      const retry = el("button", { class: "teb-text-btn", type: "button" }, "Retry");
      retry.addEventListener("click", () => state.channel && loadChannel(state.channel));
      scroller.appendChild(el("div", { class: "teb-hint" }, state.error + " "));
      scroller.appendChild(retry);
    } else {
      barEmotes().forEach((emote) => scroller.appendChild(emoteButton(emote, false)));
      if (!barEmotes().length) {
        scroller.appendChild(el("div", { class: "teb-hint" }, "Open + and click an emote."));
      }
    }

    const plus = el("button", { class: "teb-plus", type: "button", title: "Search emotes" }, "+");
    plus.addEventListener("click", () => {
      state.pickerOpen = !state.pickerOpen;
      render();
      if (state.pickerOpen) rootQuery(".teb-search")?.focus();
    });

    bar.appendChild(scroller);
    bar.appendChild(plus);
    return bar;
  }

  function renderPicker() {
    const panel = el("div", { class: "teb-picker" });
    const head = el("div", { class: "teb-picker-head" });
    const search = el("input", {
      class: "teb-search",
      type: "search",
      placeholder: "Search emotes… e.g. KEKW, LUL, peepo",
      value: state.query,
    });
    search.addEventListener("input", () => {
      state.query = search.value;
      refreshGrid();
    });

    const close = el("button", { class: "teb-close", type: "button", title: "Close" }, "×");
    close.addEventListener("click", () => {
      state.pickerOpen = false;
      render();
    });

    head.appendChild(search);
    head.appendChild(close);

    const tabs = el("div", { class: "teb-tabs" });
    [
      ["all", "All"],
      ["fav", "Favorites"],
      ["channel", "Channel"],
      ["global", "Global"],
    ].forEach(([id, label]) => {
      const btn = el("button", { class: `teb-tab${state.tab === id ? " is-active" : ""}`, type: "button" }, label);
      btn.addEventListener("click", () => {
        state.tab = id;
        render();
        rootQuery(".teb-search")?.focus();
      });
      tabs.appendChild(btn);
    });

    const help = el(
      "div",
      { class: "teb-help" },
      "Click sends · Shift+click inserts · Right-click pins"
    );

    const grid = el("div", { class: "teb-grid" });
    fillGrid(grid);

    panel.appendChild(head);
    panel.appendChild(tabs);
    panel.appendChild(help);
    panel.appendChild(grid);
    return panel;
  }

  function refreshGrid() {
    const grid = rootQuery(".teb-grid");
    if (!grid) return;
    grid.innerHTML = "";
    fillGrid(grid);
  }

  function fillGrid(grid) {
    const items = pickerEmotes();
    if (!items.length) {
      grid.appendChild(el("div", { class: "teb-empty" }, "No emotes found."));
      return;
    }
    items.slice(0, 400).forEach((emote) => grid.appendChild(emoteButton(emote, true)));
  }

  function emoteButton(emote, inPicker) {
    const pinned = state.pins.some((p) => p.key === emote.key);
    const btn = el("button", {
      class: `teb-emote${pinned ? " is-pinned" : ""}`,
      type: "button",
      "data-name": emote.name,
    });
    btn.style.backgroundImage = `url("${String(emote.url).replace(/"/g, "%22")}")`;
    if (pinned && !inPicker) btn.appendChild(el("span", { class: "teb-pin-dot" }));

    const activate = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.button != null && event.button !== 0) return;
      const insertOnly = event.shiftKey || !state.settings.clickToSend;
      useEmote(emote, !insertOnly);
    };
    btn.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    }, true);
    btn.addEventListener("click", activate, true);
    btn.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      togglePin(emote);
    }, true);
    return btn;
  }

  async function useEmote(emote, send) {
    bumpRecent(emote);
    const ok = await writeChat(emote.name, send);
    if (!ok) {
      flashHint("Chat input not found. Click the chat box once.");
    }
  }

  function bumpRecent(emote) {
    state.recents = [emote, ...state.recents.filter((item) => item.key !== emote.key)].slice(0, MAX_RECENTS);
    render();
    requestAnimationFrame(() => {
      rootQuery(".teb-scroller")?.scrollTo({ left: 0, behavior: "smooth" });
      rootQuery(".teb-emote")?.classList.add("is-fresh");
    });
    persistRecents();
  }

  async function persistRecents() {
    if (!state.channel) return;
    const stored = await storageGet(["recents"]);
    const recents = stored.recents || {};
    recents[state.channel] = state.recents;
    await storageSet({ recents });
  }

  async function togglePin(emote) {
    const exists = state.pins.some((p) => p.key === emote.key);
    state.pins = exists
      ? state.pins.filter((p) => p.key !== emote.key)
      : [emote, ...state.pins];
    const stored = await storageGet(["pins"]);
    const pins = stored.pins || {};
    pins[state.channel] = state.pins;
    await storageSet({ pins });
    render();
  }

  function pageCall(type, text) {
    return new Promise((resolve) => {
      const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const timer = setTimeout(() => {
        window.removeEventListener("message", onResult);
        resolve({ ok: false, error: "timeout" });
      }, 1500);
      const onResult = (event) => {
        if (event.source !== window) return;
        const data = event.data;
        if (!data || data.source !== "teb-result" || data.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener("message", onResult);
        resolve(data);
      };
      window.addEventListener("message", onResult);
      window.postMessage({ source: "teb-cmd", id, type, text }, "*");
    });
  }

  async function writeChat(text, send) {
    const res = await pageCall(send ? "send" : "insert", text);
    if (res?.ok) return true;

    const editor = getChatEditor();
    if (!editor) return false;
    editor.focus();
    const current = (editor.value || editor.textContent || "").replace(/\uFEFF/g, "").trimEnd();
    const payload = send ? text : current ? `${current} ${text}` : text;
    if (editor.tagName === "TEXTAREA" || editor.tagName === "INPUT") {
      const proto = editor.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(editor, payload);
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      document.execCommand("selectAll", false, null);
      document.execCommand("insertText", false, payload);
    }
    if (!send) return true;
    const btn = document.querySelector('[data-a-target="chat-send-button"]');
    if (btn && !btn.disabled) {
      btn.click();
      return true;
    }
    return false;
  }

  function flashHint(text) {
    const hint = rootQuery(".teb-hint") || rootQuery(".teb-help");
    if (!hint) return;
    const old = hint.textContent;
    hint.textContent = text;
    setTimeout(() => {
      if (hint.textContent === text) hint.textContent = old;
    }, 2200);
  }

  function rootQuery(sel) {
    return document.querySelector(`#${ROOT_ID} ${sel}`);
  }

  function el(tag, attrs = {}, text) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (value == null || value === false) return;
      node.setAttribute(key, value === true ? "" : String(value));
    });
    if (text != null) node.textContent = text;
    return node;
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.pickerOpen) {
      state.pickerOpen = false;
      render();
    }
  });
})();
