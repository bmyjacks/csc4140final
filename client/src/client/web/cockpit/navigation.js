// A relay without navigation keeps the local survey and helm indicator.
export function navigation(voyage, label) {
  let send, first, requested;
  let waiting = false;
  function sector(number) {
    if (!send || number === requested) return;
    requested = number;
    waiting = send(JSON.stringify({ type: "sector", number }));
  }
  return {
    get connected() {
      return !!send;
    },
    get waiting() {
      return waiting;
    },
    connect(sender, header) {
      send = sender;
      first = header.firstSector;
      const trip = voyage();
      trip.startAt(first);
      label("helm-mode", "CAMERA INPUT");
      label("input-relay-status", "Helm ready");
      requested = 1;
      sector(trip.current.number);
    },
    disconnect() {
      send = undefined;
      waiting = false;
      label("helm-mode", "LOCAL INPUT");
    },
    receive(message) {
      if (message?.type === "sector-loading") waiting = false;
    },
    restart() {
      voyage().startAt(first);
      sector(1);
    },
    update() {
      const trip = voyage();
      // Both panes are opaque a quarter of the way into hyperspace.
      if (!trip.drive.active || trip.drive.progress >= 0.25)
        sector(trip.current.number);
    },
    steer(active, actions) {
      send?.(JSON.stringify({ type: "helm", active, actions }));
    },
  };
}
