"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Bus, ChartNoAxesCombined, Check, LayoutDashboard, Monitor, Moon, Palette, RotateCcw, Sun, X } from "lucide-react";
import { ClientRejection, clientFetch, showRejection } from "@/lib/client-request";
import { useColors, type ColorMode } from "./ColorMode";
import DialogLayer from "./DialogLayer";
import { showToast } from "./ToastStack";
import s from "./Appearance.module.css";

export type Appearance = { style: "classic" | "ux2" | "aurora"; background: "mist" | "plain" };
type Draft = Appearance & { mode: ColorMode };
const defaults: Draft = { style: "ux2", background: "mist", mode: "light" };
const modes = [
  ["light", "Terang", Sun], ["dark", "Gelap", Moon], ["system", "Ikuti sistem", Monitor],
] as const;

const Context = createContext<{ classic: boolean; openSettings: () => void } | null>(null);
export function useAppearance() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("AppearanceProvider diperlukan");
  return ctx;
}

export function AppearanceProvider({ children, initial }: { children: ReactNode; initial: Appearance }) {
  const colors = useColors();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const focusTarget = useRef<HTMLElement | null>(null);
  const active = draft ?? saved;
  const { preview } = colors;
  useEffect(() => () => preview(null), [preview]);

  function openSettings() {
    focusTarget.current = document.activeElement as HTMLElement;
    setDraft({ ...saved, mode: colors.mode });
  }
  function change(next: Draft) {
    setDraft(next);
    preview(next.mode);
  }
  function close() {
    preview(null);
    setDraft(null);
    requestAnimationFrame(() => {
      const target = focusTarget.current;
      if (target?.closest("#staff-sidebar") && matchMedia("(max-width:860px)").matches)
        document.querySelector<HTMLElement>(".nav-toggle")?.focus({preventScroll:true});
      else if (target?.isConnected && target.offsetWidth && !target.closest("[inert]"))
        target.focus({preventScroll:true});
      else document.querySelector<HTMLElement>(".account-btn")?.focus({preventScroll:true});
    });
  }
  async function save() {
    if (!draft || saving) return;
    const { mode, ...choice } = draft;
    setSaving(true);
    try {
      await clientFetch("/api/preferences/appearance", {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(choice),
      });
      setSaved(choice);
      colors.commit(mode);
      close();
      showToast({ title: "Tampilan disimpan" });
    } catch (error) {
      if (!(error instanceof ClientRejection))
        showRejection({ status: 500, message: "Gagal menyimpan tampilan. Periksa koneksi dan coba lagi." });
    } finally {
      setSaving(false);
    }
  }

  return <Context.Provider value={{ classic: active.style === "classic", openSettings }}>
    <div className="aurora-mist" data-style={active.style} data-background={active.background} aria-hidden="true" />
    {children}
    {draft && <AppearancePanel draft={draft} change={change} cancel={() => { if (!saving) close(); }}
      save={save} saving={saving} />}
  </Context.Provider>;
}

function Miniature({ classic }: { classic: boolean }) {
  return <span aria-hidden="true" className={classic ? s.old : s.modern}>
    <span className={s.miniBrand}><Bus size={12} /> FIMO</span>
    <span className={s.miniTop}><i/><i/><i/></span>
    <span className={s.rail}><LayoutDashboard/><Bus/><ChartNoAxesCombined/><Palette/></span>
    <span className={s.tiles}>
      {(classic ? ["Armada","Penumpang","Ritase"] : ["Branding","Klaim","SPM","Operasional"]).map(label =>
        <span key={label}>{label}<i/></span>)}
    </span>
    {classic && <span className={s.rows}><i/><i/><i/><i/></span>}
  </span>;
}

function AppearancePanel({ draft, change, cancel, saving, save }: {
  draft: Draft; change: (next: Draft) => void; cancel: () => void; saving: boolean; save: () => void;
}) {
  const start = useRef<number | null>(null);
  return <DialogLayer label="Tampilan FIMO" className={s.overlay} dismiss={cancel} outside>
    <section className={s.panel} aria-busy={saving}>
      <header onPointerDown={e => {
        if (e.pointerType !== "touch" || (e.target as Element).closest("button")) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = e.clientY;
      }} onPointerCancel={() => { start.current = null; }} onPointerUp={e => {
        if (start.current !== null && e.clientY - start.current > 68) cancel();
        start.current = null;
      }}>
        <h2><Palette aria-hidden="true"/>Tampilan FIMO</h2>
        <button type="button" aria-label="Tutup tampilan" disabled={saving} onClick={cancel}><X/></button>
        <p>Sesuaikan tampilan sesuai kenyamanan Anda.</p>
      </header>
      <div className={s.content}>
        <fieldset disabled={saving}>
          <legend>Gaya antarmuka</legend>
          <div className={s.pair}>
            {(["classic","ux2","aurora"] as const).map(style =>
              <label className={s.choice} key={style}>
                <input type="radio" name="ui-style" checked={draft.style === style}
                  onChange={() => change({ ...draft, style })}/>
                <Miniature classic={style === "classic"}/>
                <span>{style === "classic" ? "Klasik" : style === "ux2" ? "UX 2" : "Aurora"}</span>
                <Check className={s.check} aria-hidden="true"/>
              </label>)}
          </div>
        </fieldset>
        <fieldset disabled={saving}>
          <legend>Mode warna</legend>
          <div className={s.segment}>
            {modes.map(([mode, name, Icon]) =>
              <label key={mode}>
                <input type="radio" name="ui-color" checked={draft.mode === mode}
                  onChange={() => change({ ...draft, mode })}/>
                <Icon aria-hidden="true"/>{name}
              </label>)}
          </div>
        </fieldset>
        <fieldset disabled={saving}>
          <legend>Efek latar</legend>
          <div className={s.pair}>
            {(["mist", "plain"] as const).map(background =>
              <label key={background} className={s.swatch} data-bg={background}>
                <input type="radio" name="ui-background" checked={draft.background === background}
                  onChange={() => change({ ...draft, background })}/>
                {background === "mist" ? "Aurora Mist" : "Polos"}
                <Check className={s.check} aria-hidden="true"/>
              </label>)}
          </div>
        </fieldset>
      </div>
      <footer>
        <button type="button" className={s.reset} disabled={saving} onClick={() => change(defaults)}>
          <RotateCcw size={17}/>Kembalikan default
        </button>
        <button type="button" disabled={saving} onClick={cancel}>Batal</button>
        <button type="button" className={s.save} disabled={saving} onClick={save}>{saving ? "Menyimpan…" : "Simpan"}</button>
      </footer>
    </section>
  </DialogLayer>;
}
