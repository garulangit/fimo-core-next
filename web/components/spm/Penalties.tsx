'use client';
import {useEffect,useState} from 'react';
import {clientFetch} from '@/lib/client-request';
import {todayJakarta} from '@/lib/branding';
import {type SpmFinding, PENALTY_DOC_STATUSES} from '@/lib/spm';
import {OPERATORS} from './spm-data';
import {Download,FileCheck,Send} from 'lucide-react';

export type Fine={id:string;findingId:string;docStatus:string;operator:string;code:string;date:string;fleet:string;amount:string;rate:string;quantity:string;sourceRef:string};
type Doc={id:string;number:string;kind:string;operator:string;periods:string[];issued:string;total:string;delivery:Record<string,{day:string;note:string}>};
export const rupiah=(x:bigint)=>'Rp '+(x/100n).toLocaleString('id-ID')+(x%100n?','+String(x%100n).padStart(2,'0'):'');
export const sum=(rows:Fine[])=>rows.reduce((v,r)=>{const [n,d='']=r.amount.split('.');return v+BigInt(n)*100n+BigInt(d.padEnd(2,'0').slice(0,2))},0n);
const fmt=(n:string)=>'Rp '+(new Intl.NumberFormat('id-ID',{maximumFractionDigits:2}).format as unknown as (s:string)=>string)(n);
const monthName=(m:string)=>new Date(m+'-01T00:00Z').toLocaleDateString('id-ID',{month:'long',year:'numeric',timeZone:'UTC'});
const api=async(path:string,body?:object,method='POST')=>(await clientFetch('/api/spm/'+path,body?{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})).json();
function csv(list:Fine[]){
 const escape=(v:string)=>'"'+(/^[=+@-]/.test(v)?"'":"")+String(v??'').replaceAll('"','""')+'"';
 const rows=[['Tanggal','Operator','Bus','Referensi','Kode','Volume','Tarif','Jumlah','Status'],...list.map(r=>[r.date,r.operator,r.fleet,r.sourceRef,r.code,r.quantity,r.rate,r.amount,r.docStatus])];
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(row=>row.map(escape).join(',')).join('\r\n')],{type:'text/csv'}));
 a.download='Denda-SPM.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
