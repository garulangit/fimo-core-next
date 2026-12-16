'use client';

import {useState,useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {Bus,Clock3,Gauge,RefreshCw,Repeat2,Route,Timer,Users,Wallet} from 'lucide-react';
import ActionForm from '@/components/ActionForm';
import {ClientRejection,clientFetch,showRejection} from '@/lib/client-request';
import s from './summary.module.css';

const months=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
const metrics=[
  {key:'load_factor',title:'Load Factor',unit:'%',icon:Users},
  {key:'ritase',title:'Ritase',unit:'rit',icon:Repeat2},
  {key:'headway_menit',title:'Headway',unit:'menit',icon:Clock3},
  {key:'kecepatan_kmj',title:'Kecepatan Rata-rata',unit:'km/jam',icon:Gauge},
  {key:'rtt_menit',title:'RTT',unit:'menit',icon:Timer},
  {key:'km_tempuh',title:'Km Tempuh',unit:'km',icon:Route},
];
const payments={key:'transaksi',title:'Transaksi',unit:'',icon:Wallet};
const passengers={key:'penumpang',title:'Penumpang',unit:'',icon:Bus};
type Point={month:string;label:string;metric:string;value:number};
type Data={periode:string;years:number[];facts:Point[];payments:Point[];
  last:null|{status:string;at:string;rows:number;warnings:number;message?:string}};
type Props={data:Data;page:'bus'|'transaksi';canRefresh:boolean};
type Value=number|null;
const numbers=new Intl.NumberFormat('id-ID',{maximumFractionDigits:2});
const fmt=(v:Value)=>v===null?'—':numbers.format(v);
const additive=(key:string)=>['ritase','km_tempuh','transaksi','penumpang'].includes(key);
function aggregate(series:Value[],key:string){
  const values=series.filter((v):v is number=>v!==null);
  return values.length?values.reduce((a,b)=>a+b,0)/(additive(key)?1:values.length):null;
}

function chartData(points:Point[],key:string,year:number){
  const byLabel=new Map<string,Value[]>();
  for(const p of points){
    if(p.metric!==key)continue;
    const slot=p.month.startsWith(String(year))?Number(p.month.slice(-2)):0;
    const row=byLabel.get(p.label)??Array<Value>(13).fill(null);
    row[slot]=p.value;
    byLabel.set(p.label,row);
  }
  const official=byLabel.get('Semua trayek');
  byLabel.delete('Semua trayek');
  const rows=[...byLabel].filter(([,v])=>v.slice(1).some(x=>x!==null))
    .sort(([a],[b])=>a.localeCompare(b,'id',{numeric:true}));
  const summary=Array.from({length:13},(_,i)=>official?.[i]??aggregate([...byLabel.values()].map(v=>v[i]),key));
  return {rows,byLabel,summary};
}
type Chart=ReturnType<typeof chartData>;

function Spark({series,month}:{series:Value[];month:number}){
  const valid=series.filter((v):v is number=>v!==null);
  const min=Math.min(...valid), span=Math.max(...valid)-min;
  const x=(i:number)=>6+i*20;
  const y=(v:number)=>span?42-35*(v-min)/span:24;
  return <svg className={s.spark} viewBox="0 0 232 54" role="img"
    aria-label={series.map((v,i)=>months[i]+' '+fmt(v)).join(', ')}>
    <path d="M6 47H226" stroke="var(--border)"/>
    <path d={series.map((v,i)=>v===null?'':(i&&series[i-1]!==null?'L':'M')+x(i)+' '+y(v)).join(' ')}
      fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"/>
    {series.map((v,i)=>v!==null&&<circle key={i} cx={x(i)} cy={y(v)} r={i===month-1?4.5:2.2} fill="currentColor">
      <title>{`${months[i]} · ${fmt(v)}`}</title></circle>)}
  </svg>;
}

function Card({metric,chart,month}:{metric:typeof payments;chart:Chart;month:number}){
  const Icon=metric.icon, value=chart.summary[month], prev=chart.summary[month-1];
  const delta=value!==null&&prev!==null?value-prev:null;
  return <article className={'card '+s.kpi}>
    <h2><Icon size={18}/>{metric.title}</h2>
    <div className={s.value}>{fmt(value)} <small>{metric.unit}</small></div>
    <div className={s.note}>{delta===null?'Belum ada perbandingan':
      (delta>0?'+':'')+fmt(delta)+(metric.key==='load_factor'?' poin persentase':' '+metric.unit)+' vs '+months[(month+10)%12]}</div>
    <Spark series={chart.summary.slice(1)} month={month}/>
    <div className={s.axis}><span>Jan</span><span>Des</span></div>
  </article>;
}

function Grid({title,first,columns,rows,summary}:{title:string;first:string;columns:string[];rows:[string,Value[]][];summary?:Value[]}){
  return <div className={s.scroll} role="region" aria-label={title} tabIndex={0}>
    <table className={s.grid}>
      <thead><tr>{[first,...columns].map(c=><th key={c} scope="col">{c}</th>)}</tr></thead>
      <tbody>{rows.map(([label,values])=><tr key={label}><th scope="row">{label}</th>
        {values.map((v,i)=><td key={i}>{fmt(v)}</td>)}</tr>)}
        {!rows.length&&<tr><td colSpan={columns.length+1}>Data belum tersedia.</td></tr>}
      </tbody>
      {summary&&rows.length>0&&<tfoot><tr><th scope="row">Semua</th>{summary.map((v,i)=><td key={i}>{fmt(v)}</td>)}</tr></tfoot>}
    </table>
  </div>;
}
function Annual({chart,metric,year}:{chart:Chart;metric:typeof payments;year:number}){
  const withTotal=(v:Value[])=>[...v.slice(1),aggregate(v.slice(1),metric.key)];
  return <Grid title={metric.title+' '+year} first={metric.key==='transaksi'?'Pembayaran':'Trayek'}
    columns={[...months,additive(metric.key)?'Total':'Rata-rata']}
    rows={chart.rows.map(([label,v])=>[label,withTotal(v)])} summary={withTotal(chart.summary)}/>;
}

export default function Summary({data,page,canRefresh}:Props){
  const [year,month]=data.periode.split('-').map(Number);
  const [filter,setFilter]=useState(data.periode);
  const [selected,setSelected]=useState(metrics[0]);
  const [busy,start]=useTransition();
  const router=useRouter(),bus=page==='bus';
  const last=data.last;
  const series=(key:string)=>chartData(key==='transaksi'?data.payments:data.facts,key,year);
  const cards=bus?metrics:[payments,passengers];
  const charts=cards.map(m=>series(m.key));
  const labels=[...new Set(charts.flatMap(c=>c.rows.map(([l])=>l)))].sort((a,b)=>a.localeCompare(b,'id',{numeric:true}));
  const periodName=months[month-1]+' '+year;
  const years=[...new Set([year,...data.years])].sort((a,b)=>b-a);
  function refresh(){
    start(async()=>{
      try{
        await clientFetch('/api/operasional/refresh',{method:'POST'});
        router.refresh();
      }catch(error){
        if(!(error instanceof ClientRejection))showRejection({status:500,message:'Koneksi terputus. Periksa status refresh.'});
      }
    });
  }
  return <div className={s.root}>
    <div className={s.top}>
      <div><span className={s.eyebrow}>Ringkasan Operasional</span>
        <h1>{bus?'Operasional Bus':'Transaksi & Penumpang'}</h1></div>
      <ActionForm className={s.controls} method="get">
        <select aria-label="Bulan" value={Number(filter.slice(-2))} onChange={e=>setFilter(filter.slice(0,5)+e.target.value.padStart(2,'0'))}>
          {months.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select>
        <select aria-label="Tahun" value={filter.slice(0,4)} onChange={e=>setFilter(e.target.value+filter.slice(4))}>
          {years.map(y=><option key={y}>{y}</option>)}</select>
        <input type="hidden" name="periode" value={filter}/>
        <button className="btn ghost">Tampilkan</button>
      </ActionForm>
    </div>
    <div className={s.top}>
      <Link href={'/operasional/'+(bus?'transaksi':'bus')+'?periode='+data.periode}>{bus?'Transaksi & Penumpang':'Operasional Bus'} →</Link>
      {canRefresh&&<button type="button" className="btn primary" disabled={busy} onClick={refresh}>
        <RefreshCw size={16}/>{busy?'Memperbarui…':'Refresh dari Sheet'}</button>}
    </div>
    <div role="status" className={s.note}>
      {last?<>Refresh terakhir · {new Date(last.at).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})} WIB · {
        last.status==='failed'?'Gagal. '+last.message+' Data sebelumnya dipertahankan.':
        last.status==='warning'?last.warnings+' sel bermasalah. Nilai lama dipertahankan.':'Berhasil · '+last.rows+' nilai'}</>:'Belum ada refresh.'}
    </div>
    {!bus&&<div className={s.beta}><strong>BETA</strong> perkiraan transaksi, aktual dapat dilihat di dashboard BRT</div>}
    <h2>Kinerja · {periodName}</h2>
    <div className={bus?s.cards:s.cards+' '+s.two}>{cards.map((m,i)=><Card key={m.key} metric={m} chart={charts[i]} month={month}/>)}</div>
    {bus?<><section className={'card '+s.section}><h2>Per trayek · {periodName}</h2>
      <Grid title="Metrik bulanan" first="Trayek" columns={metrics.map(m=>m.title+' ('+m.unit+')')}
        rows={labels.map(l=>[l,charts.map(c=>c.byLabel.get(l)?.[month]??null)])}/>
    </section>
    <section className={'card '+s.section}>
      <div className={s.top}><h2>Tren per trayek · {year}</h2>
        <select aria-label="Metrik" value={selected.key} onChange={e=>setSelected(metrics.find(m=>m.key===e.target.value)!)}>
          {metrics.map(m=><option key={m.key} value={m.key}>{m.title} ({m.unit})</option>)}</select></div>
      <Annual chart={charts[metrics.indexOf(selected)]} metric={selected} year={year}/>
    </section></>:<>
      <div className={s.pair}>{cards.map((m,i)=><section key={m.key} className={'card '+s.section}>
        <h2>{m.title} · {periodName}</h2>
        <Grid title={m.title} first={i?'Trayek':'Pembayaran'} columns={['Jumlah']}
          rows={charts[i].rows.map(([l,v])=>[l,[v[month]]])} summary={[charts[i].summary[month]]}/>
      </section>)}</div>
      {cards.map((m,i)=><section key={m.key} className={'card '+s.section}>
        <h2>{m.title} · {year}</h2><Annual chart={charts[i]} metric={m} year={year}/>
      </section>)}
    </>}
    <p className={s.note}>Tanda — berarti data belum tersedia. Perhitungan hanya mencakup nilai yang tersedia.</p>
  </div>;
}
