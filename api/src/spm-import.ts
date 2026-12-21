import {BadRequestException, ConflictException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from './db';
import type {Tx} from './files';

import {identity,matchBus,review,vendor,operators} from './spm-rules';
export {vendor};
const clock=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const time=z.union([clock,z.literal(''),z.null()]).optional().transform(s=>s||null);
const clean=z.string().trim().max(4000).optional().transform(s=>s||null);
const rowSchema=z.object({
  date:z.iso.date(),time,stopAt:time,resumeAt:time,fleet:z.string().trim().min(1).max(80).toUpperCase(),
  code:z.string().trim().min(1).max(32).toUpperCase(),sourceRef:clean,evidence:clean,
  durationMinutes:z.number().int().nonnegative().max(1000000).nullish().transform(n=>n??null)
});
const batchSchema=z.object({
  source:z.enum(['DISHUB','OPERATOR']),operatorName:z.string().trim().max(100).optional(),fileName:z.string().trim().min(1).max(200),
  rawCsv:z.string().max(2000000).optional(),rows:z.array(z.unknown()).min(1).max(20000)
});
export async function auditSpm(tx:Tx,actor:string,entity:string,action:string,detail:unknown) {
  await tx.execute(sql`INSERT INTO spm_audit(actor_id,action,entity_id,detail) VALUES(${actor},${action},${entity},${JSON.stringify(detail)}::jsonb)`);
}
export async function importSpm(actor:string,body:unknown) {
  const parsed=batchSchema.safeParse(body);
  if(!parsed.success)throw new BadRequestException('Berkas atau baris impor tidak valid.');
  const input=parsed.data,operator=input.source==='OPERATOR'?input.operatorName:null;
  if(input.source==='OPERATOR' && !['AUTO',...operators].includes(operator??''))throw new BadRequestException('Pilih operator temuan.');
  const rows=input.rows.map(r=>rowSchema.safeParse(r));
  const digest=createHash('sha256').update(JSON.stringify([input.source,operator,rows.map((r,i)=>r.success?r.data:input.rows[i])])).digest('hex');
  return db.transaction(async tx=>{
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('spm.import'))`);
    const [existing]=(await tx.execute(sql`SELECT id,result FROM spm_batches WHERE digest=${digest}`)).rows;
    const pending=existing?(await tx.execute(sql`SELECT row_no FROM spm_pending_rows WHERE batch_id=${existing.id}`)).rows.map(r=>Number(r.row_no)):null;
    if(existing && !pending?.length)return existing.result;
    const [batch]=existing?[existing]:(await tx.execute(sql`INSERT INTO spm_batches(digest,source,operator_name,file_name,raw_csv,row_count,actor_id)
       VALUES(${digest},${input.source},${operator??null},${input.fileName},${input.rawCsv??null},${input.rows.length},${actor}) RETURNING id`)).rows;
    const result={ok:true,batchId:batch.id,inserted:0,duplicates:0,errors:0,matched:0,automatic:0,manualKept:0,unmatched:0,clarified:0,stillViolation:0};
    if(existing){Object.assign(result,existing.result);result.unmatched=0;}
    // Serialize eligibility changes with closing a BA. Only lock after the idempotent fast path.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('spm.determine'))`);
    const closed=new Set((await tx.execute(sql`SELECT operator,period FROM spm_document_periods WHERE kind='BA'`)).rows.map(x=>x.operator+'|'+x.period));
    function checkOpen(op:string|null|undefined,day:string){
      if(op&&closed.has(op+'|'+day.slice(0,7)))throw new ConflictException('BA '+op+' '+day.slice(0,7)+' sudah final. Periksa berkas sumber.');
    }
    const buses=(await tx.execute(sql`SELECT id, upper(btrim(operator)) operator,hull_no,fleet_no,no_polisi FROM buses FOR SHARE`)).rows as Parameters<typeof matchBus>[1];
    const seen=new Set<string>();
    const known=new Set((await tx.execute(sql`SELECT kode_pelanggaran FROM spm_rates`)).rows.map(r=>r.kode_pelanggaran));
    for(const [index,item] of rows.entries()){
      if(pending && !pending.includes(index))continue;
      if(!item.success||!known.has(item.data.code)){result.errors++;continue;}
      const r=item.data;
      const tag=identity(r.fleet);
      const stop=r.stopAt??(r.code==='OP-006'?r.time:null);
      const key=JSON.stringify([tag?.key??r.fleet,r.date,r.time,r.code,r.time?null:r.sourceRef]);
      if(seen.has(key)){result.duplicates++;continue;}
      seen.add(key);
      const mapped=matchBus(r.fleet,buses);
      if(input.source==='DISHUB'){
        if(tag && r.time && (await tx.execute(sql`SELECT 1 FROM spm_findings
          WHERE occurred_date=${r.date} AND occurred_time=${r.time} AND violation_code=${r.code}
          AND regexp_replace(source_identifier,'^([AJ])0+([0-9]+)$','\\1\\2')=${tag.key} LIMIT 1`)).rows.length){
          result.duplicates++;continue;
        }
        checkOpen(tag?.operator??mapped?.operator,r.date);
        const added=await tx.execute(sql`INSERT INTO spm_findings(batch_id,bus_id,source_identifier,occurred_date,occurred_time,source_ref,violation_code,dishub_evidence,
          dishub_stop_at,dishub_resume_at,dishub_reported_min) VALUES(${batch.id},${mapped?.id??null},${r.fleet},${r.date},${r.time},${r.sourceRef},
          ${r.code},${r.evidence},${stop},${r.resumeAt},${r.durationMinutes}) ON CONFLICT DO NOTHING RETURNING id`);
        if(added.rows.length)result.inserted++;else result.duplicates++;
      }else{
        const matches=(await tx.execute(sql`SELECT id,bus_id,manual_mapping,status,source_ref,operator_reported,auto_approved,
           dishub_evidence,dishub_duration_min, dishub_reported_min,spm_elapsed(dishub_stop_at,dishub_resume_at) elapsed,
           spm_elapsed(${stop}::time,${r.resumeAt}::time) op_elapsed
           FROM spm_findings WHERE regexp_replace(source_identifier,'^([AJ])0+([0-9]+)$','\\1\\2')=${tag?.key??r.fleet}
          AND occurred_date=${r.date} AND violation_code=${r.code} AND (${r.time}::time IS NULL OR occurred_time=${r.time}::time)
          ORDER BY (source_ref IS NOT DISTINCT FROM ${r.sourceRef}) DESC,id FOR UPDATE`)).rows;
        const exact=r.sourceRef ? matches.filter(m=>m.source_ref===r.sourceRef) : [];
        const f=exact.length===1?exact[0]:matches.length===1?matches[0]:null;
        if(!f){
          await tx.execute(sql`INSERT INTO spm_pending_rows VALUES(${batch.id},${index},${JSON.stringify(r)}::jsonb) ON CONFLICT DO NOTHING`);
          result.unmatched++;continue;
        }
        if((await tx.execute(sql`SELECT id FROM spm_penalties WHERE finding_id=${f.id}`)).rows.length) throw new ConflictException('Temuan sudah memiliki snapshot denda.');
        if(['Disanggah','Rejected','Verified','Disetujui'].includes(String(f.status))&&!f.auto_approved){
          // A resubmitted file must not overwrite a staff decision.
          await tx.execute(sql`DELETE FROM spm_pending_rows WHERE batch_id=${batch.id} AND row_no=${index}`);
          await auditSpm(tx,actor,String(f.id),'spm.keep-decision',{batch:batch.id,status:f.status});
          result.manualKept++;continue;
        }
        const physical=f.manual_mapping?buses.find(b=>b.id===f.bus_id):mapped;
        const op=operator===vendor?vendor:tag?.operator??(operator==='AUTO'?physical?.operator:operator)??null;
        checkOpen(op,r.date);
        const bus=op===vendor?f.manual_mapping&&physical?.operator==='PT AMI'?physical:null:
          physical?.operator===op?physical:null;
        const d=f.dishub_duration_min as number|null,o=r.durationMinutes??(f.op_elapsed as number|null);
        const conflict=(f.elapsed!=null&&f.elapsed!==d)||(f.op_elapsed!=null&&f.op_elapsed!==o);
        const priorDecision=f.status==='Requires Clarification';
        const reason=priorDecision?'Tinjau keputusan manual setelah impor ulang':review({
          code:r.code,dishub:f.dishub_evidence as string|null,operator:r.evidence,d,o,conflict,
          paired:matches.length===1||exact.length===1,hasBus:!!bus&&!!op&&op!==vendor&&operators.some(name=>name===op),hasTime:!!r.time
        });
        const decision=reason?'Matched':'Disetujui';
        const [updated]=(await tx.execute(sql`UPDATE spm_findings SET operator_reported=${op},operator_evidence=${r.evidence},
          bus_id=${bus?.id??null},operator_batch=${batch.id},review_reason=${conflict?'Durasi tertulis berbeda dari waktu tercatat':reason},
          duration_conflict=${conflict},auto_approved=${!reason},operator_reported_min=${r.durationMinutes},operator_stop_at=${stop},operator_resume_at=${r.resumeAt},
          status=${decision} WHERE id=${f.id} RETURNING status`)).rows;
        if(!reason)result.automatic=(result.automatic??0)+1;
        await auditSpm(tx,actor,String(f.id),'spm.match',{batch:batch.id,dishub:d,operator:o,conflict,reason,threshold:20,
          automatic:!reason,decision:updated.status,previousStatus:f.status,physical:bus?.id,reported:op});
        await tx.execute(sql`DELETE FROM spm_pending_rows WHERE batch_id=${batch.id} AND row_no=${index}`);
        result.matched++;
        if(updated.status==='Klarifikasi Diajukan')result.clarified++;else result.stillViolation++;
      }
    }
    await tx.execute(sql`UPDATE spm_batches SET result=${JSON.stringify(result)}::jsonb WHERE id=${batch.id}`);
    await auditSpm(tx,actor,String(batch.id),'spm.import',result);
    return result;
  });
}
