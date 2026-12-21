import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {operators} from '../spm-rules';

export type FineLine={id:string;day:string;operator:string;description:string;fleet:string;rate:string;code:string;ref:string;quantity:string;amount:string;value:string;total:string};
export function monthName(m:string){
 return new Date(m+'-01T00:00Z').toLocaleDateString('id-ID',{month:'long',year:'numeric',timeZone:'UTC'});
}
const date=(s:string)=>Number(s.slice(-2))+' '+monthName(s.slice(0,7));
const short:Record<string,string>={'OP-006':'Bus gagal beroperasi','OP-009':'Bus kehabisan bahan bakar','OP-028':'Melebihi batas kecepatan','OP-048':'Tidak menyelesaikan layanan'};
export const description=(code:string,name:string)=>short[code]??name;
export function cents(v:string){
 const [n,d='']=v.split('.');
 return BigInt(n)*100n+BigInt(d.padEnd(2,'0').slice(0,2));
}
export function money(n:bigint){
 return 'Rp'+(n/100n).toLocaleString('id-ID')+(n%100n?','+String(n%100n).padStart(2,'0'):'');
}
function inWords(total:bigint){
 return (spell(total/100n)||'nol')+' rupiah'+(total%100n?' '+spell(total%100n)+' sen':'');
}
function spell(n:bigint):string{
 if(n<12n)return ['','satu','dua','tiga','empat','lima','enam','tujuh','delapan','sembilan','sepuluh','sebelas'][Number(n)];
 if(n<20n)return spell(n-10n)+' belas';
 for(const [scale,word] of [[1000000000000000000n,'kuintiliun'],[1000000000000000n,'kuadriliun'],[1000000000000n,'triliun'],[1000000000n,'miliar'],[1000000n,'juta'],[1000n,'ribu'],[100n,'ratus'],[10n,'puluh']] as const){
  if(n>=scale)return ((n/scale===1n&&scale<=1000n&&scale>=100n?'se':spell(n/scale)+' ')+word+' '+spell(n%scale)).trim();
 }
 return '';
}
export async function paper(footer:string){
 const doc=await PDFDocument.create(),regular=await doc.embedFont(StandardFonts.TimesRoman),bold=await doc.embedFont(StandardFonts.TimesRomanBold);
 const clean=(s:string)=>s.normalize('NFKC').replace(/[^\x20-\x7E\xA0-\xFF–—‘’“”]/g,' ');
 let page=doc.addPage([595,842]),y=785;
 function room(h:number){if(y-h<55){page=doc.addPage([595,842]);y=785;return true;}return false;}
 function wrap(text:string,width:number,size:number,strong=false){
  const font=strong?bold:regular;
  const lines:string[]=[];let line='';
  for(const word of clean(text).split(/\s+/)){
   const next=(line+' '+word).trim();
   if(font.widthOfTextAtSize(next,size)<=width){line=next;continue;}
   if(line)lines.push(line);
   line='';
   for(const char of word){
    if(font.widthOfTextAtSize(line+char,size)>width){lines.push(line);line='';}
    line+=char;
   }
  }
  lines.push(line);
  return lines;
 }
 function write(text:string,strong=false,size=11,gap=6,indent=0){
  for(const line of wrap(text,493-indent,size,strong)){
   room(size+4);page.drawText(line,{x:51+indent,y,size,font:strong?bold:regular});y-=size+4;
  }
  y-=gap;
 }
 function table(widths:number[],rows:string[][]){
  const size=9;
  function row(cells:string[],i:number){
   const strong=i===0||cells[0]==='Total';
   const parts=cells.map((c,j)=>wrap(c,widths[j]-8,size,strong));
   const h=8+11*Math.max(...parts.map(a=>a.length));
   if(room(h+6)&&i)row(rows[0],0);
   let x=51;
   parts.forEach((lines,j)=>{
    const w=widths[j];
    page.drawRectangle({x,y:y-h+8,width:w,height:h,borderWidth:0.5,borderColor:rgb(.25,.28,.28),color:strong?rgb(.92,.94,.93):rgb(1,1,1)});
    lines.forEach((s,k)=>page.drawText(s,{x:x+4,y:y-5-k*11,size,font:strong?bold:regular}));
    x+=w;
   });
   y-=h;
  }
  rows.forEach(row);y-=12;
 }
 function sign(issued:string,signer:string,title:string){
  room(155);
  write('Yogyakarta, '+date(issued),false,11,0,252);
  write('PT Anindya Mitra Internasional',false,11,42,252);
  write(signer,true,11,1,252);write(title,false,11,0,252);
 }
 function finish(){
  doc.getPages().forEach((p,i)=>p.drawText(footer+'     |     '+(i+1)+' / '+doc.getPageCount(),{x:51,y:27,font:regular,size:8}));
  return doc;
 }
 return {write,table,sign,room,finish};
}

type Letter={kind:string;number:string;operator:string;issued:string;periods:string[];instructions:string;
 signer:string;title:string;references:{number:string;issued:string;period:string}[];lines:Omit<FineLine,'amount'>[];total:string};
