// Keep full-resolution blobs out of JS memory until their spread is opened.
const store = "photos";
export function archive() {
  let connection;
  let fresh = true;
  function open() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
      let blocked = false;
      const request = indexedDB.open("alice.exploration", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(store, {
          keyPath: "id",
          autoIncrement: true,
        });
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error("Photo database blocked"));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) return db.close();
        db.onversionchange = () => {
          db.close();
          connection = null;
        };
        db.onclose = () => {
          connection = null;
        };
        // A storage reconnect within this viewer must preserve current photos.
        if (!fresh) return resolve(db);
        const reset = db.transaction(store, "readwrite");
        reset.oncomplete = () => {
          fresh = false;
          resolve(db);
        };
        reset.onabort = () => {
          db.close();
          reject(reset.error || new Error("Could not clear the journal"));
        };
        reset.objectStore(store).clear();
      };
    }).catch((error) => {
      connection = null;
      throw error;
    });
    return connection;
  }
  async function transaction(mode, start) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const requests = start(tx.objectStore(store));
      // A successful add can still be rolled back, e.g. when storage is full.
      tx.oncomplete = () => resolve(requests.map((request) => request.result));
      tx.onabort = () =>
        reject(tx.error || new Error("Could not finish photo transaction"));
    });
  }
  return {
    start: open,
    clear: () => transaction("readwrite", (s) => [s.clear()]),
    async save(photo) {
      const [id] = await transaction("readwrite", (s) => [s.add(photo)]);
      return id;
    },
    async keys() {
      const [ids] = await transaction("readonly", (s) => [s.getAllKeys()]);
      return ids;
    },
    async caption({ id, flight, sequence }, text) {
      await transaction("readwrite", (s) => {
        const get = s.get(id);
        get.onsuccess = () => {
          const photo = get.result;
          if (!photo || photo.flight !== flight || photo.sequence !== sequence)
            return s.transaction.abort();
          photo.caption = text;
          s.put(photo);
        };
        return [get];
      });
    },
    read(ids) {
      return transaction("readonly", (s) => ids.map((id) => s.get(id)));
    },
  };
}