type Task={kind:'BA'|'LETTER';operator:string;period:string};
export default function Penalties({canManage}:{canManage:boolean}){
 const today=todayJakarta();
 const [period,change]=useState(today.slice(0,7)),[operator,filter]=useState('');
 const [data,set]=useState<{findings:SpmFinding[];penalties:Fine[];docs:Doc[]}>({findings:[],penalties:[],docs:[]});
 const [task,start]=useState<Task|null>(null),[busy,wait]=useState(false),[notice,say]=useState('');
 const [preview,show]=useState<{url:string;hash:string;body:object}|null>(null);
 const [delivery,mark]=useState<Doc|null>(null);
 const [error,fail]=useState('');
 async function refresh(){
  const [f,p,docs]=await Promise.all([api('findings'),api('penalties'),api('documents')]);
  set({findings:f.findings,penalties:p.penalties,docs});
 }
 useEffect(()=>{refresh().catch(e=>fail(e.message));},[]);
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
 async function run(action:()=>Promise<string>){
  if(busy)return;
  wait(true);say('');fail('');
  try{say(await action());await refresh();}
  catch(e){fail(e instanceof Error?e.message:'Operasi gagal');}
  finally{wait(false);}
 }
 const {findings,penalties,docs}=data;
 const inPeriod=(r:{operator:string;date:string})=>r.date.startsWith(period)&&(!operator||r.operator===operator);
 const pending=findings.filter(r=>inPeriod(r)&&r.eligible&&!r.locked);
 const selected=penalties.filter(inPeriod);
 const months=[...new Set([...findings.map(r=>r.date.slice(0,7)),...penalties.map(r=>r.date.slice(0,7)),today.slice(0,7)])].sort().reverse();
 const doc=(kind:string,op:string,m:string)=>docs.find(d=>d.kind===kind&&d.operator===op&&d.periods.includes(m));
 const available=months.filter(m=>task&&doc('BA',task.operator,m)&&!doc('LETTER',task.operator,m));
 const determine=()=>run(async()=>{
  const result=await api('penalties',{period,operator:operator||undefined});
  return result.created+' snapshot baru · '+period;
 });
 function open(t:Task|null){start(t);show(null);mark(null);fail('');say('');}
 async function draft(form:FormData){
  if(!task)return;
  const body={...Object.fromEntries(form),operator:task.operator,kind:task.kind,periods:task.kind==='BA'?[task.period]:form.getAll('periods')};
  await run(async()=>{
   const r=await api('documents',body);
   const bytes=Uint8Array.from(atob(r.preview),c=>c.charCodeAt(0));
   show({url:URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),hash:r.hash,body});
   return 'Draf siap diperiksa.';
  });
 }
 return <div className="spm-work">
  <h1 className="section-title">Denda</h1>
  <p className="subtitle">Penetapan per bulan kejadian, berita acara dan penyampaian kepada operator.</p>
  <section className="card spm-panel">
   <div className="spm-filters">
    <label>Periode<select disabled={busy} value={period} onChange={e=>{change(e.target.value);open(null);}}>
      {months.map(m=><option key={m} value={m}>{monthName(m)}</option>)}</select></label>
    <label>Operator<select disabled={busy} value={operator} onChange={e=>{filter(e.target.value);open(null);}}>
     <option value="">Semua operator</option>{OPERATORS.map(o=><option key={o}>{o}</option>)}</select></label>
    {canManage&&<button className="btn" type="button" disabled={busy||!pending.length} onClick={determine}>Buat penetapan dari Disetujui terpetakan ({pending.length})</button>}
   </div>
   <p className="muted">Penetapan mengunci tarif dan nominal. Finalisasi BA mengunci periode untuk operator yang dipilih.</p>
  </section>
  {notice&&<p className="alert ok" role="status">{notice}</p>}
  {error&&<p className="alert error" role="alert">{error}</p>}
  <section className="card spm-panel spm-report"><h2>Berita acara · {monthName(period)}</h2>
   <div className="table-wrap"><table className="mtable"><thead><tr><th>Operator</th><th>Kejadian</th><th>Ditetapkan</th><th>BA</th><th>Penyampaian</th><th>Tindakan</th></tr></thead>
   <tbody>{OPERATORS.filter(o=>!operator||o===operator).map(op=>{
    const rows=selected.filter(r=>r.operator===op),ba=doc('BA',op,period),letter=doc('LETTER',op,period);
    return <tr key={op}><td><b>{op}</b></td><td>{rows.length}</td><td>{rupiah(sum(rows))}</td>
     <td>{ba?'Final · '+ba.number:rows.length?'Draf':'—'}</td>
     <td>{!rows.length?'—':!letter?'Belum dikirim':letter.delivery.Diterima?'Diterima':letter.delivery.Terkirim?'Terkirim':'Surat siap'}</td>
     <td>{canManage&&!!rows.length&&!letter&&<button className="btn ghost" disabled={busy} onClick={()=>open({kind:ba?'LETTER':'BA',operator:op,period})}>{ba?'Buat surat':'Draf BA'}</button>}</td></tr>;
   })}</tbody></table></div>
  </section>
  {task&&<section className="card spm-panel"><h2>{task.kind==='BA'?'Berita acara':'Surat penyampaian'} · {task.operator}</h2>
   <form key={task.period+task.operator+task.kind} onChange={()=>show(null)} onSubmit={e=>{e.preventDefault();void draft(new FormData(e.currentTarget));}}>
    <fieldset disabled={busy} className="spm-form">
     {task.kind==='LETTER'&&<div className="spm-months"><strong>BA yang disertakan</strong>{available.map(m=><label key={m}>
      <input type="checkbox" name="periods" defaultChecked={m===task.period} value={m}/>{monthName(m)} · {doc('BA',task.operator,m)?.number}</label>)}</div>}
     <label>Nomor {task.kind==='BA'?'BA':'surat'}<input name="number" required maxLength={120}/></label>
     <label>Tanggal terbit<input name="issued" type="date" defaultValue={today} required/></label>
     <label>Penandatangan<input name="signer" required maxLength={100}/></label>
     <label>Jabatan<input name="title" required maxLength={100} defaultValue="Direktur Utama"/></label>
     <label className="wide">Keterangan dan instruksi pembayaran (opsional)<textarea name="instructions" rows={2} maxLength={600}/></label>
     <button className="btn" type="submit">Pratinjau PDF</button>
     <button type="button" className="btn ghost" onClick={()=>open(null)}>Tutup</button>
    </fieldset>
   </form>
   {preview&&<><iframe title="Pratinjau dokumen" src={preview.url} style={{width:'100%',height:'60vh',border:0}}/>
    <div className="spm-filters"><a href={preview.url} className="btn ghost" download={'Draf-'+task.kind+'.pdf'}>Unduh draf</a>
     <button className="btn" disabled={busy} onClick={()=>{
      if(confirm('Finalisasi dokumen ini? Data akan terkunci.'))void run(async()=>{
       await api('documents',{...preview.body,confirm:preview.hash});open(null);return 'Dokumen final disimpan.';
      });
     }}><FileCheck size={16}/>Finalisasi</button></div></>}
  </section>}
  <section className="card spm-panel"><h2>Dokumen final</h2>
   <div className="table-wrap"><table className="mtable"><thead><tr><th>Nomor</th><th>Operator</th><th>Periode</th><th>Nilai operator</th><th>PDF</th><th>Status</th></tr></thead>
   <tbody>{docs.filter(d=>d.periods.includes(period)&&(!operator||d.operator===operator)).map(d=>
    <tr key={d.id}><td>{d.kind==='BA'?'BA':'Surat'} · {d.number}<br/>{d.issued}</td><td>{d.operator}</td><td>{d.periods.join(', ')}</td>
     <td>{fmt(d.total)}</td><td><a className="btn ghost" target="_blank" rel="noreferrer" href={'/api/spm/documents/'+d.id+'/pdf'}><Download size={15}/> PDF</a></td>
     <td>{Object.entries(d.delivery).map(([k,event])=><div key={k}>{k} · {event.day} · {event.note}</div>)}
      {d.kind==='BA'?'Final':canManage&&!d.delivery.Diterima&&<button className="btn ghost" disabled={busy} onClick={()=>{open(null);mark(d);}}><Send size={14}/>Tandai {d.delivery.Terkirim?'diterima':'terkirim'}</button>}</td></tr>)}</tbody></table></div>
   {delivery&&<form className="spm-filters" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);
    void run(async()=>{await api('documents/'+delivery.id+'/delivery',{...Object.fromEntries(form),stage:delivery.delivery.Terkirim?'Diterima':'Terkirim'});mark(null);return 'Status penyampaian disimpan.';});
   }}><b>{delivery.number}</b><label>Tanggal<input name="day" type="date" defaultValue={today} max={today} min={delivery.delivery.Terkirim?.day??delivery.issued} required/></label>
    <label>Referensi bukti / penerima<input name="note" maxLength={120} required/></label><button className="btn" disabled={busy}>Simpan status</button></form>}
  </section>
  <section className="card spm-panel"><h2>Rincian penetapan <button className="btn ghost" onClick={()=>csv(selected)} disabled={!selected.length}>Ekspor CSV</button></h2>
   <div className="table-wrap"><table className="mtable"><thead><tr>{['Tanggal','Referensi','Bus','Operator','Kode','Tarif','Volume','Jumlah','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead>
   <tbody>{selected.map(r=><tr key={r.id}><td>{r.date}</td><td>{r.sourceRef}</td><td>{r.fleet}</td><td>{r.operator}</td><td>{r.code}</td><td>{fmt(r.rate)}</td><td>{r.quantity}</td><td>{fmt(r.amount)}</td>
    <td>{r.docStatus==='Finalized'||!canManage?r.docStatus:<select aria-label={'Status '+r.fleet} value={r.docStatus} disabled={busy} onChange={e=>{
     const docStatus=e.target.value;void run(async()=>{await api('penalties/'+r.id,{docStatus},'PATCH');return 'Status diperbarui.';});
    }}>{PENALTY_DOC_STATUSES.filter(s=>s!=='Finalized').map(s=><option key={s}>{s}</option>)}</select>}</td></tr>)}</tbody></table></div>
  </section>
 </div>;
}
