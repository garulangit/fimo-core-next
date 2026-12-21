'use client';
import {useEffect,useRef} from 'react';

const months=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
const amount=(value:number)=>'Rp '+value.toLocaleString('id-ID',{maximumFractionDigits:2});
type Click={name:string;dataIndex:number;seriesName:string};
export function Chart({title,option,select}:{title:string;option:Record<string,unknown>;select?:(p:Click)=>void}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const node=ref.current;
  if(!node)return;
  let cancelled=false,dispose=()=>{};
  void import('echarts').then(e=>{
   if(cancelled)return;
   const chart=e.init(node,undefined,{renderer:'svg'});
   const render=()=>{
    const dark=document.documentElement.dataset.theme==='dark';
    const color=dark?'#ced9e8':'#475571';
    chart.setOption({
     animation:false,textStyle:{color,fontFamily:'inherit'},legend:{type:'scroll',bottom:0,textStyle:{color},pageTextStyle:{color}},
     tooltip:{trigger:option.xAxis?'axis':'item',renderMode:'richText',confine:true,valueFormatter:amount},
     ...option,
     ...(option.xAxis?{xAxis:{...option.xAxis,axisLabel:{hideOverlap:true,color}},yAxis:{...(option.yAxis as object),axisLabel:{...(option.yAxis as {axisLabel:object}).axisLabel,color}}}:{})
    },true);
   };
   render();
   if(select)chart.on('click',p=>select(p as Click));
   const resize=new ResizeObserver(()=>chart.resize());
   resize.observe(node);
   const theme=new MutationObserver(render);
   theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
   dispose=()=>{theme.disconnect();resize.disconnect();chart.dispose();};
  }).catch(()=>{if(!cancelled)node.innerText='Grafik gagal dimuat. Muat ulang halaman.';});
  return ()=>{cancelled=true;dispose();};
 },[option,select]);
 return <div ref={ref} role="img" aria-label={title} style={{height:285,minWidth:0,width:'100%'}}/>;
}
export function timeline(series:object[]){
 return {
  grid:{left:8,right:16,top:24,bottom:52,containLabel:true},
  xAxis:{type:'category',data:months,axisLine:{show:false},axisTick:{show:false},axisLabel:{hideOverlap:true}},
  yAxis:{type:'value',axisLabel:{formatter:(n:number)=>new Intl.NumberFormat('id-ID',{notation:'compact'}).format(n)},
   splitLine:{lineStyle:{color:'#8695ae40',type:'dashed'}}},
  series
 };
}
export function ProfitChart({data,year}:{data:{m:number;profit:string;fines:string}[];year:number}){
 return <section className="card" style={{padding:22,marginBlock:16,minWidth:0}}>
  <h2 style={{fontSize:17}}>Laba klaim dan denda SPM · {year}</h2>
  <p className="muted">Laba terverifikasi dari klaim disetujui atau selesai menurut bulan layanan. Denda final menurut bulan kejadian, terpisah dari subsidi.</p>
  <Chart title="Perbandingan bulanan dalam rupiah" option={timeline([
   {name:'Laba klaim',type:'line',color:'#11976d',data:data.map(d=>Number(d.profit))},
   {name:'Denda SPM final',type:'line',color:'#ed8632',data:data.map(d=>Number(d.fines))}
  ])}/>
  <details><summary>Rincian per bulan</summary><div className="table-wrap"><table className="mtable">
   <thead><tr><th>Bulan</th><th>Laba klaim</th><th>Denda SPM</th></tr></thead>
   <tbody>{data.map(r=><tr key={r.m}><td>{months[r.m-1]}</td><td>{amount(Number(r.profit))}</td><td>{amount(Number(r.fines))}</td></tr>)}</tbody>
  </table></div></details>
 </section>;
}
