let worker,
  sequence = 0;
const pending = new Map();
function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./kanjiImage.worker.js", import.meta.url), {
      type: "module",
    });
    worker.onmessage = ({ data }) => {
      const request = pending.get(data.id);
      if (!request) return;
      request.finish(data.error ? new Error(data.error) : null, data.result);
    };
    worker.onerror = () => {
      for (const request of [...pending.values()])
        request.finish(
          new Error(
            "Không khởi động được nhận dạng ảnh. Hãy thử tải lại trang.",
          ),
        );
      worker?.terminate();
      worker = undefined;
    };
  }
  return worker;
}
export function recognizeKanjiImage(image, signal) {
  if (signal?.aborted)
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const abort = () => finish(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(
      () => finish(new Error("Nhận dạng quá lâu. Hãy thử lại.")),
      15000,
    );
    function finish(error, result) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      pending.delete(id);
      error ? reject(error) : resolve(result);
    }
    pending.set(id, { finish });
    signal?.addEventListener("abort", abort, { once: true });
    try {
      getWorker().postMessage(
        {
          id,
          image: { width: image.width, height: image.height, data: image.data },
        },
        [image.data.buffer],
      );
    } catch (e) {
      finish(e);
    }
  });
}
