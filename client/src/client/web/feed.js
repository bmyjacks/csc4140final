// The player state and frame feeds reconnect independently. A header can
// extend the watchdog, but only useful data should reset the retry delay.
export function connectFeed(url, receive, offline, signal, timeout = 5000) {
  let socket;
  let watchdog;
  let reconnect;
  let delay = 500;

  function connect() {
    const current = new WebSocket(url);
    socket = current;
    current.binaryType = "arraybuffer";
    let idleTimeout = timeout;
    let failure;
    const active = () =>
      current.readyState === WebSocket.OPEN && !signal.aborted;
    const startWatchdog = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => current.close(), idleTimeout);
    };

    startWatchdog();
    current.addEventListener("message", ({ data }) => {
      if (!active()) return;
      receive(
        data,
        active,
        (nextTimeout = idleTimeout, resetBackoff = true) => {
          if (!active()) return;
          idleTimeout = nextTimeout;
          if (resetBackoff) delay = 500;
          startWatchdog();
        },
        (message) => {
          if (!active()) return false;
          current.send(message);
          return true;
        },
        (message) => {
          if (!active()) return;
          failure = message;
          current.close();
        },
      );
    });
    current.addEventListener("close", (event) => {
      clearTimeout(watchdog);
      if (signal.aborted) return;
      const immediate = offline(event, failure);
      reconnect = setTimeout(connect, immediate ? 0 : delay);
      delay = Math.min(delay * 2, 5000);
    });
  }

  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(reconnect);
      clearTimeout(watchdog);
      socket.close();
    },
    { once: true },
  );
  connect();
}
