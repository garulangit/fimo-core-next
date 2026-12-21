import {BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req} from '@nestjs/common';
import {sql} from 'drizzle-orm';
import {z} from 'zod';
import {authorize,type RequestContext} from './access';
import {db} from './db';
import {identity,operators} from './spm-rules';
import {auditSpm,importSpm,vendor} from './spm-import';

const docStatus=z.enum(['Draft','Under Review','Approved','Finalized']);
const status=z.enum(['Pending Review','Matched','Unmatched','Requires Clarification','Verified','Rejected','Klarifikasi Diajukan','Disetujui','Disanggah']);
const amount=z.union([z.string(),z.number().int().safe()]).transform(String).pipe(z.string().regex(/^\d{1,16}(\.\d{1,2})?$/));
const nullableText=z.string().trim().max(4000).nullish().transform(s=>s||null);
const rateInput=z.object({kode_pelanggaran:z.string().trim().min(1).max(32).toUpperCase(),deskripsi_pelanggaran:z.string().trim().min(1).max(4000),
  jenis_data:z.string().min(1).default('OPERASIONAL'),nomor_pelanggaran:nullableText,amount:amount.nullish(),
  basis_pengenaan:nullableText,sanksi_tindakan:nullableText,keterangan:nullableText,halaman_pdf:nullableText,is_verified:z.boolean().default(false)});
function parse<T>(schema:z.ZodType<T>,body:unknown):T{const data=schema.safeParse(body);if(!data.success)throw new BadRequestException('Data SPM tidak valid.');return data.data;}
const projection=sql`id,locked,queue,review_reason AS "reviewReason",auto_approved AS automatic,operator_batch IS NOT NULL OR operator_reported IS NOT NULL AS paired,bus_id AS "busId",occurred_date::text date,to_char(occurred_time,'HH24:MI') time,
 coalesce(hull_no,no_polisi,source_identifier) fleet,source_identifier AS "sourceIdentifier",violation_code type,
 coalesce(operator_reported,physical_operator,'Belum terklasifikasi') operator,coalesce(physical_operator,'Belum terklasifikasi') AS "mappedOperator",
 status,coalesce(dishub_evidence,'') dishub,coalesce(operator_evidence,'') AS "operatorData",coalesce(source_ref,'') AS "sourceCode",
 coalesce(explanation,'') explanation,quantity,rate::text amount,nominal::text nominal,eligible,clarification,
 to_char(dishub_stop_at,'HH24:MI') AS "dishubStopAt",to_char(dishub_resume_at,'HH24:MI') AS "dishubResumeAt",
 to_char(operator_stop_at,'HH24:MI') AS "operatorStopAt",to_char(operator_resume_at,'HH24:MI') AS "operatorResumeAt",
 dishub_duration_min AS "dishubDurationMin",operator_duration_min AS "operatorDurationMin"`;

