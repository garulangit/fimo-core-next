import {BadRequestException,Controller,Get,NotFoundException,Query,Req,StreamableFile} from '@nestjs/common';
import {sql} from 'drizzle-orm';
import {z} from 'zod';
import {authorize,type RequestContext} from './access';
import {db} from './db';
import {auditSpm} from './spm-import';
import {renderSpmLetter,type AppendixFinding} from './presentation/spm-letter';
const operator=sql`coalesce(operator_reported,physical_operator,'Belum terklasifikasi')`;
const currency=(n:string)=>'Rp '+(new Intl.NumberFormat('id-ID',{maximumFractionDigits:0}).format as unknown as (n:string)=>string)(n);
@Controller('spm')
export class SpmReports {
  @Get('overview')
  async overview(@Req() req:RequestContext,@Query() query:unknown){
    await authorize(req,'spm.view');
    const p=z.object({year:z.string().regex(/^\d{4}$/),month:z.string().regex(/^(0[1-9]|1[0-2])$/),operator:z.string().max(100).optional(),code:z.string().max(32).optional()}).safeParse(query);
    if(!p.success)throw new BadRequestException('Periode tidak valid.');
    const q=p.data,start=q.year+'-01-01',month=Number(q.month);
    const {rows}=await db.execute(sql`WITH entries AS (SELECT extract(month FROM occurred_date)::int m,${operator} op,violation_code code,nominal
      FROM spm_reconciliation WHERE eligible AND occurred_date>=${start}::date AND occurred_date<${start}::date+interval '1 year'
      AND (${q.operator??null}::text IS NULL OR ${operator}=${q.operator??null}) AND (${q.code??null}::text IS NULL OR violation_code=${q.code??null})),
      months AS (SELECT m,coalesce(sum(nominal),0) v,count(nominal)::int n FROM generate_series(1,12) m LEFT JOIN entries USING(m) GROUP BY m),
      ops AS (SELECT op,sum(nominal) v FROM entries WHERE m=${month} GROUP BY op),
      codes AS (SELECT code,sum(nominal) v FROM entries WHERE m=${month} GROUP BY code)
      SELECT (SELECT jsonb_agg(jsonb_build_object('month',m,'total',v::text,'count',n,'height',coalesce(round(100*v/nullif((SELECT max(v) FROM months),0),2),0)) ORDER BY m) FROM months) annual,
      (SELECT coalesce(jsonb_object_agg(op,jsonb_build_object('total',v::text,'width',coalesce(round(100*v/nullif((SELECT sum(v) FROM ops),0),2),0))),'{}') FROM ops) operators,
      (SELECT coalesce(jsonb_object_agg(code,v::text),'{}') FROM codes) categories,
      (SELECT v::text FROM months WHERE m=${month}) total,(SELECT sum(v)::text FROM months WHERE m<=${month}) ytd`);
    return rows[0];
  }
  @Get('reconciliation/report')
  async report(@Req() req:RequestContext,@Query('month') month:string){
    const actor=await authorize(req,'spm.view');
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month??''))throw new BadRequestException('Periode tidak valid.');
    return db.transaction(async tx=>{
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
      const range=sql`occurred_date>=${month+'-01'}::date AND occurred_date<${month+'-01'}::date+interval '1 month'`;
      const findings=(await tx.execute(sql`SELECT occurred_date::text,occurred_time::text,source_identifier fleet_no,explanation,
        (SELECT deskripsi_pelanggaran FROM spm_rates WHERE kode_pelanggaran=violation_code) description,
        coalesce((SELECT snapshot->>'rate' FROM spm_penalties WHERE finding_id=spm_reconciliation.id),rate::text) tariff,
        coalesce((SELECT amount FROM spm_penalties WHERE finding_id=spm_reconciliation.id),nominal)::text line_amount,
        ${operator} operator,violation_code,status,clarification,eligible,dishub_evidence,operator_evidence,dishub_duration_min,operator_duration_min
        FROM spm_reconciliation WHERE ${range} ORDER BY occurred_date,source_identifier,id`)).rows as unknown as AppendixFinding[];
      if(!findings.length)throw new NotFoundException('Belum ada data periode ini.');
      const bytes=await renderSpmLetter(month,findings);
      await auditSpm(tx,actor.id,actor.id,'spm.reconciliation.report',{month,count:findings.length});
      return new StreamableFile(bytes,{type:'application/pdf',disposition:'attachment; filename="Surat-Klarifikasi-SPM-'+month+'.pdf"'});
    });
  }
}
