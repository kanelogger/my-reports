function createReportPinStore(defaultPins) {
  const fileName = "my-reports-pins.json";

  // Serialize the whole read–modify–write across tabs, including the first visit.
  async function transaction(update) {
    return navigator.locks.request(fileName, async () => {
      const root = await navigator.storage.getDirectory();
      const file = await root.getFileHandle(fileName, { create: true });
      const contents = await (await file.getFile()).text();
      let stored;
      try {
        stored = JSON.parse(contents);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      const valid = Array.isArray(stored) && stored.every(href => typeof href === "string");
      const pins = valid ? stored : defaultPins.slice();
      const next = update ? update(pins) : pins;
      if (valid && next === pins) return pins;

      const writer = await file.createWritable();
      try {
        await writer.write(JSON.stringify(next));
        await writer.close();
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      }
      return next;
    });
  }

  return {
    read: () => transaction(),
    setPinned(href, pinned) {
      return transaction(pins => {
        if (pins.includes(href) === pinned) return pins;
        return pinned ? [...pins, href] : pins.filter(pin => pin !== href);
      });
    },
  };
}
