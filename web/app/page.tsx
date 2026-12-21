import {ProfitChart} from "@/components/spm/Chart";
import {withRequestFeedback} from '@/lib/page-feedback';
import OperationsCalendar from "@/components/dashboard/OperationsCalendar";
import Link from "next/link";
import { AlertTriangle, Bell, Bus, CalendarDays, CalendarRange, ClipboardList, FileCheck2, Gauge, Plus, Wallet } from "lucide-react";
import {requireContext} from "@/lib/platform";
import {apiRequest} from "@/lib/bus";
import StaffShell from "@/components/StaffShell";
import {METRIC_TONES,type MetricTone} from "@/lib/metric-tones";

import { effectiveStatus } from "@/lib/branding";
import { CLAIM_STATUS_LABELS } from "@/lib/claim";
import {
  BarChart,
  BRANDING_STATUS_COLORS,
  CLAIM_STATUS_COLORS,
  DashCard,
  Donut,
  KpiCard,
  PipelineBento,
  RadialGauge,
  formatRpCompact,
} from "@/components/dashboard/Dash";
import { TrendChart, type TrendRange } from "@/components/dashboard/TrendChart";
import DashboardTilt from "@/components/dashboard/DashboardTilt";
import { CompanyDistribution, type BrandingBusInfo } from "@/components/dashboard/BrandingInsights";
import type { CountFormat } from "@/components/dashboard/CountUp";
import type { LucideIcon } from "lucide-react";

// Dashboard Utama — executive overview lintas modul (rombak Velora,
// 1 Des 2026: Premium Bento Dashboard mengikuti referensi
// Referensi Velora — susunan kartu, chart, dan karakternya direplikasi,
// isinya data operasional FIMO). Semua angka dari data aktual Branding +
// Klaim; kategori keuangan booking dan subsidi ditampilkan TERPISAH, tidak
// pernah dijumlahkan.

