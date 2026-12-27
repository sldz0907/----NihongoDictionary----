import { useCallback, useEffect, useRef } from "react";

const aborted = () => new DOMException("Đã dừng xử lý.", "AbortError");

export function useLanguageWorker() {
  const worker = useRef();
  const pending = useRef();
  const sequence = useRef(0);

  const cancel = useCallback(() => {
    if (!pending.current) return;
    worker.current?.terminate();
    worker.current = undefined;
    pending.current.reject(aborted());
    pending.current = undefined;
  }, []);

  useEffect(
    () => () => {
      cancel();
      worker.current?.terminate();
      worker.current = undefined;
    },
    [cancel],
  );

  function run(type, payload) {
    cancel();
    return new Promise((resolve, reject) => {
      if (!worker.current) {
        const instance = new Worker(
          new URL("./language.worker.js", import.meta.url),
          { type: "module" },
        );
        worker.current = instance;
        instance.onmessage = ({ data }) => {
          const task = pending.current;
          if (instance !== worker.current || !task || data.id !== task.id)
            return;
          pending.current = undefined;
          if (data.error) task.reject(new Error(data.error));
          else task.resolve(data.result);
        };
        instance.onerror = (event) => {
          if (instance !== worker.current) return;
          event.preventDefault();
          pending.current?.reject(
            new Error("Không khởi động được bộ xử lý cục bộ. Hãy thử lại."),
          );
          pending.current = undefined;
          instance.terminate();
          worker.current = undefined;
        };
      }
      const id = ++sequence.current;
      pending.current = { id, resolve, reject };
      try {
        worker.current.postMessage({ id, type, payload });
      } catch (error) {
        pending.current = undefined;
        reject(error);
      }
    });
  }

  return { run, cancel };
}
