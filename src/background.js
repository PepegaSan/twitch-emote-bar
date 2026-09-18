chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "TEB_FETCH") {
    fetch(msg.url, { headers: msg.headers || {} })
      .then(async (res) => {
        const text = await res.text();
        let data = text;
        try {
          data = JSON.parse(text);
        } catch {
          /* keep text */
        }
        sendResponse({ ok: res.ok, status: res.status, data });
      })
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg?.type === "TEB_IMG") {
    fetch(msg.url)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        const dataUrl = await blobToDataUrl(blob);
        sendResponse({ ok: true, dataUrl });
      })
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  return false;
});

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