export async function documentPdf(data:Letter,draft:boolean){
 const {operator,periods,lines,issued,signer,title}=data;
 const {write,table,sign,room,finish}=await paper((draft?'DRAF - BELUM FINAL':'FINAL')+'  ·  FIMO Trans Jogja');
 const name=operator==='PT JTT'?'PT Jogja Tugu Trans':operator==='PT AMI'?'PT Anindya Mitra Internasional':operator;
 const period=periods.map(monthName).join(', ');
 const own=lines.filter(r=>r.operator===operator);
 if(draft)write('DRAF · BELUM FINAL',true);
 if(data.kind==='BA'){
  write('BERITA ACARA PENETAPAN DENDA PELANGGARAN SPM',true,13);
  write('Nomor: '+data.number,true);
  write('Berdasarkan rekonsiliasi pelanggaran Standar Pelayanan Minimal Trans Jogja periode '+period+', berikut rincian penetapan untuk '+name+'.');
 }else{
  write('Nomor: '+data.number);
  write('Lamp.: 1 (satu) bendel');
  write('Hal: Penyampaian BA Pelanggaran SPM '+period,true,11,17);
  write('Kepada Yth. Direktur Utama');write(name,true);write('di tempat',false,11,16);
  write('Dengan hormat,');
  write('Berdasarkan Berita Acara Denda Pelanggaran Operasional Angkutan Perkotaan Trans Jogja '+data.references.map(r=>monthName(r.period)+' Nomor '+r.number+' tanggal '+date(r.issued)).join(' dan ')+
   ' serta Laporan Pemantauan dan Pengawasan CCTV Trans Jogja Dinas Perhubungan DIY, kami sampaikan penetapan denda Standar Pelayanan Minimal sebagai berikut.');
 }
 const columns=operators;
 if(data.kind==='LETTER')write('Tabel memuat seluruh denda final saat surat disusun. Nilai untuk penerima tercantum di bawah setiap tabel.',false,10);
 for(const m of periods){
  const group=lines.filter(x=>x.day.startsWith(m));
  const count=(op:string,rows:typeof group)=>String(rows.filter(x=>x.operator===op).length);
  const codes=new Set([...Object.keys(short),...group.map(x=>x.code)]);
  const rows:string[][]=[];
  for(const code of codes){
   const entries=group.filter(r=>r.code===code);
   const tariffs=new Set(entries.map(x=>x.rate));
   if(!tariffs.size)tariffs.add('');
   for(const rate of tariffs){
    const matches=entries.filter(r=>r.rate===rate);
    const label=description(code,entries[0]?.description??code).slice(0,160);
    const tariff=rate?money(cents(rate)):'-';
    const subtotal=money(matches.reduce((s,x)=>s+cents(x.value),0n));
    rows.push(data.kind==='BA'?[label,String(matches.length),tariff,subtotal]:
      [label,...columns.map(op=>count(op,matches)),String(matches.length),tariff]);
   }
  }
  room(178);write('DATA PELANGGARAN BULAN '+monthName(m).toUpperCase(),true);
  const total=money(group.reduce((s,x)=>s+cents(x.value),0n));
  if(data.kind==='BA'){
   table([190,68,116,119],[['Deskripsi pelanggaran','Kejadian','Tarif per unit','Denda'],
    ...rows,
    ['Total',String(group.length),'',total]]);
  }else{
   table([171,48,48,81,46,99],[['Deskripsi pelanggaran',...columns,'Jumlah','Tarif per unit'],...rows,
    ['Total seluruh operator',...columns.map(op=>count(op,group)),String(group.length),total]]);
  }
  const selected=own.filter(x=>x.day.startsWith(m));
  const subtotal=selected.reduce((s,x)=>s+cents(x.value),0n);
  write(name+' · '+monthName(m)+' · '+selected.length+' pelanggaran · '+money(subtotal),true);
  if(periods.length>1)write('Terbilang '+inWords(subtotal)+'.');
 }
 room(290);
 const total=cents(data.total);
 write('Total denda '+name+' sebesar '+money(total)+' ('+inWords(total)+').');
 if(data.instructions)write(data.instructions);
 room(220);
 if(data.kind==='LETTER')write('Mohon melakukan pembinaan kepada pramudi dan upaya perbaikan untuk mencegah terulangnya pelanggaran SPM.');
 write('Demikian kami sampaikan. Atas perhatian dan kerja samanya kami ucapkan terima kasih.');
 sign(issued,signer,title);
 room(790);write('Lampiran · Rincian pelanggaran '+name,true,12);
 table([72,55,65,109,45,70,77],[['Tanggal','Bus','Kode','Referensi','Volume','Tarif','Denda'],
  ...own.map(x=>[x.day,x.fleet,x.code,(x.ref||'-').slice(0,160),x.quantity,money(cents(x.rate)),money(cents(x.value))])]);
 return finish().save();
}
