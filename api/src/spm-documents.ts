import {BadRequestException,Body,ConflictException,Controller,Get,NotFoundException,Param,ParseUUIDPipe,Post,Req,StreamableFile} from '@nestjs/common';
import {createHash} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {z} from 'zod';
import {authorize,type RequestContext} from './access';
import {db} from './db';
import {operators} from './spm-rules';
import {auditSpm} from './spm-import';
import {documentPdf,type FineLine} from './presentation/spm-document';

const label=z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f]+$/);
const form=z.strictObject({
 kind:z.enum(['BA','LETTER']),operator:z.enum(operators),number:label,issued:z.iso.date(),
 periods:z.array(z.string().regex(/^20\d{2}-(0[1-9]|1[012])$/)).min(1).max(12),
 signer:label,title:label,instructions:z.string().trim().max(600).default(''),
 confirm:z.string().length(64).optional()
});
const delivery=z.strictObject({stage:z.enum(['Terkirim','Diterima']),day:z.iso.date(),note:label});
function checked<T>(schema:z.ZodType<T>,body:unknown){
 const result=schema.safeParse(body);
 if(!result.success)throw new BadRequestException('Periksa nomor, periode, tanggal dan isian dokumen.');
 return result.data;
}
const pdf=(bytes:Uint8Array,name:string)=>new StreamableFile(bytes,{type:'application/pdf',disposition:'inline; filename="'+name+'.pdf"'});