interface Bk {
  id: string;
  bus_id: string;
  brand_name: string;
  company_name: string | null;
  reference_no: string | null;
  start_date: string;
  end_date: string;
  status: string;
  created_at: string;
  pricing_snapshot: { monthlyRevenue?: number; totalWithPpn?: number } | null;
  branding_buses: { no_polisi: string } | null;
}
interface Cl {
  id: string;
  claim_number: string;
  operator_name: string;
  status: string;
  period_month: number;
  period_year: number;
  calculated_subsidy: number;
  created_at: string;
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** Delta deret (nilai terakhir vs sebelumnya); null = periode sebelumnya 0. */
const deltaOf = (values: number[]): { pct: number | null } => {
  if (values.length < 2) return { pct: 0 };
  const last = values[values.length - 1] ?? 0;
  const prev = values[values.length - 2] ?? 0;
  if (prev === 0) return { pct: last > 0 ? null : 0 };
  return { pct: ((last - prev) / prev) * 100 };
};

/** Lebar kartu (grid 12 kolom) dari jumlah kartu sebaris. */
const spanFor = (count: number): 3 | 4 | 6 | 12 =>
  count >= 4 ? 3 : count === 3 ? 4 : count === 2 ? 6 : 12;

interface KpiDef {
  label: string;
  icon: LucideIcon;
  tone: MetricTone;
  num: number;
  numFormat?: CountFormat;
  note: string;
  spark: number[];
  delta: { pct: number | null; label: string };
  href: string;
}

async function DashboardPage() {
  const ctx=await requireContext('platform.dashboard.view'),has=(code:string)=>ctx.permissions.includes(code);
  const result=await apiRequest('/dashboard');
  if(!result.ok)throw new Error('Gagal membaca dashboard.');
  const data=await result.json() as {today:string;buses:{id:string;no_polisi:string;hull_no:string|null;route:string|null}[];bookings:Bk[];claims:Cl[];
    spm:{month:string;count:number}[];revenue:{key:string;revenue:string;year_total:string}[];pipeline:{status:string;value:string}[];
    comparison:{m:number;profit:string;fines:string}[];
    subsidy?:{requested:string;approved:string;pct:number}};
  const {today,buses,bookings,claims}=data,year=Number(today.slice(0,4));
  const hasBranding=has('branding.booking.view')||has('branding.bus.view'),hasClaim=has('claim.claim.view'),hasSpm=has('spm.view'),canAddBranding=has('branding.booking.view') && has('branding.booking.manage');
  // Bucket tren memakai WIB (Asia/Jakarta): created_at tersimpan UTC,
  // sedangkan pengguna membaca "hari ini" dalam WIB.
  const wib = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  const wibDay = (iso: string) => wib(iso).toISOString().slice(0, 10);
  const wibMonthOf = (iso: string) => wibDay(iso).slice(0, 7);
  const wibHour = (iso: string) => wib(iso).getUTCHours();
  const todayWib = wibDay(new Date().toISOString());
  const totalClaims=claims.length,brandingLoadError=false;
  const eff = (b: Bk) => effectiveStatus(b.status, b.end_date);
  // "Booking Aktif" kanonik (Irisan 1): status efektif bukan SELESAI dan
  // beririsan dengan hari ini. Definisi lama (semua tanggal) pindah ke
  // catatan kartu — lihat activeAll di bawah.
  const activeToday = bookings.filter(b=>b.start_date<=today && b.end_date>=today && eff(b)!=="SELESAI");
  const activeAll = bookings.filter((b) => eff(b) !== "SELESAI");
  const running = activeToday;
  const busyBuses = new Set(running.map((b) => b.bus_id).filter(Boolean));
  const occupancy = buses.length ? Math.round((busyBuses.size / buses.length) * 100) : 0;

  const claimByStatus=new Map<string,number>();for(const c of claims)claimByStatus.set(c.status,(claimByStatus.get(c.status)??0)+1);
  const claimQueue = claimByStatus.get("IN_REVIEW") ?? 0;
  const claimSubmitted = claimByStatus.get("SUBMITTED") ?? 0;
  const claimDone = (claimByStatus.get("APPROVED") ?? 0) + (claimByStatus.get("COMPLETED") ?? 0);
  const bookingDone = bookings.filter((b) => eff(b) === "SELESAI").length;
  const subsidyDiajukanYear=Number(data.subsidy?.requested??0),subsidyApprovedYear=Number(data.subsidy?.approved??0);

  // Tren 6 bulan: aktivitas dibuat (booking & klaim per bulan pembuatan, WIB).
  const monthKeys: string[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(today.slice(0, 7) + "-01T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - i);
    monthKeys.push(d.toISOString().slice(0, 7));
  }
  const perMonth = (items: { created_at: string }[]) =>
    monthKeys.map((k) => items.filter((x) => wibMonthOf(x.created_at) === k).length);
  const bookingTrend = perMonth(bookings);
  const claimTrend = perMonth(claims);
  const trendLabels = monthKeys.map((k) => MONTH_SHORT[Number(k.slice(5, 7)) - 1]);
  // Tren klaim selesai per bulan pengajuan (klaim dibuat bulan itu yang
  // kini berstatus Disetujui/Selesai) — untuk kartu "Arus Klaim".
  const claimSelesaiTrend = monthKeys.map(
    (k) => claims.filter((c) => wibMonthOf(c.created_at) === k && (c.status === "APPROVED" || c.status === "COMPLETED")).length,
  );

  // Dataset toggle Hari/Minggu untuk chart tren (WIB).
  const countOnDay = (items: { created_at: string }[], day: string, hour?: number) =>
    items.filter((x) => wibDay(x.created_at) === day && (hour === undefined || wibHour(x.created_at) === hour)).length;
  const DAY_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
  const dayLabels = DAY_HOURS.map((h) => `${String(h).padStart(2, "0")}:00`);
  const dayBooking = DAY_HOURS.map((h) => countOnDay(bookings, todayWib, h));
  const dayClaim = DAY_HOURS.map((h) => countOnDay(claims, todayWib, h));
  const dayTotal = dayBooking.reduce((a, b) => a + b, 0) + dayClaim.reduce((a, b) => a + b, 0);
  const yesterdayWib = new Date(new Date(todayWib + "T00:00:00Z").getTime() - 864e5).toISOString().slice(0, 10);
  const yesterdayTotal = countOnDay(bookings, yesterdayWib) + countOnDay(claims, yesterdayWib);

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(new Date(todayWib + "T00:00:00Z").getTime() - (6 - i) * 864e5);
    return d.toISOString().slice(0, 10);
  });
  const weekLabels = weekDays.map((d) =>
    new Date(d + "T12:00:00Z").toLocaleDateString("id-ID", { weekday: "short", timeZone: "Asia/Jakarta" }),
  );
  const weekBooking = weekDays.map((d) => countOnDay(bookings, d));
  const weekClaim = weekDays.map((d) => countOnDay(claims, d));
  const weekTotal = weekBooking.reduce((a, b) => a + b, 0) + weekClaim.reduce((a, b) => a + b, 0);
  const prevWeekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(new Date(todayWib + "T00:00:00Z").getTime() - (13 - i) * 864e5);
    return d.toISOString().slice(0, 10);
  });
  const prevWeekTotal = prevWeekDays.reduce((s, d) => s + countOnDay(bookings, d) + countOnDay(claims, d), 0);

  const monthTotal = bookingTrend.reduce((a, b) => a + b, 0) + claimTrend.reduce((a, b) => a + b, 0);
  const firstMonth = new Date(monthKeys[0] + "-01T00:00:00Z");
  const prevMonthKeys = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(firstMonth);
    d.setUTCMonth(d.getUTCMonth() - 6 + i);
    return d.toISOString().slice(0, 7);
  });
  const prevMonthTotal = [...bookings, ...claims].filter((x) => prevMonthKeys.includes(wibMonthOf(x.created_at))).length;

  const trendRanges: Record<"day" | "week" | "month", TrendRange> = {
    day: {
      labels: dayLabels, booking: dayBooking, claim: dayClaim,
      total: dayTotal, prevTotal: yesterdayTotal,
      totalLabel: "aktivitas hari ini", prevLabel: "kemarin",
    },
    week: {
      labels: weekLabels, booking: weekBooking, claim: weekClaim,
      total: weekTotal, prevTotal: prevWeekTotal,
      totalLabel: "aktivitas 7 hari terakhir", prevLabel: "7 hari sebelumnya",
    },
    month: {
      labels: trendLabels, booking: bookingTrend, claim: claimTrend,
      total: monthTotal, prevTotal: prevMonthTotal,
      totalLabel: "aktivitas 6 bulan terakhir", prevLabel: "6 bulan sebelumnya",
    },
  };

  // Sparkline revenue bulanan branding (alokasi snapshot).
  const revenueSpark=monthKeys.map(k=>Number(data.revenue.find(r=>r.key===k)?.revenue??0));
  const yearRevenue=Number(data.revenue.filter(r=>r.key.startsWith(String(year))).at(-1)?.year_total??0);
  const bookingsByBus = new Map<string, BrandingBusInfo["bookings"]>();
  for (const booking of bookings) {
    bookingsByBus.set(booking.bus_id, [...(bookingsByBus.get(booking.bus_id) ?? []), {
      id: booking.id,
      brand_name: booking.brand_name,
      company_name: booking.company_name,
      start_date: booking.start_date,
      end_date: booking.end_date,
      status: eff(booking),
    }]);
  }
  const insightBuses: BrandingBusInfo[] = buses.map((bus) => ({ ...bus, bookings: bookingsByBus.get(bus.id) ?? [] }));

  const claimDonut = Object.keys(CLAIM_STATUS_LABELS).map((s) => ({
    label: CLAIM_STATUS_LABELS[s],
    value: claimByStatus.get(s) ?? 0,
    color: CLAIM_STATUS_COLORS[s],
  }));

  // Pipeline Branding per status efektif + nilai kontrak dari snapshot
  // (totalWithPpn) — pola "pipeline by stage" untuk dashboard v2.0.
  const STAGE_ORDER = ["BOOKING", "PROSES", "BERJALAN", "SELESAI"] as const;
  const STAGE_LABELS: Record<string, string> = {
    BOOKING: "Booking",
    PROSES: "Proses",
    BERJALAN: "Berjalan",
    SELESAI: "Selesai",
  };
  const pipeline = STAGE_ORDER.map((s) => {
    const items = bookings.filter((b) => eff(b) === s);
    return {
      label: STAGE_LABELS[s],
      count: items.length,
      value: Number(data.pipeline.find(p=>p.status===s)?.value??0),
      color: BRANDING_STATUS_COLORS[s],
    };
  });
  const date30 = new Date(new Date(todayWib + "T00:00:00Z").getTime() - 30 * 864e5).toISOString().slice(0, 10);
  const baru30 = bookings.filter((b) => wibDay(b.created_at) >= date30).length;
  const selesaiCount = pipeline.find((s) => s.label === "Selesai")?.count ?? 0;

  // Kartu "Perlu Perhatian": antrean nyata yang menunggu tindakan.
  // Tiap baris menaut ke DAFTAR berfilter yang angkanya cocok (Irisan 4,
  // Codex #2) — bukan ke overview modul.
  const in14 = new Date(new Date(today).getTime() + 14 * 864e5).toISOString().slice(0, 10);
  const expiringSoon = bookings.filter(
    (b) => eff(b) !== "SELESAI" && b.end_date >= today && b.end_date <= in14,
  ).length;
  const attention: { label: string; count: number; href: string; color: string }[] = [
    ...(hasClaim
      ? [
          { label: "Klaim menunggu verifikasi", count: claimQueue, href: "/claim/list?status=IN_REVIEW", color: "#d97706" },
          { label: "Klaim diajukan, belum diproses", count: claimSubmitted, href: "/claim/list?status=SUBMITTED", color: "#2563eb" },
        ]
      : []),
    ...(hasBranding
      ? [
          { label: "Booking berakhir dalam 14 hari", count: expiringSoon, href: "/branding/bookings?ending=14", color: "#dc2626" },
          { label: "Booking sedang berjalan", count: running.length, href: `/branding/bookings?start=${today}&end=${today}`, color: "#177245" },
        ]
      : []),
  ].filter((a) => a.count > 0);
  const attentionTotal = attention.reduce((s, a) => s + a.count, 0);
  // Dua tile utama kartu gelap: klaim menunggu verifikasi + booking yang
  // berakhir ≤14 hari; bila salah satunya tidak ada, lengkapi dari antrean lain.
  const tiles: { label: string; short: string; count: number; href: string }[] = [];
  const tileShort: Record<string, string> = {
    "Klaim menunggu verifikasi": "Menunggu verifikasi",
    "Booking berakhir dalam 14 hari": "Berakhir ≤14 hari",
    "Klaim diajukan, belum diproses": "Diajukan",
    "Booking sedang berjalan": "Berjalan",
  };
  for (const label of ["Klaim menunggu verifikasi", "Booking berakhir dalam 14 hari"]) {
    const t = attention.find((a) => a.label === label);
    if (t) tiles.push({ ...t, short: tileShort[t.label] ?? t.label });
  }
  for (const a of attention) {
    if (tiles.length >= 2) break;
    if (!tiles.some((t) => t.label === a.label)) tiles.push({ ...a, short: tileShort[a.label] ?? a.label });
  }
  const otherRows = attention.filter((a) => !tiles.some((t) => t.label === a.label));
  const urgent = attention.find((a) => a.label === "Booking berakhir dalam 14 hari") ?? attention[0];

  type Act = { when: string; module: "branding" | "claim"; title: string; desc: string; status: string; href: string };
  const activity: Act[] = [
    ...bookings.slice(0, 8).map((b): Act => ({
      when: b.created_at,
      module: "branding",
      title: b.brand_name,
      desc: `${b.branding_buses?.no_polisi ?? "-"} · ${b.start_date} s.d. ${b.end_date}`,
      status: eff(b),
      href: "/branding/bookings",
    })),
    ...claims.slice(0, 8).map((c): Act => ({
      when: c.created_at,
      module: "claim",
      title: c.claim_number,
      desc: `${c.operator_name} · Periode ${c.period_month}/${c.period_year}`,
      status: CLAIM_STATUS_LABELS[c.status] ?? c.status,
      href: `/claim/${c.id}`,
    })),
  ]
    .sort((a, b) => b.when.localeCompare(a.when))
    .slice(0, 8);

  // 4 KPI kanonik (Velora): angka + delta vs bulan lalu + mini bar sparkline.
  // Bila hanya satu modul berizin, baris dilengkapi KPI modul itu (tetap 3).
  const kpis: KpiDef[] = [];
  if (hasBranding) {
    kpis.push(
      { label: "Total Armada", icon: Bus, tone: METRIC_TONES.armada, num: buses.length, note: `${Math.max(0, buses.length - busyBuses.size)} bus tersedia hari ini`, spark: bookingTrend, delta: { ...deltaOf(bookingTrend), label: "vs bulan lalu" }, href: "/branding/rekap-bus" },
      { label: "Booking Aktif", icon: CalendarRange, tone: METRIC_TONES.bookingAktif, num: activeToday.length, note: `${activeAll.length} booking belum selesai · okupansi ${occupancy}%`, spark: bookingTrend, delta: { ...deltaOf(bookingTrend), label: "vs bulan lalu" }, href: `/branding/bookings?start=${today}&end=${today}` },
      { label: `Pendapatan ${year}`, icon: Wallet, tone: METRIC_TONES.revenueBranding, num: yearRevenue, numFormat: "rpCompact", note: "Branding · alokasi tahun berjalan · sebelum PPN", spark: revenueSpark, delta: { ...deltaOf(revenueSpark), label: "vs bulan lalu" }, href: `/branding/pendapatan?myear=${year}` },
    );
  }
  if (hasClaim) {
    if (!hasBranding) {
      kpis.push(
        { label: "Total Pengajuan Klaim", icon: ClipboardList, tone: METRIC_TONES.totalKlaim, num: totalClaims, note: "seluruh klaim subsidi tercatat", spark: claimTrend, delta: { ...deltaOf(claimTrend), label: "vs bulan lalu" }, href: "/claim/list" },
      );
    }
    kpis.push(
      { label: "Menunggu Verifikasi", icon: FileCheck2, tone: METRIC_TONES.inReview, num: claimQueue, note: `${claimSubmitted} diajukan belum diproses`, spark: claimTrend, delta: { ...deltaOf(claimTrend), label: "vs bulan lalu" }, href: "/claim/list?status=IN_REVIEW" },
    );
    if (!hasBranding) {
      kpis.push(
        { label: `Subsidi Disetujui ${year}`, icon: Gauge, tone: METRIC_TONES.subsidiDisetujui, num: subsidyApprovedYear, numFormat: "rpCompact", note: "Klaim — status Disetujui / Selesai", spark: claimTrend, delta: { ...deltaOf(claimTrend), label: "vs bulan lalu" }, href: `/claim/list?status=APPROVED,COMPLETED&year=${year}` },
      );
    }
  }

  const gaugeLegend = [
    { label: "Ter-booking", value: busyBuses.size, color: "#0e9594" },
    { label: "Tersedia", value: Math.max(0, buses.length - busyBuses.size), color: "#177245" },
    { label: "Booking aktif", value: activeToday.length, color: "#d97706" },
  ];
  const claimPct = totalClaims > 0 ? Math.round((claimDone / totalClaims) * 100) : 0;
  const bookingPct = bookings.length > 0 ? Math.round((bookingDone / bookings.length) * 100) : 0;
  const subsidiPct = data.subsidy?.pct??0;

  const liveLabel = `${new Date().toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" })} · ${new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })} WIB`;
  const initials = (title: string) => {
    const letters = title.replace(/[^A-Za-z]/g, "");
    return (letters.slice(0, 2) || "—").toUpperCase();
  };

  const row3Count = (hasBranding ? 1 : 0) + 1;
  const row4Count = (hasClaim ? 3 : 0) + (hasBranding ? 1 : 0);

  return (
    <StaffShell><div className="dash-v2 velora">
      <DashboardTilt />
      <div className="page-head velora-head">
        <div>
          <span className="velora-live">
            <i className="velora-live-dot" />
            Live · {liveLabel}
          </span>
          <h1>Dashboard</h1>
          <p className="subtitle">
            Halo, {ctx.display_name || ctx.username}. Berikut ringkasan operasional Trans Jogja.
          </p>
        </div>
        <div className="velora-actions">
          <a className="velora-btn ghost" href="#kalender"><CalendarDays size={16} /> Kalender</a>
          {has("platform.notifications.view") && (
            <Link href="/notifications" className="velora-btn ghost">
              <Bell size={16} /> Notifikasi
            </Link>
          )}
          {canAddBranding && (
            <Link href="/branding/bookings?baru=1" className="velora-btn primary">
              Tambah Branding
              <span className="velora-btn-plus">
                <Plus size={15} />
              </span>
            </Link>
          )}
        </div>
      </div>

      {(hasBranding || hasClaim || hasSpm) && (
        <>
          <div className="velora-grid">
            {kpis.map((k, i) => (
              <KpiCard
                key={k.label}
                span={spanFor(kpis.length)}
                label={k.label}
                icon={k.icon}
                tone={k.tone}
                num={k.num}
                numFormat={k.numFormat}
                note={k.note}
                spark={k.spark}
                sparkKind="line"
                delta={k.delta}
                delay={0.02 + i * 0.04}
                href={k.href}
              />
            ))}
          </div>

          <div className="velora-grid">
            <TrendChart ranges={trendRanges} span={hasBranding ? 5 : 8} />
            {hasBranding && (
              <DashCard span={3} title="Okupansi Armada" sub={`Total ${buses.length} bus terdaftar`}>
                <RadialGauge value={occupancy} centerLabel="ter-booking hari ini" legend={gaugeLegend} />
              </DashCard>
            )}
            <section className="dash-card velora-dark-card span-4">
              <div className="velora-dark-head">
                <div>
                  <h3>
                    <AlertTriangle size={16} /> Perlu Perhatian
                  </h3>
                  <p>Klaim &amp; booking yang menunggu tindakan</p>
                </div>
                <span className="velora-dark-pill">{attentionTotal} antrean</span>
              </div>
              {attention.length === 0 ? (
                <p className="velora-dark-empty">Tidak ada antrean mendesak saat ini.</p>
              ) : (
                <>
                  <div className="velora-dark-tiles">
                    {tiles.map((t) => (
                      <Link key={t.label} href={t.href} className="velora-dark-tile">
                        <strong>{t.count}</strong>
                        <span>{t.short}</span>
                      </Link>
                    ))}
                  </div>
                  <div className="velora-dark-progress">
                    {hasClaim && (
                      <div className="velora-dark-prow">
                        <div className="velora-dark-plabel">
                          <span>Klaim selesai</span>
                          <b>
                            {claimDone}/{totalClaims}
                          </b>
                        </div>
                        <div className="velora-dark-track">
                          <span style={{ width: `${claimPct}%`, background: "#a78bfa" }} />
                        </div>
                      </div>
                    )}
                    {hasBranding && (
                      <div className="velora-dark-prow">
                        <div className="velora-dark-plabel">
                          <span>Booking selesai</span>
                          <b>
                            {bookingDone}/{bookings.length}
                          </b>
                        </div>
                        <div className="velora-dark-track">
                          <span style={{ width: `${bookingPct}%`, background: "#2dd4bf" }} />
                        </div>
                      </div>
                    )}
                  </div>
                  {otherRows.length > 0 && (
                    <div className="velora-dark-rows">
                      {otherRows.map((a) => (
                        <Link key={a.label} href={a.href} className="velora-dark-row">
                          <i className="attn-dot" style={{ background: a.color }} />
                          <span>{a.label}</span>
                          <b className="attn-num">{a.count}</b>
                        </Link>
                      ))}
                    </div>
                  )}
                  {urgent && (
                    <div className="velora-dark-strip">
                      <div>
                        <b>{urgent.label}</b>
                        <span>{urgent.count} menunggu tindakan</span>
                      </div>
                      <Link href={urgent.href} className="velora-dark-assign">
                        Lihat
                      </Link>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>

        </>
      )}

      <OperationsCalendar analytics={process.env.UMAMI_ENDPOINT && process.env.UMAMI_WEBSITE_ID
        ? {endpoint:process.env.UMAMI_ENDPOINT,website:process.env.UMAMI_WEBSITE_ID} : null} today={today} categories={[
        ...(has("branding.booking.view")?["Branding"]:[]), ...(hasSpm?["SPM","Denda SPM"]:[]),
        ...(hasClaim?["Klaim subsidi"]:[]), ...(has("branding.documents.view")?["Nota Dinas"]:[]),
        ...(has("branding.reports.view")?["Klaim branding"]:[])
      ]}/>
      {!!data.comparison?.length&&<ProfitChart year={year} data={data.comparison}/>}

      {(hasBranding || hasClaim || hasSpm) && (
        <>
          <div className="velora-grid">
            {hasBranding && (
              <DashCard span={spanFor(row3Count)} title="Pipeline Branding" sub="Booking per tahap beserta nilai kontraknya (snapshot, termasuk PPN)">
                <PipelineBento stages={pipeline} activeCount={activeAll.length} baru30={baru30} selesai={selesaiCount} net={baru30 - selesaiCount} />
              </DashCard>
            )}
            <DashCard
              span={spanFor(row3Count)}
              title="Aktivitas Terbaru"
              sub="Lintas modul, urut waktu pembuatan"
              action={<Link href="/branding/bookings" className="small-text">Branding</Link>}
            >
              {activity.length === 0 ? (
                <p className="kpi-note">Belum ada aktivitas tercatat.</p>
              ) : (
                <div className="velora-activity">
                  {activity.map((a, i) => (
                    <Link key={i} href={a.href} className="velora-act-row">
                      <span className={`velora-avatar ${a.module}`}>{initials(a.title)}</span>
                      <span className="velora-act-main">
                        <b>{a.title}</b>
                        <span>{a.desc}</span>
                      </span>
                      <span className="velora-act-side">
                        <span className="tag">{a.status}</span>
                        <span className="velora-act-time">
                          {new Date(a.when).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </DashCard>
          </div>

          <div className="velora-grid">
            {hasClaim && (
              <DashCard span={spanFor(row4Count)} title="Arus Klaim" sub="Diajukan vs selesai per bulan pengajuan, 6 bulan terakhir">
                <BarChart
                  labels={trendLabels}
                  series={[
                    { name: "Diajukan", color: "#0e9594", values: claimTrend },
                    { name: "Selesai", color: "#a78bfa", values: claimSelesaiTrend },
                  ]}
                />
              </DashCard>
            )}
            {hasClaim && (
              <DashCard span={spanFor(row4Count)} title="Status Klaim" sub="Seluruh pengajuan tercatat (hitungan exact)">
                <Donut data={claimDonut} centerValue={String(totalClaims)} centerLabel="klaim" />
              </DashCard>
            )}
            {hasBranding && (
              <DashCard span={spanFor(row4Count)} title="Distribusi Branding Berdasarkan Company" sub="Proporsi bus terbranding hari ini">
                <CompanyDistribution buses={insightBuses} today={today} loadError={brandingLoadError} />
              </DashCard>
            )}
            {hasClaim && (
              <DashCard span={spanFor(row4Count)} title={`Ringkasan Subsidi ${year}`} sub="Klaim subsidi tahun berjalan">
                <div className="velora-subsidi">
                  <div className="velora-subsidi-num">
                    <strong>{formatRpCompact(subsidyApprovedYear)}</strong>
                    <span>
                      disetujui · dari {formatRpCompact(subsidyDiajukanYear)} diajukan
                    </span>
                  </div>
                  <div className="pipe-track">
                    <div className="pipe-fill" style={{ width: `${subsidiPct}%` }} />
                  </div>
                  <div className="velora-subsidi-meta">
                    <span>{totalClaims.toLocaleString("id-ID")} pengajuan tercatat</span>
                    <Link href={`/claim/list?status=APPROVED,COMPLETED&year=${year}`}>Lihat klaim disetujui →</Link>
                  </div>
                </div>
              </DashCard>
            )}
          </div>

        </>
      )}

    </div>
    </StaffShell>
  );
}

export default withRequestFeedback(DashboardPage);
