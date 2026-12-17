"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAppearance } from "./Appearance";

type Hint = { label: string; left: number; top: number };

export default function StaffSidebar({ brand, children, initialCompact }: {
  brand: ReactNode; children: ReactNode; initialCompact: boolean;
}) {
  const { classic } = useAppearance();
  const path = usePathname();
  const [compact, setCompact] = useState(initialCompact);
  const [hint, setHint] = useState<Hint | null>(null);
  const toggleLabel = compact ? "Perluas menu" : "Ringkas menu";

  useEffect(() => { setHint(null); }, [classic, compact, path]);
  const showingHint = hint !== null;
  useEffect(() => {
    if (!showingHint) return;
    const hide = () => setHint(null);
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") hide(); };
    window.addEventListener("resize", hide);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("resize", hide);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("keydown", escape);
    };
  }, [showingHint]);

  function showHint(target: EventTarget) {
    const item = (target as Element).closest<HTMLElement>("[data-nav-hint]");
    if (!item || !matchMedia("(min-width: 861px)").matches) return;
    const label = item.querySelector<HTMLElement>(".nav-text");
    if (classic && !compact && !item.matches(".rail-toggle") &&
        (!label || label.scrollWidth <= label.clientWidth)) return;
    const rect = item.getBoundingClientRect();
    setHint({ label: item.dataset.navHint!, left: rect.right + 17,
      top: Math.min(innerHeight - 25, Math.max(25, rect.top + rect.height / 2)) });
  }

  function toggle() {
    // Densitas navigasi hanya untuk browser ini. Preferensi akun tetap terpisah.
    document.cookie = `fimo-nav-compact=${compact ? "0" : "1"}; path=/; max-age=31536000; samesite=lax`;
    setCompact(!compact);
  }

  return <aside className="sidebar" id="staff-sidebar" aria-label="Menu staf"
    data-compact={classic && compact}
    onPointerOver={e => { if (e.pointerType === "mouse") showHint(e.target); }}
    onPointerOut={e => {
      const item = (e.target as Element).closest("[data-nav-hint]");
      if (e.relatedTarget instanceof Node && item?.contains(e.relatedTarget)) return;
      setHint(null);
    }}
    onFocusCapture={e => { if (e.target.matches(":focus-visible")) showHint(e.target); }}
    onBlurCapture={() => setHint(null)} onPointerDown={() => setHint(null)}>
    <div className="brand brand-logo">
      <div className="sidebar-wordmark">{brand}</div>
      {classic && <button type="button" className="rail-toggle" onClick={toggle}
        aria-expanded={!compact} aria-controls="classic-links" aria-label={toggleLabel} data-nav-hint={toggleLabel}>
        {compact ? <PanelLeftOpen aria-hidden/> : <PanelLeftClose aria-hidden/>}
      </button>}
    </div>
    {children}
    {hint && createPortal(<span aria-hidden="true" className="nav-hint"
      style={{ left: hint.left, top: hint.top }}>{hint.label}</span>, document.body)}
  </aside>;
}
