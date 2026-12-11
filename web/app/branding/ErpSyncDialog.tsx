"use client";

import { useRef } from "react";
import { RefreshCw } from "lucide-react";

export default function ErpSyncDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" className="btn ghost" onClick={() => dialog.current?.showModal()}>
      <RefreshCw size={16} /> Sync ERP
    </button>
    <dialog ref={dialog} aria-labelledby="erp-sync-title" style={{maxWidth:"min(26rem, 90vw)",padding:"1.25rem",border:"1px solid var(--border)",borderRadius:12,background:"var(--surface)",color:"inherit"}}>
      <h2 id="erp-sync-title">Sync ERP</h2>
      <strong>ERP belum terhubung</strong>
      <p>Invoice dan pembayaran akan tersedia setelah koneksi baca ERP dikonfigurasi.</p>
      <form method="dialog"><button className="btn secondary">Tutup</button></form>
    </dialog>
  </>;
}
