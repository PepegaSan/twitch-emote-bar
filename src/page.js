(() => {
  if (window.__tebPageReady) return;
  window.__tebPageReady = true;

  const CHAT_INPUT = 'textarea[data-a-target="chat-input"], div[data-a-target="chat-input"]';
  const ROOTS = [
    'section[data-test-selector="chat-room-component-layout"]',
    ".stream-chat",
    ".chat-room",
    ".chat-input",
    CHAT_INPUT,
  ];

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const detail = event.data;
    if (!detail || detail.source !== "teb-cmd") return;
    const id = detail.id;
    try {
      const ok = runCommand(detail);
      window.postMessage({ source: "teb-result", id, ok }, "*");
    } catch (err) {
      window.postMessage({ source: "teb-result", id, ok: false, error: String(err) }, "*");
    }
  });

  function runCommand(detail) {
    const text = String(detail.text || "").slice(0, 500);
    if (!text) return false;
    if (detail.type === "send") return sendMessage(text);
    if (detail.type === "insert") return insertMessage(text);
    return false;
  }

  function sendMessage(text) {
    const send = findSendHandler();
    if (typeof send === "function") {
      send(text);
      return true;
    }
    if (!setChatValue(text, false)) return false;
    return clickSend() || pressEnter();
  }

  function insertMessage(text) {
    const current = getVisibleValue().replace(/\s+$/, "");
    const next = current ? `${current} ${text}` : text;
    if (setChatValue(next, true)) return true;
    return slateInsert(text);
  }

  function findSendHandler() {
    for (const fiber of fibersFromRoots()) {
      const node = searchReact(fiber, (n) => {
        const props = n.stateNode?.props || n.memoizedProps;
        return typeof props?.onSendMessage === "function";
      });
      const props = node?.stateNode?.props || node?.memoizedProps;
      if (typeof props?.onSendMessage === "function") return props.onSendMessage.bind(node.stateNode || props);
    }
    return null;
  }

  function setChatValue(text, focus) {
    const element = document.querySelector(CHAT_INPUT);
    if (!element) return false;

    if (Object.prototype.hasOwnProperty.call(element, "value") && element.tagName === "TEXTAREA") {
      element.value = text;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      const inst = getReactInstance(element);
      if (inst?.memoizedProps?.onChange) inst.memoizedProps.onChange({ target: element });
      if (focus) element.focus();
      return true;
    }

    for (const fiber of fibersFromRoots(element)) {
      const node = searchReact(fiber, (n) => {
        const props = n.memoizedProps;
        return props && props.value != null && typeof props.setInputValue === "function";
      });
      const props = node?.memoizedProps;
      if (!props) continue;
      try {
        props.value = text;
      } catch {
        /* ignore */
      }
      props.setInputValue(text);
      if (typeof props.onValueUpdate === "function") props.onValueUpdate(text);
      if (focus) element.focus();
      return true;
    }

    return slateReplace(text);
  }

  function slateReplace(text) {
    const editor = getSlateEditor();
    if (!editor || typeof editor.insertText !== "function") return false;
    try {
      if (typeof editor.apply === "function" && Array.isArray(editor.children) && editor.children.length) {
        const end = leafAtEnd(editor);
        editor.apply({
          type: "set_selection",
          properties: editor.selection,
          newProperties: {
            anchor: { path: [0, 0], offset: 0 },
            focus: end,
          },
        });
      }
      editor.insertText(text);
      return true;
    } catch {
      return false;
    }
  }

  function slateInsert(text) {
    const editor = getSlateEditor();
    if (!editor || typeof editor.insertText !== "function") return false;
    try {
      editor.insertText(text);
      return true;
    } catch {
      return false;
    }
  }

  function getSlateEditor() {
    const element = document.querySelector(CHAT_INPUT);
    if (!element) return null;
    const node = searchReact(getReactInstance(element), (n) => {
      return n.memoizedProps?.value?.editor != null || n.stateNode?.state?.slateEditor != null || isSlate(n.memoizedState);
    });
    if (!node) {
      let fiber = getReactInstance(element);
      while (fiber) {
        let hook = fiber.memoizedState;
        while (hook) {
          if (isSlate(hook.memoizedState)) return hook.memoizedState;
          hook = hook.next;
        }
        fiber = fiber.return;
      }
      return null;
    }
    return node.memoizedProps?.value?.editor || node.stateNode?.state?.slateEditor;
  }

  function isSlate(value) {
    return (
      value &&
      typeof value.insertText === "function" &&
      typeof value.apply === "function" &&
      Array.isArray(value.children)
    );
  }

  function leafAtEnd(editor) {
    try {
      const lastBlock = editor.children[editor.children.length - 1];
      const last = lastBlock?.children?.[lastBlock.children.length - 1];
      const offset = typeof last?.text === "string" ? last.text.length : 0;
      return {
        path: [editor.children.length - 1, Math.max(0, (lastBlock?.children?.length || 1) - 1)],
        offset,
      };
    } catch {
      return { path: [0, 0], offset: 0 };
    }
  }

  function getVisibleValue() {
    const element = document.querySelector(CHAT_INPUT);
    if (!element) return "";
    if (typeof element.value === "string" && element.tagName !== "DIV") return element.value;
    return (element.textContent || "").replace(/\uFEFF/g, "");
  }

  function clickSend() {
    const btn =
      document.querySelector('[data-a-target="chat-send-button"]') ||
      document.querySelector('button[aria-label*="senden" i]') ||
      document.querySelector('button[aria-label*="Send" i]');
    if (!btn || btn.disabled) return false;
    btn.click();
    return true;
  }

  function pressEnter() {
    const element = document.querySelector(CHAT_INPUT);
    if (!element) return false;
    element.focus();
    const opts = {
      key: "Enter",
      code: "Enter",
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
    };
    element.dispatchEvent(new KeyboardEvent("keydown", opts));
    element.dispatchEvent(new KeyboardEvent("keyup", opts));
    return true;
  }

  function fibersFromRoots(extra) {
    const nodes = [];
    if (extra) nodes.push(extra);
    for (const sel of ROOTS) {
      document.querySelectorAll(sel).forEach((el) => nodes.push(el));
    }
    return nodes.map(getReactInstance).filter(Boolean);
  }

  function getReactInstance(element) {
    if (!element) return null;
    for (const key in element) {
      if (key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")) {
        return element[key];
      }
    }
    return null;
  }

  function searchReact(start, predicate) {
    return searchReactParents(start, predicate, 45) || searchReactChildren(start, predicate, 80);
  }

  function searchReactParents(node, predicate, maxDepth) {
    let depth = 0;
    while (node && depth <= maxDepth) {
      try {
        if (predicate(node)) return node;
      } catch {
        /* ignore */
      }
      node = node.return;
      depth += 1;
    }
    return null;
  }

  function searchReactChildren(node, predicate, maxDepth) {
    const queue = [{ node, depth: 0 }];
    const seen = new Set();
    while (queue.length) {
      const { node: current, depth } = queue.shift();
      if (!current || seen.has(current) || depth > maxDepth) continue;
      seen.add(current);
      try {
        if (predicate(current)) return current;
      } catch {
        /* ignore */
      }
      if (current.child) queue.push({ node: current.child, depth: depth + 1 });
      if (current.sibling) queue.push({ node: current.sibling, depth });
    }
    return null;
  }
})();
