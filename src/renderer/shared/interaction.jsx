import { useState, useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/* ============================================================
  交互手感原语：右键菜单 + 悬停信息卡
  - useContextMenu() → { open(e, items), close(), menuEl }
  - useTooltip()     → { show(e, content), hide(), tipEl }
  统一渲染到 document.body（portal），避免被 overflow 容器裁剪。
  ============================================================ */

const MENU_W = 210;
const ITEM_H = 34;

export function useContextMenu() {
  const [menu, setMenu] = useState(null); // { x, y, items }
  const ref = useRef(null);

  const open = useCallback((e, items) => {
    if (e && typeof e.preventDefault === "function") {
      e.preventDefault();
      e.stopPropagation();
    }
    const x = Math.max(8, Math.min(e.clientX, window.innerWidth - MENU_W - 8));
    const y = Math.max(8, Math.min(e.clientY, window.innerHeight - items.length * ITEM_H - 16));
    setMenu({ x, y, items });
  }, []);
  const close = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) close();
    };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const onScroll = () => close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("wheel", onScroll, { passive: true });
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("wheel", onScroll);
    };
  }, [menu, close]);

  const menuEl = menu
    ? createPortal(
        <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} ref={ref} role="menu">
          {menu.items.map((it, i) =>
            it === "-" ? (
              <div className="ctx-menu-sep" key={i} />
            ) : (
              <button
                type="button"
                key={i}
                className={`ctx-menu-item${it.danger ? " danger" : ""}`}
                role="menuitem"
                onClick={() => { close(); it.onClick?.(); }}
              >
                {it.icon && <span className="ctx-menu-ico">{it.icon}</span>}
                <span className="ctx-menu-lbl">{it.label}</span>
                {it.hint && <span className="ctx-menu-hint">{it.hint}</span>}
              </button>
            )
          )}
        </div>,
        document.body
      )
    : null;

  return { open, close, menuEl };
}

export function useTooltip() {
  const [tip, setTip] = useState(null); // { rect, content }
  const show = useCallback((e, content) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setTip({ rect, content });
  }, []);
  const hide = useCallback(() => setTip(null), []);

  const tipEl = tip
    ? createPortal(<div className="s-tip" style={tooltipPos(tip.rect)}>{tip.content}</div>, document.body)
    : null;

  return { show, hide, tipEl };
}

function tooltipPos(r) {
  const H = window.innerHeight;
  const above = r.top > 140; // 高一点的位置尽量往上弹出，贴近顶部时往下
  const left = Math.max(8, Math.min(r.left + r.width / 2, window.innerWidth - 8));
  return above
    ? { left, top: r.top - 8, transform: "translate(-50%, -100%)" }
    : { left, top: r.bottom + 8, transform: "translate(-50%, 0%)" };
}
