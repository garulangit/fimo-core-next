import { PDFDocument } from "pdf-lib";
import { buildReportPdf } from "./report-pdf";
import {paper,cents,money,description,monthName} from "./spm-document";
export interface AppendixFinding {
 description:string;tariff:string|null;line_amount:string|null;explanation:string|null;occurred_date:string;occurred_time:string|null;fleet_no:string;operator:string;violation_code:string;status:string;clarification:boolean;eligible:boolean;
 dishub_evidence:string|null;operator_evidence:string|null;dishub_duration_min:number|null;operator_duration_min:number|null
}
function formatDurationMin(n:number|null){if(n===null)return "—";return n<60?n+" mnt":Math.floor(n/60)+" jam"+(n%60?" "+n%60+" mnt":"");}
export async function renderSpmLetter(month:string,findings:AppendixFinding[]){
 const periodLabel=monthName(month);
 const sheet=await paper('FIMO · Rekonsiliasi SPM · '+periodLabel);
 const {write,table,room}=sheet;
 const last=new Date(month+'-01T00:00Z');
 last.setUTCMonth(last.getUTCMonth()+1,0);
 write('L. Rekapitulasi Klarifikasi Pelanggaran SPM Trans Jogja Bulan '+periodLabel,true,12,15);
 write('Menindaklanjuti Laporan Pemantauan CCTV dan Pengawasan Bus Trans Jogja periode 1 - '+last.getUTCDate()+' '+periodLabel+', berikut kami sampaikan laporan tindak lanjut Pelanggaran Standar Pelayanan Minimal sebagai bagian dari klarifikasi terkait laporan tersebut.',false,11,14);
 function recap(n:number,title:string,rows:AppendixFinding[],byOperator:boolean){
   const groups=new Map<string,AppendixFinding[]>();
   for(const r of rows){
     const key=JSON.stringify([r.violation_code,byOperator?r.operator:null,r.tariff]);
     if(!groups.has(key))groups.set(key,[]);
     groups.get(key)!.push(r);
   }
   const total=(list:AppendixFinding[])=>list.some(r=>r.line_amount==null)?'Periksa tarif':money(list.reduce((a,r)=>a+cents(r.line_amount!),0n));
   room(90);
   write('Tabel '+n+'  '+title+' · '+periodLabel,true,10,10);
   const head=['Pergub 110/2024','Deskripsi pelanggaran',...(byOperator?['Operator']:[]),'Jumlah','Tarif','Jumlah denda'];
   const items=Array.from(groups.values(),rows=>{
     const r=rows[0];
     return [r.violation_code==='OP-006'?'Teknis No. 6':r.violation_code,description(r.violation_code,r.description).slice(0,160),
       ...(byOperator?[r.operator]:[]),String(rows.length),r.tariff?money(cents(r.tariff)):'-',total(rows)];
   });
   table(byOperator?[75,119,85,43,78,93]:[75,204,43,78,93],[head,...items,
     ['Total','',...(byOperator?['']:[]),String(rows.length),'',total(rows)]]);
 }
 recap(13,'Total pelanggaran awal',findings,true);
 write('Berikut klarifikasi atas laporan pemantauan. Rincian jurnal operasional, kendala, durasi dan keputusan per kejadian disajikan pada Lampiran A.');
 const eligible=findings.filter(r=>r.eligible);
 recap(14,'Klarifikasi pelanggaran SPM per operator',eligible,true);
 write('Jumlah kejadian yang disetujui dan memenuhi syarat penetapan tercatat '+eligible.length+' dari '+findings.length+' kejadian.');
 recap(15,'Total setelah klarifikasi',eligible,false);
 write('Demikian laporan ini kami sampaikan. Atas perhatian dan kerja samanya kami ucapkan terima kasih.');
 const letter=sheet.finish();
  const summaryPdf = await buildReportPdf({
    title: "Lampiran A — Laporan Rekonsiliasi Pelanggaran SPM",
    subtitle: `Periode ${periodLabel} · data regulator dibandingkan dengan laporan operator · nilai denda hanya dari status Disetujui`,
    orientation: "landscape",
    columns: [
      { header: "No", w: 24, align: "c" }, { header: "Tanggal / Waktu", w: 82, align: "c" },
      { header: "Armada", w: 60, align: "c" }, { header: "Operator", w: 80, align: "l" },
      { header: "Kode", w: 48, align: "c" }, { header: "Durasi Regulator", w: 76, align: "c" },
      { header: "Durasi Operator", w: 76, align: "c" }, { header: "Status", w: 82, align: "c" },
      { header: "Bukti Regulator / Operator", w: 200, align: "l" },
    ],
    rows: findings.map((f, i) => [
      String(i + 1), `${f.occurred_date}${f.occurred_time ? ` ${f.occurred_time}` : ""}`, f.fleet_no,
      f.operator, f.violation_code, formatDurationMin(f.dishub_duration_min),
      formatDurationMin(f.operator_duration_min), f.clarification ? "Klarifikasi Diajukan (gugur dari penetapan)" : f.status === "Rejected" ? "Rejected (GUGUR)" : f.status,
      `Regulator: ${f.dishub_evidence ?? "-"} | Operator: ${f.operator_evidence ?? "Belum ada data"} | Catatan: ${f.explanation??"-"}`,
    ]),
    fileNote: "Kode OP-006: durasi perbaikan operator kosong atau < 180 menit = Klarifikasi Diajukan (gugur dari penetapan); tepat 180 menit atau lebih tetap diperiksa sebagai pelanggaran.",
  });
  const appendix = await PDFDocument.load(summaryPdf);
  const report = await PDFDocument.create();
  (await report.copyPages(letter,letter.getPageIndices())).forEach(p=>report.addPage(p));
  const appendixPages = await report.copyPages(appendix, appendix.getPageIndices());
  appendixPages.forEach((p) => report.addPage(p));
  return report.save();
}
