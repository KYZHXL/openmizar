import { createContext, useContext, useState, useCallback } from "react";
import { createPortal } from "react-dom";

/* ============================================================
  手感基座：全局 Toast + 异步忙碌态
  - ToastProvider / useToast() → 全局轻提示（右上角，自动消失）
  - useBusy() → 异步操作的忙碌态（禁用 + 转圈，避免重复触发/闪烁）
  ============================================================ */

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

let seq = 0;
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const remove = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((msg, kind) => {
    const id = ++seq;
    setToasts((t) => [...t.slice(-4), { id, msg, kind: kind || "ok" }]);
    setTimeout(() => remove(id), 2600);
  }, [remove]);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      {createPortal(
        <div className="toast-stack" role="status">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.kind}`}>
              <span className="toast-ico">{t.kind === "err" ? "✕" : t.kind === "info" ? "ℹ" : "✓"}</span>
              <span className="toast-msg">{t.msg}</span>
            </div>
          ))}
        </div>,
        document.body
      )}
    </ToastCtx.Provider>
  );
}

/** 忙碌态：{ busy, run } —— run 期间 busy 为 true，且保证最少展示时长避免闪烁。 */
export function useBusy(minMs) {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn) => {
    setBusy(true);
    const start = Date.now();
    try {
      return await fn();
    } finally {
      const wait = Math.max(0, (minMs || 350) - (Date.now() - start));
      if (wait) await new Promise((r) => setTimeout(r, wait));
      setBusy(false);
    }
  }, [minMs]);
  return { busy, run };
}

/** 带忙碌态 + 转圈的按钮。 */
export function Busy({ busy, children, ...props }) {
  return (
    <button disabled={busy} {...props}>
      {busy && <span className="spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

/** 通用忙碌转圈。 */
export function Spinner() {
  return <span className="spin" aria-hidden="true" />;
}