@Controller('spm')
export class SpmController {
  @Get('rates')
  async rates(@Req() req:RequestContext) {
    await authorize(req,'spm.view');
    return {rates:(await db.execute(sql`SELECT * FROM spm_rates ORDER BY jenis_data,nomor_pelanggaran`)).rows};
  }
  @Post('rates')
  async rate(@Req() req:RequestContext,@Body() body:unknown){
    const actor=await authorize(req,'spm.manage',true),r=parse(rateInput,body);
    const fixed:Record<string,string>={'OP-001':'500000','OP-006':'500000','OP-009':'500000','OP-028':'500000','OP-021':'1000000'};
    return db.transaction(async tx=>{
      if(fixed[r.kode_pelanggaran]){
        const [test]=(await tx.execute(sql`SELECT ${r.amount??null}::numeric IS NOT DISTINCT FROM ${fixed[r.kode_pelanggaran]}::numeric AS valid`)).rows;
        if(!test.valid)throw new BadRequestException('Tarif pelanggaran ini terkunci.');
      }
      const [row]=(await tx.execute(sql`INSERT INTO spm_rates(jenis_data,nomor_pelanggaran,kode_pelanggaran,deskripsi_pelanggaran,amount,basis_pengenaan,sanksi_tindakan,keterangan,halaman_pdf,is_verified)
        VALUES(${r.jenis_data},${r.nomor_pelanggaran},${r.kode_pelanggaran},${r.deskripsi_pelanggaran},${r.amount??null},${r.basis_pengenaan},${r.sanksi_tindakan},${r.keterangan},${r.halaman_pdf},${r.is_verified})
        ON CONFLICT(kode_pelanggaran) DO UPDATE SET jenis_data=excluded.jenis_data,nomor_pelanggaran=excluded.nomor_pelanggaran,deskripsi_pelanggaran=excluded.deskripsi_pelanggaran,
        amount=excluded.amount,basis_pengenaan=excluded.basis_pengenaan,sanksi_tindakan=excluded.sanksi_tindakan,keterangan=excluded.keterangan,halaman_pdf=excluded.halaman_pdf,is_verified=excluded.is_verified RETURNING id`)).rows;
      await auditSpm(tx,actor.id,String(row.id),'spm.rate.upsert',r);return {ok:true,id:row.id};
    });
  }
  @Get('batches')
  async batches(@Req() req:RequestContext) {
    await authorize(req,'spm.view');
    return {batches:(await db.execute(sql`SELECT id,source,operator_name,file_name,row_count,created_at,
      CASE WHEN source='DISHUB' THEN result->'inserted' ELSE result->'matched' END inserted_count,result->'duplicates' duplicate_count,
      (result->>'errors')::int+(result->>'unmatched')::int AS error_count FROM spm_batches ORDER BY created_at DESC`)).rows};
  }
  @Post('findings')
  async ingest(@Req() req:RequestContext,@Body() body:unknown){const actor=await authorize(req,'spm.manage',true);return importSpm(actor.id,body);}
  @Get('findings')
  async findings(@Req() req:RequestContext,@Query() query:Record<string,string>){
    await authorize(req,'spm.view');
    const q=parse(z.object({year:z.string().regex(/^\d{4}$/).optional(),month:z.string().regex(/^\d{4}-(0[1-9]|1[012])$/).optional(),
      queue:z.enum(['review','auto','clarification','approved','disputed']).optional(),status:z.string().optional(),q:z.string().max(300).optional(),page:z.coerce.number().int().positive().max(1000000).optional(),per:z.enum(['10','25','50','100']).optional(),
      sort:z.enum(['date','fleet','type','status','ref']).optional(),dir:z.enum(['asc','desc']).optional()}),query);
    const where=sql`WHERE (${q.year??null}::text IS NULL OR to_char(occurred_date,'YYYY')=${q.year??null}) AND
      (${q.month??null}::text IS NULL OR to_char(occurred_date,'YYYY-MM')=${q.month??null}) AND
      (${q.status||null}::text IS NULL OR status=${q.status||null}) AND
      strpos(lower(concat_ws(' ',hull_no,no_polisi,source_identifier,source_ref,violation_code,operator_reported,status)),lower(${q.q||''}))>0`;
    const filtered=sql`${where} AND (${q.queue??null}::text IS NULL OR queue=${q.queue??null})`;
    const order={date:sql`occurred_date`,fleet:sql`coalesce(hull_no,source_identifier)`,type:sql`violation_code`,status:sql`status`,ref:sql`source_ref`}[q.sort??'date'];
    const per=Number(q.per??25),page=q.page??1,paged=q.page!==undefined||q.per!==undefined;
    return db.transaction(async tx=>{
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`);
      const findings=(await tx.execute(sql`SELECT ${projection} FROM spm_queue ${filtered} ORDER BY ${order} ${q.dir==='asc'?sql`ASC`:sql`DESC`},id
        ${paged?sql`LIMIT ${per} OFFSET ${(page-1)*per}`:sql``}`)).rows;
      if(!paged)return {findings};
      const [total]=(await tx.execute(sql`SELECT count(*)::int n FROM spm_queue ${filtered}`)).rows;
      const monthly=(await tx.execute(sql`SELECT to_char(occurred_date,'YYYY-MM') AS month,count(*)::int n FROM spm_findings GROUP BY 1`)).rows;
      const counts=await tx.execute(sql`SELECT queue,count(*)::int n FROM spm_queue ${where} GROUP BY queue`);
      return {findings,counts:Object.fromEntries(counts.rows.map(r=>[String(r.queue),r.n])),total:total.n,page,per,monthCounts:Object.fromEntries(monthly.map(m=>[String(m.month),m.n]))};
    });
  }
  @Get('mapping-buses')
  async buses(@Req() req:RequestContext){await authorize(req,'spm.manage');return (await db.execute(sql`SELECT id,no_polisi,hull_no,operator FROM buses ORDER BY no_polisi`)).rows;}
  @Patch('findings/:id')
  async reconcile(@Req() req:RequestContext,@Param('id',ParseUUIDPipe) id:string,@Body() body:unknown){
    const actor=await authorize(req,'spm.manage',true);
    const p=parse(z.object({status:status.optional(),busId:z.uuid().optional(),explanation:z.string().max(2000).optional(),quantity:amount.optional(),
      operatorEvidence:z.string().max(4000).optional(),dishubEvidence:z.string().max(4000).optional()}).strict().refine(v=>Object.keys(v).length>0),body);
    return db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('spm.determine'))`);
      const [finding]=(await tx.execute(sql`SELECT operator_reported,source_identifier,explanation FROM spm_findings WHERE id=${id} FOR UPDATE`)).rows;
      if(!finding)throw new NotFoundException();
      if((await tx.execute(sql`SELECT id FROM spm_penalties WHERE finding_id=${id}`)).rows.length)throw new ConflictException('Penetapan sudah disimpan.');
      if(p.quantity && /^0+(\.0+)?$/.test(p.quantity))throw new BadRequestException('Kuantitas harus positif.');
      if(p.status==='Disanggah'&&!String(p.explanation??finding.explanation??'').trim())throw new BadRequestException('Isi alasan sanggahan.');
      if(p.busId){
        const [b]=(await tx.execute(sql`SELECT id,operator FROM buses WHERE id=${p.busId} FOR SHARE`)).rows;
        const expected=finding.operator_reported===vendor?'PT AMI':identity(String(finding.source_identifier))?.operator??finding.operator_reported;
        if(!b || (expected && String(b.operator).trim().toUpperCase()!==expected))throw new BadRequestException('Pilih bus fisik yang sesuai operator.');
      }
      const [row]=(await tx.execute(sql`UPDATE spm_findings SET
        auto_approved=auto_approved AND NOT ${Object.keys(p).some(k=>k!=='explanation')},
        duration_conflict=duration_conflict AND NOT ${!!p.status},
        review_reason=CASE WHEN ${!!p.status} THEN NULL ELSE review_reason END,
        bus_id=coalesce(${p.busId??null}::uuid,bus_id),manual_mapping=manual_mapping OR ${Boolean(p.busId)},
        status=coalesce(${p.status??null},status),explanation=coalesce(${p.explanation??null},explanation),quantity=coalesce(${p.quantity??null}::numeric,quantity),
        operator_evidence=coalesce(${p.operatorEvidence??null},operator_evidence),dishub_evidence=coalesce(${p.dishubEvidence??null},dishub_evidence) WHERE id=${id}
        RETURNING status,bus_id`)).rows;
      if((await tx.execute(sql`SELECT FROM spm_reconciliation r JOIN spm_document_periods d ON
        d.kind='BA' AND d.operator=coalesce(r.operator_reported,r.physical_operator)
        AND d.period=to_char(r.occurred_date,'YYYY-MM') WHERE r.id=${id}`)).rows.length)
        throw new ConflictException('Periode BA ini sudah terkunci.');
      await auditSpm(tx,actor.id,id,'spm.reconcile',{input:p,result:row});return {ok:true,...row};
    });
  }
  @Post('findings/approve-matched')
  async approveMatched(@Req() req:RequestContext){
    const actor=await authorize(req,'spm.manage',true);
    return db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('spm.determine'))`);
      const mapped=(await tx.execute(sql`UPDATE spm_findings f SET bus_id=b.id FROM buses b
        WHERE f.bus_id IS NULL AND f.status='Matched'
        AND b.hull_no=regexp_replace(f.source_identifier,'^[A-Za-z]+0*','')
        AND upper(btrim(b.operator))=CASE WHEN f.operator_reported='PT AMI' THEN 'AMI' WHEN f.operator_reported='PT JTT' THEN 'JTT' ELSE upper(btrim(coalesce(f.operator_reported,''))) END
        RETURNING f.id`)).rows.length;
      const approved=(await tx.execute(sql`UPDATE spm_findings SET status='Disetujui',auto_approved=true,review_reason=NULL
        WHERE status='Matched' AND bus_id IS NOT NULL
        AND NOT EXISTS(SELECT FROM spm_penalties p WHERE p.finding_id=spm_findings.id)
        RETURNING id`)).rows;
      for(const r of approved) await auditSpm(tx,actor.id,String(r.id),'spm.approve-matched',{});
      const unmapped=(await tx.execute(sql`SELECT count(*)::int n FROM spm_findings WHERE status='Matched' AND bus_id IS NULL`)).rows[0].n;
      return {mapped,approved:approved.length,unmapped};
    });
  }
  @Get('reconciliation/summary')
  async summary(@Req() req:RequestContext){
    await authorize(req,'spm.view');
    const summary=(await db.execute(sql`SELECT to_char(occurred_date,'YYYY-MM') AS month,coalesce(operator_reported,physical_operator) operator,violation_code code,
      count(*)::int count,sum(coalesce((SELECT p.amount FROM spm_penalties p WHERE p.finding_id=spm_reconciliation.id),nominal))::text total FROM spm_reconciliation WHERE eligible GROUP BY 1,2,3 ORDER BY 1 DESC,2,3`)).rows;
    return {summary,count:summary.reduce((n,r)=>n+Number(r.count),0)};
  }
  @Post('penalties')
  async determine(@Req() req:RequestContext,@Body() body:unknown){
    const actor=await authorize(req,'spm.manage',true),{year,period,operator}=parse(z.object({year:z.string().regex(/^\d{4}$/).optional(),
      period:z.string().regex(/^\d{4}-(0[1-9]|1[012])$/).optional(),operator:z.enum(operators).optional()}).strict(),body);
    return db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('spm.determine'))`);
      const selected=(await tx.execute(sql`SELECT f.id FROM spm_findings f JOIN buses b ON b.id=f.bus_id WHERE f.status='Disetujui'
        AND (${period??null}::text IS NULL OR to_char(f.occurred_date,'YYYY-MM')=${period??null})
        AND (${operator??null}::text IS NULL OR coalesce(f.operator_reported,b.operator)=${operator??null})
        AND NOT EXISTS(SELECT FROM spm_document_periods d WHERE kind='BA' AND d.period=to_char(f.occurred_date,'YYYY-MM')
          AND d.operator=coalesce(f.operator_reported,b.operator)) AND (${year??null}::text IS NULL OR to_char(f.occurred_date,'YYYY')=${year??null})
        ORDER BY f.id FOR UPDATE`)).rows;
      let created=0,skippedExisting=0,skippedNoRate=0;
      for(const f of selected){
        const [v]=(await tx.execute(sql`SELECT eligible,rate,EXISTS(SELECT FROM spm_penalties WHERE finding_id=${f.id}) determined FROM spm_reconciliation WHERE id=${f.id}`)).rows;
        if(v.determined){skippedExisting++;continue;}if(!v.eligible){if(v.rate===null)skippedNoRate++;continue;}
        const [p]=(await tx.execute(sql`INSERT INTO spm_penalties(finding_id,actor_id) VALUES(${f.id},${actor.id}) RETURNING id,amount`)).rows;
        await auditSpm(tx,actor.id,String(p.id),'spm.determine',{finding:f.id,amount:p.amount});created++;
      }
      return {ok:true,created,skippedExisting,skippedNoRate};
    });
  }
  @Get('penalties')
  async penalties(@Req() req:RequestContext,@Query('year') year?:string){
    await authorize(req,'spm.view');if(year)parse(z.string().regex(/^\d{4}$/),year);
    const penalties=(await db.execute(sql`SELECT id,finding_id AS "findingId", snapshot->>'violation_code' code,amount::text,
      snapshot->>'rate' rate,snapshot->>'quantity' quantity,snapshot->>'basis_pengenaan' basis,coalesce(snapshot->>'operator_reported',snapshot->>'physical_operator') operator,doc_status AS "docStatus",
      snapshot->>'occurred_date' date,coalesce(snapshot->>'hull_no',snapshot->>'no_polisi') fleet,snapshot->>'source_ref' AS "sourceRef"
      FROM spm_penalties WHERE (${year??null}::text IS NULL OR left(snapshot->>'occurred_date',4)=${year??null}) ORDER BY created_at DESC`)).rows;
    const summary=(await db.execute(sql`SELECT left(snapshot->>'occurred_date',4) AS year,snapshot->>'violation_code' code,count(*)::int count,sum(amount)::text total
      FROM spm_penalties GROUP BY 1,2 ORDER BY 1,2`)).rows;
    return {penalties,summary};
  }
  @Patch('penalties/:id')
  async changeDocument(@Req() req:RequestContext,@Param('id',ParseUUIDPipe) id:string,@Body() body:unknown){
    const actor=await authorize(req,'spm.manage',true),p=parse(z.object({docStatus}),body);
    return db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('spm.determine'))`);
      const [row]=(await tx.execute(sql`SELECT doc_status FROM spm_penalties WHERE id=${id} FOR UPDATE`)).rows;
      if(!row)throw new NotFoundException();if(row.doc_status===p.docStatus)return {ok:true};
      if(row.doc_status==='Finalized')throw new ConflictException('Dokumen FINAL terkunci.');
      await tx.execute(sql`UPDATE spm_penalties SET doc_status=${p.docStatus} WHERE id=${id}`);
      await auditSpm(tx,actor.id,id,'spm.penalty.status',p);return {ok:true};
    });
  }
}
