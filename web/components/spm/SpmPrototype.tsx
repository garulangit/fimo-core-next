"use client";
import {clientFetch} from '@/lib/client-request';

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, BadgeCheck, CircleDollarSign, FileCheck2, FileClock, ShieldAlert } from "lucide-react";
import { todayJakarta } from "@/lib/branding";
import { type SpmFinding, type SpmRate } from "@/lib/spm";
import { rateToViolationRate, type ViolationRate } from "./spm-data";
import { SpmPager } from "./SpmPager";
import { SpmStatusBadge } from "@/components/datatable/StatusBadge";

const money = (n: string|number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n as number);

import type {Fine as PenaltyLite} from './Penalties';
import {SpmCharts} from './SpmCharts';

export default function SpmPrototype() {
  const [findings, setFindings] = useState<SpmFinding[]>([]);
  const [rates, setRates] = useState<ViolationRate[]>([]);
  const [penalties, setPenalties] = useState<PenaltyLite[]>([]);
  const [source, setSource] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  const [period, setPeriod] = useState(todayJakarta().slice(0,4));
  const [month, setMonth] = useState(todayJakarta().slice(5,7));
  const [operator, setOperator] = useState("Semua operator");
  const [category, setCategory] = useState("Semua pelanggaran");
  const [tPage, setTPage] = useState(1);
  const [tSort, setTSort] = useState<{ key: "date" | "fleet" | "type" | "status" | "tarif"; dir: 1 | -1 } | null>(null);
  const toggleTSort = (key: "date" | "fleet" | "type" | "status" | "tarif") => {
    setTSort((prev) => (prev?.key === key ? { key, dir: prev.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
    setTPage(1);
  };
  const tSortMark = (key: string) => (tSort?.key === key ? (tSort.dir === 1 ? " ↑" : " ↓") : "");
  const [tPer, setTPer] = useState(25);
  useEffect(() => { setTPage(1); }, [month, period, operator, category]);

  useEffect(() => {
    const controller = new AbortController();
    async function read(path: string) {
      const response = await clientFetch("/api/spm/" + path, {signal: controller.signal});
      if (!response.ok) throw new Error("Gagal memuat sumber SPM");
      return response.json();
    }
    setSource("loading");
    Promise.all([read("findings"), read("rates"), read("penalties")])
      .then(([f, r, p]) => {
        if (controller.signal.aborted) return;
        setFindings(f.findings);
        setRates(r.rates.map(rateToViolationRate));
        setPenalties(p.penalties);
        setSource("ready");
      }).catch(() => {
        if (!controller.signal.aborted) setSource("error");
      });
    return () => controller.abort();
  }, [retry]);

  type Totals={annual:{month:number;total:string;count:number;height:number}[];operators:Record<string,{total:string;width:number}>;categories:Record<string,string>;total:string;ytd:string};
  const validYear = /^20[0-9]{2}$|^2100$/.test(period);
  const params = new URLSearchParams({year: period, month});
  if (operator !== "Semua operator") params.set("operator", operator);
  if (category !== "Semua pelanggaran") params.set("code", category);
  const query = params.toString();
  const [overview, setOverview] = useState<{query: string; data: Totals | null}>();
  const totals = overview?.query === query ? overview.data : undefined;
  useEffect(() => {
    if (!validYear) return;
    const controller = new AbortController();
    setOverview(undefined);
    clientFetch("/api/spm/overview?" + query, {signal: controller.signal})
      .then(async response => {
        if (!response.ok) throw new Error("Gagal memuat ringkasan SPM");
        return response.json();
      })
      .then(data => {
        if (!controller.signal.aborted) setOverview({query, data});
      }).catch(() => {
        if (!controller.signal.aborted) setOverview({query, data: null});
      });
    return () => controller.abort();
  }, [query, validYear, retry]);

  function resetFilters() {
    const today = todayJakarta();
    setPeriod(today.slice(0, 4));
    setMonth(today.slice(5, 7));
    setOperator("Semua operator");
    setCategory("Semua pelanggaran");
  }
  const amountFor=(code:string)=>rates.find(r=>r.kode_pelanggaran===code)?.besar_denda_rp||"0";
  const yearRows=findings.filter(r=>r.date.startsWith(period) && (operator==="Semua operator" || r.operator===operator) && (category==="Semua pelanggaran" || r.type===category));
  const rows = yearRows.filter((r) => r.date.slice(5, 7) === month);
  const sortedRows = tSort
    ? [...rows].sort((a, b) => {
        const val = (r: (typeof rows)[number]): string | number => {
          switch (tSort.key) {
            case "date": return r.date;
            case "fleet": return r.fleet;
            case "type": return r.type;
            case "status": return r.status;
            case "tarif": return amountFor(r.type);
          }
        };
        const va = val(a);
        const vb = val(b);
        const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "id-ID",{numeric:tSort.key==="tarif"});
        return cmp * tSort.dir;
      })
    : rows;
  const finalizedIds = new Set(penalties.filter(p=>p.docStatus==='Finalized').map(p=>p.findingId));
  const kpis: [string, string | number, ReactNode][] = [
    ['Potensi bulan ini · tarif master',money(totals?.total??'0'),<CircleDollarSign key="i"/>],
    ['Temuan bulan ini',rows.length,<AlertTriangle key="i"/>],
    ['Perlu pemeriksaan',rows.filter(r=>r.queue==='review').length,<FileClock key="i"/>],
    ['Denda final',rows.filter(r=>finalizedIds.has(r.id)).length,<FileCheck2 key="i"/>]
  ];
  const categories = [...new Set(findings.map((r) => r.type))];
  const anyUnverified = rates.some((r) => r.status_data !== "TERVERIFIKASI");
  return <div className="spm-demo">
    {anyUnverified && <div className="spm-banner"><ShieldAlert size={18} /><span><b>Tarif belum terverifikasi</b> — master tarif berasal dari CSV sumber dan belum diverifikasi ke dokumen resmi. Nominal bersifat indikatif sampai tarif resmi dimasukkan di menu Besaran Denda.</span></div>}
    <div className="spm-filters"><label>Bulan<select value={month} onChange={(e) => setMonth(e.target.value)}>{Array.from({ length: 12 }, (_, i) => { const value = String(i + 1).padStart(2, "0"); return <option key={value} value={value}>{new Date(2000, i, 1).toLocaleDateString("id-ID", { month: "long" })}</option>; })}</select></label><label>Tahun<input type="number" min="2000" max="2100" aria-invalid={!validYear} value={period} onChange={(e) => setPeriod(e.target.value)} /></label><label>Operator<select value={operator} onChange={(e) => setOperator(e.target.value)}>{["Semua operator", "PT AMI", "PT JTT", "Vendor Outsourcing SDM", "Belum terklasifikasi"].map((x) => <option key={x}>{x}</option>)}</select></label><label>Jenis pelanggaran<select value={category} onChange={(e) => setCategory(e.target.value)}><option>Semua pelanggaran</option>{categories.map((x) => <option key={x}>{x}</option>)}</select></label>
      <button className="btn secondary" type="button" onClick={resetFilters}>Reset filter</button>
    </div>
    {!validYear ? <p role="alert">Masukkan tahun antara 2000 dan 2100.</p> :
      source === "error" || totals === null ? (
        <div className="alert error" role="alert">
          Data SPM belum dapat dimuat.{" "}
          <button className="btn small secondary" type="button" onClick={() => setRetry(n => n + 1)}>Coba lagi</button>
        </div>
      ) : source === "loading" || !totals ? <p role="status">Memuat data SPM…</p> : <>
    <section className="spm-kpis">{kpis.map(([label, value, icon]) => <article className="card spm-kpi" key={label}><span>{icon}</span><small>{label}</small><strong>{value}</strong></article>)}</section>
    <SpmCharts fines={penalties} year={period} month={month} operator={operator} code={category} onMonth={setMonth} onCode={setCategory}/>
    <section className="card spm-panel"><h2>Temuan bulan terpilih</h2><div className="table-wrap"><table className="mtable dt-table"><thead><tr><th><button type="button" className="dt-sort-btn" onClick={() => toggleTSort("date")}>Tanggal{tSortMark("date")}</button></th><th><button type="button" className="dt-sort-btn" onClick={() => toggleTSort("fleet")}>Armada{tSortMark("fleet")}</button></th><th>Operator terpetakan</th><th><button type="button" className="dt-sort-btn" onClick={() => toggleTSort("type")}>Jenis{tSortMark("type")}</button></th><th><button type="button" className="dt-sort-btn" onClick={() => toggleTSort("status")}>Status{tSortMark("status")}</button></th><th><button type="button" className="dt-sort-btn" onClick={() => toggleTSort("tarif")}>Tarif master{tSortMark("tarif")}</button></th><th>Sumber</th></tr></thead><tbody>{sortedRows.slice((tPage - 1) * tPer, tPage * tPer).map((r) => <tr key={r.id}><td data-label="Tanggal">{r.date}</td><td data-label="Armada">{r.fleet}</td><td data-label="Operator">{r.mappedOperator}</td><td data-label="Jenis">{r.type}</td><td data-label="Status"><SpmStatusBadge status={r.status} /></td><td data-label="Tarif master">{money(amountFor(r.type))}</td><td data-label="Sumber">{r.sourceCode || "Impor Dishub"}</td></tr>)}{!rows.length && <tr><td colSpan={7}>Tidak ada temuan untuk filter ini.</td></tr>}</tbody></table></div><SpmPager page={tPage} per={tPer} total={rows.length} onPage={setTPage} onPer={setTPer} /><p className="muted"><BadgeCheck size={14} /> Hanya temuan Disetujui yang dapat masuk penetapan di menu Denda.</p></section>
    </>}
  </div>;
}
