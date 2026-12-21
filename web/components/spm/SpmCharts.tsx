'use client';
import {useState} from 'react';
import {useColors} from '@/components/ColorMode';
import {Chart,timeline} from './Chart';
import {OPERATORS} from './spm-data';
import {sum,rupiah,type Fine} from './Penalties';

const types:Record<string,[string,string]>={
 'OP-006':['Gagal operasi','#e85353'],'OP-028':['Overspeed','#eab308'],
 'OP-009':['Kehabisan BBM','#16a575'],'OP-048':['Layanan terputus','#8459e2'],'OP-001':['OP-001','#387ce1']
};
const color=(code:string)=>types[code]?.[1]??'hsl('+Array.from(code).reduce((a,c)=>a+c.charCodeAt(0)*43,0)%360+',60%,48%)';
const name=(code:string)=>types[code]?.[0]??code;
const value=(rows:Fine[])=>Number(sum(rows))/100;
export function SpmCharts({fines,year,month,operator,code,onMonth,onCode}:{
 fines:Fine[];year:string;month:string;operator:string;code:string;onMonth:(s:string)=>void;onCode:(s:string)=>void
}){
 const {dark}=useColors();
 const [final,showFinal]=useState(false);
 const annual=fines.filter(f=>f.date.startsWith(year)&&(!final||f.docStatus==='Finalized')&&
  (operator==='Semua operator'||f.operator===operator)&&(code==='Semua pelanggaran'||f.code===code));
 const series=Array.from({length:12},(_,i)=>annual.filter(f=>Number(f.date.slice(5,7))===i+1));
 const rows=series[Number(month)-1];
 const codes=[...new Set(annual.map(f=>f.code))].sort();
 const operators=OPERATORS.filter(op=>operator==='Semua operator'||operator===op);
 const ranking=new Map<string,Fine[]>();
 for(const f of rows){
  const key=f.fleet+' · '+f.operator;
  const list=ranking.get(key)??[];
  list.push(f);ranking.set(key,list);
 }
 const top=[...ranking].sort((a,b)=>sum(b[1])===sum(a[1])?0:sum(b[1])>sum(a[1])?1:-1).slice(0,5);
 const pick=(i:number)=>onMonth(String(i+1).padStart(2,'0'));
 return <>
  <div className="spm-filters"><label>Data grafik<select value={final?'final':'all'} onChange={e=>showFinal(e.target.value==='final')}>
   <option value="all">Semua penetapan</option><option value="final">Denda final saja</option></select></label>
   <p className="muted">Nominal sesuai tarif saat ditetapkan. Klik titik atau kolom untuk memilih bulan dan irisan untuk memilih jenis.</p></div>
  <div className="spm-plots">
   <section className="card spm-panel"><h2>Denda per operator · {year}</h2>
    <div className="spm-value">{rupiah(sum(annual))}</div>
    <Chart title="Tren denda per operator" option={timeline(operators.map(op=>({type:'line',name:op,symbolSize:8,
     color:['#347de2','#0aa681','#9969dc'][OPERATORS.indexOf(op)],data:series.map(a=>value(a.filter(f=>f.operator===op)))})))}
     select={p=>pick(p.dataIndex)}/>
   </section>
   <section className="card spm-panel"><h2>Jenis pelanggaran · {year}</h2>
    <div className="spm-value">{annual.length} kejadian</div>
    <Chart title="Denda bulanan per jenis" option={timeline(codes.map(c=>({type:'bar',stack:'fines',barMaxWidth:34,name:name(c),
     color:color(c),data:series.map(a=>value(a.filter(f=>f.code===c)))})))} select={p=>pick(p.dataIndex)}/>
   </section>
   <section className="card spm-panel"><h2>Komposisi nilai denda · {year}</h2>
    {codes.length?<><Chart title="Porsi denda tahunan" option={{series:[{type:'pie',center:['50%','43%'],radius:['40%','68%'],
     label:{formatter:'{d}%',color:dark?'#e2e8f0':'#334155',fontWeight:600},avoidLabelOverlap:true,data:codes.map(c=>({name:name(c),itemStyle:{color:color(c)},value:value(annual.filter(f=>f.code===c))}))}]}}
     select={p=>onCode(codes[p.dataIndex])}/>
     {codes.map(c=><button type="button" className="spm-rank" key={c} onClick={()=>onCode(c===code?'Semua pelanggaran':c)}>
      <span>{c} · {name(c)}</span><b>{rupiah(sum(annual.filter(f=>f.code===c)))}</b></button>)}</>:<p>Belum ada denda untuk filter ini.</p>}
   </section>
   <section className="card spm-panel"><h2>Denda bulan {month}/{year}</h2><div className="spm-value">{rupiah(sum(rows))}</div>
    {operators.map(op=><div className="spm-rank" key={op}><span>{op}</span><b>{rupiah(sum(rows.filter(f=>f.operator===op)))}</b></div>)}
    <h3>5 armada dengan denda tertinggi</h3>
    {top.map(([key,list])=><div className="spm-rank" key={key}><span>{key} · {list.length} kejadian</span><b>{rupiah(sum(list))}</b></div>)}
    {!top.length&&<p>Belum ada denda bulan ini.</p>}
   </section>
  </div>
 </>;
}
