"use client";

import { useAppearance } from "./Appearance";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AppWindow, Bot, House, Bus, CalendarRange, Camera, ChevronDown, ChevronRight, ChartNoAxesCombined, ClipboardList, Columns3, FileCheck2, FilePlus2, Files,
  Palette, Gauge, LayoutDashboard, ListChecks, Settings2, Tags, Users, Wallet, FolderOpen,
} from "lucide-react";

export interface ModuleItem {
  code: string;
  name: string;
  enabled: boolean;
}

interface SubItem {
  label: string;
  href: string;
  icon: typeof Bus;
  /** Kode fitur (migration 0012) yang mengontrol visibilitas submenu ini. */
  feature: string;
}

/** Penamaan modul resmi (revisi 1.0.1 B.2) — menimpa nama di registry. */
export const MODULE_NAMES: Record<string, string> = {
  branding: "Branding TransJogja",
  claim: "Klaim Subsidi",
  photo_stamp: "PhotoStamp",
  operasional: "Ringkasan Operasional",
  spm: "Denda SPM",
  agent: "Agent",
};

export const MODULE_SUBMENUS: Record<string, SubItem[]> = {
  branding: [
    { label: "Overview", href: "/branding", icon: LayoutDashboard, feature: "branding.overview" },
    { label: "Branding", href: "/branding/bookings", icon: CalendarRange, feature: "branding.bookings" },
    { label: "Kanban", href: "/branding/kanban", icon: Columns3, feature: "branding.bookings" },
    { label: "History", href: "/branding/history", icon: ClipboardList, feature: "branding.history" },
    { label: "Bus", href: "/branding/buses", icon: Bus, feature: "branding.buses" },
    { label: "Dokumen", href: "/branding/documents", icon: Files, feature: "branding.documents" },
    // Halaman Detail Branding DIHAPUS 28 Nov 2026 (perintah owner; sebelumnya disembunyikan dari nav sejak v2.8.8).
    { label: "Laporan", href: "/branding/laporan", icon: FileCheck2, feature: "branding.reports" },
  ],
  claim: [
    { label: "Overview", href: "/claim", icon: LayoutDashboard, feature: "claim.overview" },
    { label: "Daftar Klaim", href: "/claim/list", icon: ClipboardList, feature: "claim.list" },
    { label: "Kanban", href: "/claim/kanban", icon: Columns3, feature: "claim.list" },
    { label: "Pengajuan", href: "/claim/new", icon: FilePlus2, feature: "claim.create" },
    { label: "Verifikasi", href: "/claim/verify", icon: FileCheck2, feature: "claim.verify" },
    { label: "Laporan", href: "/claim/reports", icon: Wallet, feature: "claim.reports" },
  ],
  operasional: [
    { label: "Operasional Bus", href: "/operasional/bus", icon: Bus, feature: "operasional.view" },
    { label: "Transaksi & Penumpang", href: "/operasional/transaksi", icon: Users, feature: "operasional.view" },
  ],
  spm: [
    { label: "Overview", href: "/spm", icon: LayoutDashboard, feature: "spm.overview" },
    { label: "Rekonsiliasi", href: "/spm/reconciliation", icon: ListChecks, feature: "spm.reconciliation" },
    { label: "Denda", href: "/spm/penalties", icon: Wallet, feature: "spm.penalties" },
  ],
};

/** Isi grup bertingkat "Laporan" di dalam submenu Branding (v2.8.1,
 *  permintaan owner 25 Nov 2026): satu payung Laporan membawahi tiga
 *  laporan; Klasik membukanya sebagai submenu. */
export const LAPORAN_SUBS: SubItem[] = [
  { label: "Rekap Pendapatan", href: "/branding/pendapatan", icon: Wallet, feature: "branding.reports" },
  { label: "Klaim Pendapatan Branding", href: "/branding/pendapatan/klaim", icon: FileCheck2, feature: "branding.reports" },
  { label: "Rekap Bus Branding", href: "/branding/rekap-bus", icon: Bus, feature: "branding.reports" },
];

const MODULE_ICONS: Record<string, typeof Bus> = {
  branding: Bus,
  claim: ClipboardList,
  operasional: ChartNoAxesCombined,
  spm: Gauge,
  photo_stamp: Camera,
  agent: Bot,
};

const MODULE_ORDER: Record<string, number> = {
  branding: 1,
  claim: 2,
  operasional: 6,
  spm: 3,
  photo_stamp: 4,
  agent: 5,
};

interface SettingItem {
  label: string;
  href: string;
  icon: typeof Bus;
  anyPermission: string[];
  /** Bila diisi, item juga disembunyikan saat fitur modulnya dimatikan. */
  feature?: string;
}

