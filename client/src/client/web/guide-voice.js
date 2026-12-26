// Alice's dialogue is the only source of speech. Never scrape the HUD.
export function guideVoice(toggle, signal, engine = window.speechSynthesis) {
  let current, message;
  const supported = !!engine && !!window.SpeechSynthesisUtterance;
  toggle.disabled = !supported;
  toggle.checked = false;

  function stop() {
    if (!current) return;
    current = undefined;
    engine.cancel();
  }

  function replay() {
    stop();
    if (!supported || !message || document.hidden) return;
    const text = message
      .replace("Alice-01", "Alice zero one")
      .replace("WASD", "W, A, S, D")
      .replaceAll("\n", " ");
    const line = new SpeechSynthesisUtterance(text);
    line.lang = "en-US";
    current = line;
    line.onend = line.onerror = () => {
      if (current === line) current = undefined;
    };
    engine.speak(line);
  }

  function autoplay() {
    if (toggle.checked) replay();
    else stop();
  }

  toggle.addEventListener("change", autoplay, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) stop();
    },
    { signal },
  );
  signal.addEventListener("abort", stop, { once: true });
  return {
    read(text) {
      message = text;
      autoplay();
    },
    replay,
    dismiss() {
      message = undefined;
      stop();
    },
    get speaking() {
      return !!current;
    },
  };
}
