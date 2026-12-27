import { useEffect, useRef, useState } from "react";
import { authApi, googleClientId } from "./authApi";

let loadScript;
function loadGoogle() {
  if (window.google?.accounts?.id)
    return Promise.resolve(window.google.accounts.id);
  if (!loadScript)
    loadScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = () =>
        window.google?.accounts?.id
          ? resolve(window.google.accounts.id)
          : reject(new Error("Google Identity Services chưa sẵn sàng."));
      script.onerror = () => {
        script.remove();
        reject(new Error("Không tải được dịch vụ đăng nhập Google."));
      };
      document.head.append(script);
    }).catch((error) => {
      loadScript = undefined;
      throw error;
    });
  return loadScript;
}

export default function GoogleSignIn({ onSuccess }) {
  const target = useRef(null);
  const callback = useRef(onSuccess);
  callback.current = onSuccess;
  const [error, setError] = useState("");
  const [state, setState] = useState("loading");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!googleClientId) return;
    let active = true,
      pending = false;
    loadGoogle()
      .then((google) => {
        if (!active) return;
        google.initialize({
          client_id: googleClientId,
          callback: async ({ credential }) => {
            if (!active || pending) return;
            pending = true;
            setError("");
            setState("signing-in");
            try {
              const user = await authApi.signIn(credential);
              if (active) callback.current(user);
            } catch (error) {
              if (active) setError(error.message);
            } finally {
              pending = false;
              if (active) setState("ready");
            }
          },
        });
        target.current.replaceChildren();
        google.renderButton(target.current, {
          type: "standard",
          text: "signin_with",
          locale: "vi",
        });
        setState("ready");
      })
      .catch((error) => {
        if (active) {
          setError(error.message);
          setState("failed");
        }
      });
    return () => {
      active = false;
    };
  }, [retry]);
  if (!googleClientId)
    return (
      <p className="notice">Chưa cấu hình Google Client ID cho bản chạy này.</p>
    );
  return (
    <>
      {state === "loading" && <p role="status">Đang tải đăng nhập Google…</p>}
      {state === "signing-in" && <p role="status">Đang xác minh tài khoản…</p>}
      <div ref={target} hidden={state === "signing-in"} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {state === "failed" && (
        <button
          className="secondary"
          onClick={() => {
            setError("");
            setState("loading");
            setRetry((i) => i + 1);
          }}
        >
          Thử tải lại Google
        </button>
      )}
    </>
  );
}