/**
 * Menu Setting (revisi 1.0.1 B.4): HANYA halaman konfigurasi yang sudah
 * berfungsi nyata. System Configuration & konfigurasi yang belum ada
 * halamannya sengaja tidak ditampilkan.
 * Sejak v1.1.8 (keputusan Bos 12 Nov 2026): halaman konfigurasi/reference
 * TIDAK lagi tampil di menu modul — Pricelist, Master Data Klaim, dan
 * Besaran Denda SPM tinggal di sini agar menu modul khusus kerja/input.
 */
const SETTING_ITEMS: SettingItem[] = [
  { label: "Manajemen Akses", href: "/admin/users", icon: Users, anyPermission: ["platform.users.view"] },
  { label: "Pricelist & Tarif", href: "/branding/pricing", icon: Tags, anyPermission: ["branding.pricing.view"] },
  { label: "Data Bus", href: "/branding/buses", icon: Bus, anyPermission: ["branding.bus.manage"], feature: "branding.buses" },
  { label: "Master Data Klaim", href: "/claim/master", icon: Settings2, anyPermission: ["claim.master.view"] },
  { label: "Besaran Denda SPM", href: "/spm/rates", icon: Tags, anyPermission: ["spm.view", "spm.manage"], feature: "spm.rates" },
];

type Destination = Pick<SubItem, "label" | "href" | "icon">;
type Group = { code: string; label: string; icon: typeof Bus; items: Destination[] };

