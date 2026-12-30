// Prepended to LibreOffice's classic worker when its assets are staged.
// The sizes placeholder is replaced with the uncompressed size of each large file.
(() => {
  const noop = () => {};
  for (const method of ["log", "info", "warn", "error", "debug", "trace"]) console[method] = noop;

  const sizes = __SIZES__;
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  const received = {};
  const realFetch = self.fetch.bind(self);
  let reported = 0;
  let failed = false;

  const fail = () => {
    if (failed) return;
    failed = true;
    self.postMessage({ type: "error", error: "download failed" });
  };

  // Only the engine's own files may be fetched, and only while it starts.
  self.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, self.location.href);
    const name = url.pathname.split("/").pop();
    if (url.origin !== self.location.origin || !Object.hasOwn(sizes, name)) {
      throw new TypeError("blocked");
    }
    try {
      const response = await realFetch(url, init);
      if (!response.ok || !response.body) throw new Error("download failed");
      received[name] = 0;
      const reader = response.body.getReader();
      const body = new ReadableStream({
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (done) return controller.close();
            received[name] += value.length;
            const sum = Object.values(received).reduce((x, y) => x + y, 0);
            if (sum - reported > total / 100 || sum === total) {
              reported = sum;
              self.postMessage({ type: "download", fraction: sum / total });
            }
            controller.enqueue(value);
          } catch (error) {
            fail();
            controller.error(error);
          }
        },
        cancel: (reason) => reader.cancel(reason),
      });
      return new Response(body, {
        headers: { "Content-Type": response.headers.get("Content-Type") ?? "" },
      });
    } catch (error) {
      fail();
      throw error;
    }
  };

  // Once LibreOffice is running, nothing in a document can reach the network.
  const realPost = self.postMessage.bind(self);
  self.postMessage = (message, transfer) => {
    if (message.type === "ready") {
      self.fetch = () => Promise.reject(new TypeError("blocked"));
      self.XMLHttpRequest = function () {
        throw new TypeError("blocked");
      };
    }
    realPost(message, transfer ?? []);
  };
})();