@Controller('spm/documents')
export class SpmDocuments {
 @Get()
 async list(@Req() req:RequestContext){
  await authorize(req,'spm.view');
  return (await db.execute(sql`SELECT d.id,d.number,d.kind,d.operator,d.periods,d.issued::text,
    d.payload->>'total' AS total,coalesce((SELECT jsonb_object_agg(stage,jsonb_build_object('day',day,'note',note))
    FROM spm_delivery WHERE document_id=d.id),'{}'::jsonb) delivery
    FROM spm_documents d ORDER BY d.created_at DESC`)).rows;
 }
 @Get(':id/pdf')
 async download(@Req() req:RequestContext,@Param('id',ParseUUIDPipe) id:string){
  await authorize(req,'spm.view');
  const [doc]=(await db.execute(sql`SELECT pdf FROM spm_documents WHERE id=${id}`)).rows;
  if(!doc)throw new NotFoundException();
  return pdf(doc.pdf as Buffer,'SPM-'+id);
 }
 @Post()
 async create(@Req() req:RequestContext,@Body() body:unknown){
  const actor=await authorize(req,'spm.manage',true);
  const {confirm,...input}=checked(form,body);
  const {kind,operator,periods}=input;
  periods.sort();
  if(new Set(periods).size!==periods.length||kind==='BA'&&periods.length!==1)throw new BadRequestException('Gunakan satu bulan per BA dan bulan yang unik untuk surat.');
  return db.transaction(async tx=>{
   await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('spm.determine'))`);
   const months=sql`SELECT jsonb_array_elements_text(${JSON.stringify(periods)}::jsonb)`;
   if((await tx.execute(sql`SELECT FROM spm_documents WHERE kind=${kind} AND operator=${operator}
    AND (lower(number)=lower(${input.number}) OR periods && ARRAY(${months}))`)).rows.length)
     throw new ConflictException('Nomor atau periode sudah final untuk operator ini.');
   if(kind==='BA'){
    const [pending]=(await tx.execute(sql`SELECT count(*)::int n FROM spm_queue
      WHERE to_char(occurred_date,'YYYY-MM')=${periods[0]} AND coalesce(operator_reported,physical_operator)=${operator}
      AND NOT locked AND (eligible OR queue='review')`)).rows;
    if(pending.n)throw new ConflictException('Masih ada '+pending.n+' temuan yang perlu diperiksa atau ditetapkan.');
   }
   const references=(await tx.execute(sql`SELECT p.period,d.number,d.issued::text FROM spm_document_periods p
    JOIN spm_documents d ON d.id=p.document_id WHERE p.kind='BA' AND p.operator=${operator}
    AND p.period IN (${months}) ORDER BY p.period`)).rows as {period:string;number:string;issued:string}[];
   if(kind==='LETTER'&&(references.length!==periods.length||references.some(r=>r.issued>input.issued)))
     throw new BadRequestException('Pilih BA final. Tanggal surat tidak boleh mendahului tanggal BA.');
   const lines=(await tx.execute(sql`WITH selected AS (
     SELECT p.id,p.amount,p.snapshot->>'rate' AS rate,p.snapshot->>'quantity' AS quantity,
      p.snapshot->>'occurred_date' AS day,p.snapshot->>'violation_code' AS code,
      coalesce(p.snapshot->>'operator_reported',p.snapshot->>'physical_operator') AS operator,
      coalesce(p.snapshot->>'source_identifier',p.snapshot->>'hull_no',p.snapshot->>'no_polisi') AS fleet,
      r.deskripsi_pelanggaran AS description,p.snapshot->>'source_ref' AS ref
     FROM spm_penalties p JOIN spm_rates r ON r.kode_pelanggaran=p.snapshot->>'violation_code'
     WHERE left(p.snapshot->>'occurred_date',7) IN (${months})
      AND ${kind==='BA'?sql`coalesce(p.snapshot->>'operator_reported',p.snapshot->>'physical_operator')=${operator}`:sql`p.doc_status='Finalized'`}
    ) SELECT selected.*,amount::text AS value,
      sum(amount) FILTER (WHERE operator=${operator}) OVER ()::text AS total
      FROM selected ORDER BY day,code,fleet,id`)).rows as unknown as FineLine[];
   if(!lines.length||!lines[0].total)throw new ConflictException('Belum ada penetapan untuk operator ini.');
   const data={...input,references,total:lines[0].total,lines:lines.map(({amount,...r})=>r)};
   const hash=createHash('sha256').update(JSON.stringify(data)).digest('hex');
   if(confirm&&hash!==confirm)throw new ConflictException('Data berubah. Pratinjau ulang sebelum finalisasi.');
   const bytes=await documentPdf(data,!confirm);
   if(!confirm)return {preview:Buffer.from(bytes).toString('base64'),hash};
   const [doc]=(await tx.execute(sql`INSERT INTO spm_documents(kind,number,issued,operator,periods,payload,pdf,actor_id)
     VALUES(${kind},${input.number},${input.issued},${operator},ARRAY(${months}),${JSON.stringify(data)}::jsonb,${Buffer.from(bytes)},${actor.id}) RETURNING id`)).rows;
   await tx.execute(sql`INSERT INTO spm_document_periods(document_id,operator,period,kind)
      SELECT ${doc.id},${operator},jsonb_array_elements_text(${JSON.stringify(periods)}::jsonb),${kind}`);
   if(kind==='BA'){
    await tx.execute(sql`INSERT INTO spm_document_lines(document_id,penalty_id)
      SELECT ${doc.id},jsonb_array_elements_text(${JSON.stringify(lines.map(x=>x.id))}::jsonb)::uuid`);
    await tx.execute(sql`UPDATE spm_penalties SET doc_status='Finalized' WHERE doc_status<>'Finalized' AND id IN
      (SELECT penalty_id FROM spm_document_lines WHERE document_id=${doc.id})`);
   }
   await auditSpm(tx,actor.id,String(doc.id),'spm.finalize',{kind,periods,operator,hash,total:data.total});
   return {id:doc.id};
  });
 }
 @Post(':id/delivery')
 async mark(@Req() req:RequestContext,@Param('id',ParseUUIDPipe) id:string,@Body() body:unknown){
  const actor=await authorize(req,'spm.manage',true),event=checked(delivery,body);
  return db.transaction(async tx=>{
   const [doc]=(await tx.execute(sql`SELECT issued::text,booking_today()::text today FROM spm_documents WHERE id=${id} AND kind='LETTER' FOR UPDATE`)).rows;
   if(!doc)throw new NotFoundException();
   const events=(await tx.execute(sql`SELECT day::text FROM spm_delivery WHERE document_id=${id} ORDER BY day`)).rows;
   if(events.length!==(event.stage==='Terkirim'?0:1))throw new ConflictException('Urutan status pengiriman tidak sesuai.');
   if(event.day<String(events[0]?.day??doc.issued)||event.day>String(doc.today))throw new BadRequestException('Tanggal pengiriman tidak sesuai.');
   await tx.execute(sql`INSERT INTO spm_delivery VALUES(${id},${event.stage},${event.day},${event.note},${actor.id},clock_timestamp())`);
   await auditSpm(tx,actor.id,id,'spm.delivery',event);
   return {ok:true};
  });
 }
}
