const maxTextBytes = 1000;
const echoTimeout = 5000;
const encoder = new TextEncoder();

export function createRelayText(form) {
  const input = form.querySelector("textarea");
  const button = form.querySelector("button");
  const status = form.querySelector("#relay-text-status");
  const lastEcho = form.querySelector("figure");
  const echo = lastEcho.querySelector("pre");
  let send;
  let pending;
  let retryNeeded = false;
  let nextId = 0;

  function finish(message) {
    clearTimeout(pending?.timer);
    pending = undefined;
    button.disabled = !send;
    status.textContent = message;
  }

  function disconnect() {
    send = undefined;
    retryNeeded ||= Boolean(pending);
    finish(
      retryNeeded
        ? "Text was not confirmed. Draft kept."
        : "Requires a clock relay.",
    );
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!send || pending) return;
    const text = input.value;
    if (!text.trim() || encoder.encode(text).length > maxTextBytes) {
      status.textContent = "Enter non-blank text up to 1,000 UTF-8 bytes.";
      input.focus();
      return;
    }
    const id = ++nextId;
    const started = performance.now();
    if (!send(JSON.stringify({ type: "text", id, text }))) {
      disconnect();
      return;
    }
    retryNeeded = false;
    pending = {
      id,
      text,
      started,
      timer: setTimeout(() => {
        retryNeeded = true;
        finish("No relay echo. Draft kept.");
      }, echoTimeout),
    };
    button.disabled = true;
    status.textContent = "Waiting for relay echo…";
  });

  function receive(data, reply) {
    if (data === "clock-text-v1") {
      send = reply;
      if (!pending) {
        finish(
          retryNeeded
            ? "No confirmation. Select Send to retry."
            : "Ready to send.",
        );
      }
      return;
    }
    if (!pending) return;
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message?.id !== pending.id) return;
    if (message.type === "text-error" && typeof message.message === "string") {
      finish(message.message);
    } else if (message.type === "text-echo" && message.text === pending.text) {
      echo.textContent = message.text;
      lastEcho.hidden = false;
      if (input.value === pending.text) input.value = "";
      const elapsed = Math.round(performance.now() - pending.started);
      finish(`Relay echoed in ${elapsed} ms.`);
    }
  }

  return { receive, disconnect };
}