export default function NavLinks({ modules, permissions, moduleAccess, featureAccess }: {
  modules: ModuleItem[];
  permissions: string[];
  moduleAccess: Record<string, { read: boolean; write: boolean }>;
  featureAccess: Record<string, boolean>;
}) {
  const { classic, openSettings } = useAppearance();
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const groups: Group[] = [];
  const shortcuts: Destination[] = [];
  const active = (url: string) => path === url || (url === "/admin/users" && path.startsWith("/admin/users/"));

  if (featureAccess["platform.home"]) shortcuts.push({ href: "/home", label: "Beranda", icon: House });
  if (featureAccess["platform.dashboard"]) shortcuts.push({ href: "/", label: "Dashboard", icon: LayoutDashboard });

  for (const m of [...modules].sort((a, b) => MODULE_ORDER[a.code] - MODULE_ORDER[b.code])) {
    if (!m.enabled || !moduleAccess[m.code]?.read) continue;
    const label = MODULE_NAMES[m.code] ?? m.name;
    const icon = MODULE_ICONS[m.code] ?? Bus;
    if (m.code === "photo_stamp" || m.code === "agent") {
      shortcuts.push({ href: m.code === "agent" ? "/agent" : "/photo-stamp", label, icon });
      continue;
    }
    const items = (MODULE_SUBMENUS[m.code] ?? [])
      .filter(s => featureAccess[s.feature] !== false)
      .flatMap(s => s.feature === "branding.reports" ? LAPORAN_SUBS : [s]);
    if (items.length) groups.push({ code: m.code, label, icon, items });
  }
  const workspace: Destination[] = [];
  if (moduleAccess.workspace?.read) {
    if (featureAccess["workspace.applications"]) workspace.push({ href: "/workspace/applications", label: "Application Hub", icon: AppWindow });
    if (featureAccess["workspace.drive"]) workspace.push({ href: "/workspace/drive", label: "Work Drive", icon: FolderOpen });
  }
  if (workspace.length) groups.push({ code: "workspace", label: "Workspace", icon: AppWindow, items: workspace });
  const settings = SETTING_ITEMS.filter(s =>
    s.anyPermission.some(p => permissions.includes(p)) && (!s.feature || featureAccess[s.feature] !== false));
  groups.push({ code: "settings", label: "Pengaturan", icon: Settings2, items: settings });

  // Data Bus juga ada di Pengaturan. Penanda halaman aktif cukup di grup Branding.
  const selectedLink = (href: string, group?: string) =>
    active(href) && !(group === "settings" && href === "/branding/buses");
  const currentGroup = ({ code, items }: Group) =>
    items.some(s => selectedLink(s.href, code))
    || (code === "claim" && /^\/claim\/[\da-f-]{36}$/i.test(path));

  useEffect(() => { setOpen(null); }, [path, classic]);

  // Saat baris tab membungkus di laptop kecil, menu tetap berada di dalam layar.
  useLayoutEffect(() => {
    const panel = nav.current?.querySelector<HTMLElement>(".nav-submenu.is-open");
    if (!panel || !open) return;
    const position = () => {
      panel.style.removeProperty("--menu-offset");
      panel.style.removeProperty("--menu-room");
      if (!matchMedia("(min-width:861px)").matches) return;
      const trigger = panel.parentElement!.getBoundingClientRect();
      const gap = 12;
      const x = Math.max(gap, Math.min(trigger.left, document.documentElement.clientWidth - panel.offsetWidth - gap));
      panel.style.setProperty("--menu-offset", (x - trigger.left) + "px");
      panel.style.setProperty("--menu-room", Math.max(156, innerHeight - trigger.bottom - 22) + "px");
    };
    position();
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("resize", position);
      panel.style.removeProperty("--menu-offset");
      panel.style.removeProperty("--menu-room");
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!nav.current?.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  const link = ({ href, label, icon: Icon }: Destination, parent?: Pick<Group, "code" | "label">) => {
    const selected = selectedLink(href, parent?.code);
    return <Link key={href} href={href} className={`nav-item${parent ? " sub" : ""}${selected ? " active" : ""}`}
      data-nav-hint={classic ? (parent ? parent.label + " · " + label : label) : undefined}
      aria-current={selected ? "page" : undefined} onClick={() => setOpen(null)}>
      <Icon size={17} aria-hidden /><span className="nav-text">{label}</span>
    </Link>;
  };
  const appearanceButton = <button type="button" className="nav-item sub appearance-trigger"
    aria-haspopup="dialog" data-appearance="" data-nav-hint={classic ? "Tampilan" : undefined} onClick={() => {
      if (!classic) nav.current?.querySelector<HTMLButtonElement>('[aria-controls="links-settings"]')?.focus();
      setOpen(null);
      openSettings();
    }}>
    <Palette size={17} aria-hidden/><span className="nav-text">Tampilan</span>
  </button>;

  if (classic) {
    const main = shortcuts.filter(s => s.href === "/" || s.href === "/home");
    const others = shortcuts.filter(s => !main.includes(s));
    const report = (s: Destination) => LAPORAN_SUBS.some(item => item.href === s.href);
    const heading = (label: string, Icon: typeof Bus) =>
      <summary className="nav-group-toggle" data-nav-hint={label}>
        <Icon size={18} aria-hidden/><span className="nav-text">{label}</span>
        <ChevronRight className="group-arrow" size={16} aria-hidden/>
      </summary>;
    const accordion = (group: Group) => {
      const { code, label, icon, items } = group;
      const reports = items.filter(report);
      const current = currentGroup(group);
      return <details key={code} className="classic-group" open={current} data-current={current}>
        {heading(label, icon)}
        {code === "settings" && appearanceButton}
        {items.filter(s => !report(s)).map(s => link(s, group))}
        {reports.length > 0 && <details className="classic-group" open={reports.some(s => active(s.href))}>
          {heading("Laporan", FileCheck2)}
          {reports.map(s => link(s, { code, label: "Laporan" }))}
        </details>}
      </details>;
    };
    const modules = groups.filter(g => g.code !== "settings" && g.code !== "workspace");
    return <nav aria-label="Navigasi utama" id="classic-links" className="classic-nav">
      {main.map(s => link(s))}
      {!!workspace.length && <div className="nav-label">Workspace</div>}
      {workspace.map(s => link(s))}
      {!!(modules.length || others.length) && <div className="nav-label">Modul</div>}
      {modules.map(accordion)}
      {others.map(s => link(s))}
      {groups.filter(g => g.code === "settings").map(accordion)}
    </nav>;
  }
  const dock = [...shortcuts, ...workspace].filter(item => item.href !== "/agent" || path === "/agent");
  return <>
    <nav className="fleet-tabs" aria-label="Navigasi utama" ref={nav}
      onKeyDown={e => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        nav.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
        setOpen(null);
      }}>
      {!!shortcuts.length && <div className="nav-label mobile-section">Akses cepat</div>}
      {shortcuts.map(s => link(s))}
      <div className="nav-label mobile-section">Menu</div>
      {groups.map(group => {
        const { code, label, icon: Icon, items } = group;
        const expanded = open === code;
        const current = currentGroup(group);
        return <div key={code} className="fleet-group">
          <button type="button" className={`nav-group-toggle${current ? " active" : ""}`}
            aria-expanded={expanded} aria-controls={`links-${code}`}
            onClick={() => setOpen(expanded ? null : code)}>
            <Icon size={17} aria-hidden /><span className="nav-text">{label}</span>
            <ChevronDown size={14} className={expanded ? "chev open" : "chev"} aria-hidden />
          </button>
          <div id={`links-${code}`} className={`nav-submenu${expanded ? " is-open" : ""}`}
            aria-hidden={!expanded} inert={!expanded}>
            <div className="nav-submenu-inner">{code === "settings" && appearanceButton}{items.map(s => link(s, group))}</div>
          </div>
        </div>;
      })}
    </nav>
    {dock.length > 0 && <nav className="fleet-dock" aria-label="Akses cepat">
      {dock.map(({ href, label, icon: Icon }) =>
        <Link key={href} href={href} aria-label={label} data-nav-hint={label} aria-current={active(href) ? "page" : undefined}>
          <Icon size={20} aria-hidden />
        </Link>)}
    </nav>}
  </>;
}
