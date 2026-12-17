// Sends the scraped counts to the Office Agents server on this computer.
// If you start the office on another port (PORT=...), change it here.
const OFFICE = "http://127.0.0.1:4777";

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "send-counts") return;
  fetch(OFFICE + "/api/classhub/lms", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(msg.data)
  })
    .then(async (res) => {
      const j = await res.json().catch(() => ({}));
      sendResponse(res.ok ? { ok: true } : { error: j.error || `Office Agents answered HTTP ${res.status}` });
    })
    .catch(() => sendResponse({ error: "Office Agents is not reachable. Is the server running?" }));
  return true; // keep the channel open for the async reply
});
