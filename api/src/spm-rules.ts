export const vendor='Vendor Outsourcing SDM';
export const operators=['PT AMI','PT JTT',vendor] as const;
export function identity(code:string){
 const match=/^([AJ])0*(\d+)$/.exec(code.trim().toUpperCase());
 return match?{operator:match[1]==='A'?'PT AMI':'PT JTT',number:match[2],key:match[1]+match[2]}:null;
}
type Bus={id:string;operator:string|null;hull_no:string|null;fleet_no:string|null;no_polisi:string};
export function matchBus(code:string,buses:Bus[]){
 const id=identity(code);
 const matches=buses.filter(b=>{
  if(id&&id.operator!==b.operator)return false;
  const keys=[b.hull_no,b.fleet_no].map(x=>x?.trim().toUpperCase()||'');
  return keys.includes(code)||b.no_polisi.trim().toUpperCase()===code||
    (id&&keys.some(x=>identity(x)?.key===id.key||(/^\d+$/.test(x)&&x.replace(/^0+(?=\d)/,'')===id.number)));
 });
 return matches.length===1?matches[0]:undefined;
}
function note(value:string|null){
 // The generated evidence also contains the two clocks and replacement delay.
 // Compare route, cause and notes; compare elapsed time separately.
 const normalized=(value??'').split(' · Bus pengganti masuk:')[0].trim().toLowerCase().replace(/\s+/g,' ').replace(/[.,;]+$/,'');
 if(/^jalur .* · kerusakan\/kendala: *-? · keterangan: *-?$/.test(normalized))return '';
 return normalized;
}
type Pair={code:string;dishub:string|null;operator:string|null;d:number|null;o:number|null;
 conflict:boolean;paired:boolean;hasBus:boolean;hasTime:boolean};
export function review(p:Pair){
 if(p.conflict)return 'Durasi tertulis berbeda dari waktu tercatat';
 if(!p.hasBus)return 'Periksa identitas bus dan operator';
 if(!p.paired)return 'Pasangan kejadian belum unik';
 if(!p.hasTime)return 'Jam kejadian belum lengkap';
 if(!note(p.dishub)||note(p.dishub)!==note(p.operator))return 'Keterangan berbeda atau kosong';
 if(p.code==='OP-006'||p.d!==null||p.o!==null){
  if(p.d===null||p.o===null)return 'Durasi belum lengkap';
  if(p.code==='OP-006'&&(p.d<180||p.o<180))return 'Periksa ambang tiga jam';
  if(Math.abs(p.d-p.o)>=20)return 'Selisih minimal 20 menit';
 }
 return null;
}
