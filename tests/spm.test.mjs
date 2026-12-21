import assert from 'node:assert/strict';
import {before,after,describe,it} from 'node:test';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {Pool} from 'pg';
import {PDFDocument} from 'pdf-lib';

const url=new URL(process.env.TEST_DATABASE_URL);
assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
const name='spm_'+randomUUID().replaceAll('-',''),dbUrl=new URL('/'+name,url).href;
const admin=new Pool({connectionString:url.href}),pg=new Pool({connectionString:dbUrl});
const origin='http://127.0.0.1:13524';
let child,ami,jtt,actor,first,second,third,penalty;
const sessions={};
const sql=async (s,args)=>(await pg.query(s,args)).rows;
async function start(){
  child=spawn(process.execPath,['dist/api/main.js'],{env:{...process.env,PORT:'13524',WEB_ORIGIN:origin,DATABASE_URL:dbUrl},stdio:'inherit'});
  for(let i=0;i<120;i++){
    if(child.exitCode!==null)throw Error('Nest exited');
    try{if((await fetch(origin+'/api/session')).status===401)return;}catch{}
    await delay(100);
  }
  throw Error('Nest startup timed out');
}
async function stop(){if(child && child.exitCode===null && !child.signalCode){const exited=once(child,'exit');child.kill();await exited;}}
async function call(path,method='GET',body,role='manager'){
  return fetch(origin+'/api/spm/'+path,{method,headers:{origin,cookie:'fimo_session='+(sessions[role]??''),'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
}
async function success(path,method,body,role){const r=await call(path,method,body,role);const data=await r.json();assert.ok(r.ok,JSON.stringify(data));return data;}
const finding=(fleet,code,time,minutes)=>({date:'2026-12-03',fleet,code,time,durationMinutes:minutes,sourceRef:'SYN '+fleet+' '+time,evidence:'SYN inspection'});
const ingest=(source,rows,operatorName)=>success('findings','POST',{source,rows,operatorName,fileName:'SYN.csv'});
before(async()=>{
  await admin.query('CREATE DATABASE '+name);await start();
  for(const role of ['manager','reader','none']){
    await pg.query('INSERT INTO roles VALUES($1)',[role]);
    if(role!=='none')await pg.query("INSERT INTO role_permissions VALUES($1,'spm.view')",[role]);
    if(role==='manager')await pg.query("INSERT INTO role_permissions VALUES($1,'spm.manage')",[role]);
    const [r]=await sql('INSERT INTO staff(username,display_name,role) VALUES($1,$1,$1) RETURNING id',[role]);
    sessions[role]=randomBytes(32).toString('hex');
    await pg.query("INSERT INTO staff_sessions VALUES($1,$2,now()+interval '1 hour')",[createHash('sha256').update(sessions[role]).digest('hex'),r.id]);
    if(role==='manager')actor=r.id;
  }
  [ami,jtt]=(await sql("INSERT INTO buses(no_polisi,hull_no,operator) VALUES('SYN AMI','A901','PT AMI'),('SYN JTT','J901','PT JTT') RETURNING id")).map(b=>b.id);
});
after(async()=>{await stop();await pg.end();await admin.query('DROP DATABASE IF EXISTS '+name+' WITH (FORCE)');await admin.end();});

describe('SPM SQL',()=>{
  it('seeds all 53 regulatory rates and locks the five specified codes',async()=>{
    assert.equal((await sql('SELECT count(*)::int n FROM spm_rates'))[0].n,53);
    for(const [code,amount] of Object.entries({'OP-001':'500000.00','OP-006':'500000.00','OP-009':'500000.00','OP-021':'1000000.00','OP-028':'500000.00'})){
      assert.equal((await sql('SELECT amount FROM spm_rates WHERE kode_pelanggaran=$1',[code]))[0].amount,amount);
      await assert.rejects(pg.query('UPDATE spm_rates SET amount=NULL WHERE kode_pelanggaran=$1',[code]),{code:'23514'});
    }
  });
  it('supports minutes over midnight and preserves missing times',async()=>{
    const [r]=await sql("SELECT spm_elapsed('23:30','02:30') midnight,spm_elapsed(NULL,'02:30') missing");
    assert.deepEqual(r,{midnight:180,missing:null});
  });
});
describe('SPM API',()=>{
  it('separates unauthenticated, denied, read-only and management access',async()=>{
    assert.equal((await call('rates','GET',undefined,'anonymous')).status,401);
    assert.equal((await call('findings','GET',undefined,'none')).status,403);
    assert.equal((await success('rates','GET',undefined,'reader')).rates.length,53);
    assert.equal((await call('findings','POST',{},'reader')).status,403);
    assert.equal((await call('penalties','POST',{},'reader')).status,403);
    assert.equal((await call('mapping-buses','GET',undefined,'reader')).status,403);
  });
  it('repeated and concurrent Dishub imports preserve one batch and three findings',async()=>{
    const rows=[finding('A901','OP-006','09:00',350),finding('A901','OP-006','10:00',350),finding('J901','OP-021','12:00',null)];
    const [a,b]=await Promise.all([ingest('DISHUB',rows),ingest('DISHUB',rows)]);
    assert.deepEqual(a,b);assert.equal(a.inserted,3);
    const all=(await success('findings?page=1&per=10&month=2026-12&sort=date&dir=asc')).findings;
    [first,second,third]=rows.map(row=>all.find(f=>f.time===row.time).id);
    assert.equal(all.find(f=>f.id===first).status,'Klarifikasi Diajukan');
    assert.equal((await sql("SELECT count(*)::int n FROM spm_audit WHERE action='spm.import'"))[0].n,1);
  });
  it('rejects any attempt to fine NULL or 179 operator minutes, including direct SQL',async()=>{
    for(const duration of [null,179]){
      await ingest('OPERATOR',[finding('A901','OP-006','09:00',duration)],'PT AMI');
      const d=await success('findings/'+first,'PATCH',{status:'Disetujui'});assert.equal(d.status,'Klarifikasi Diajukan');
      await assert.rejects(pg.query('INSERT INTO spm_penalties(finding_id,actor_id) VALUES($1,$2)',[first,actor]),{code:'23514'});
    }
  });
  it('requires manual AMI mapping for a vendor and keeps separate reporting and physical operators',async()=>{
    const r=await ingest('OPERATOR',[finding('A901','OP-006','10:00',180)],'Vendor Outsourcing SDM');
    assert.equal(r.stillViolation,1);
    const before=await success('findings/'+second,'PATCH',{status:'Disetujui'});assert.equal(before.bus_id,null);
    assert.equal((await call('findings/'+second,'PATCH',{busId:jtt})).status,400);
    await success('findings/'+second,'PATCH',{busId:ami});
    const f=(await success('findings')).findings.find(f=>f.id===second);
    assert.deepEqual([f.eligible,f.operator,f.mappedOperator,f.operatorDurationMin],[true,'Vendor Outsourcing SDM','PT AMI',180]);
  });
  it('calculates numeric totals and freezes one snapshot under concurrent determination',async()=>{
    await success('findings/'+third,'PATCH',{status:'Disetujui',quantity:'2.25'});
    const metrics=await success('overview?year=2026&month=12');
    assert.equal(metrics.total,'2750000.00');assert.equal(metrics.operators['Vendor Outsourcing SDM'].total,'500000.00');
    const results=await Promise.all([success('penalties','POST',{year:'2026'}),success('penalties','POST',{year:'2026'})]);
    assert.equal(results.reduce((n,r)=>n+r.created,0),2);
    const all=await success('penalties?year=2026');penalty=all.penalties.find(p=>p.findingId===second).id;
    assert.equal(all.penalties.find(p=>p.findingId===third).amount,'2250000.00');
    await pg.query("UPDATE buses SET hull_no='SYN NEW' WHERE id=$1",[ami]);
    assert.equal((await success('penalties')).penalties.find(p=>p.id===penalty).fleet,'A901');
    assert.equal((await call('findings/'+second,'PATCH',{quantity:'4'})).status,409);
  });
  it('retains clarification in the report and excludes it from summary totals',async()=>{
    const {summary,count}=await success('reconciliation/summary');assert.equal(count,2);
    assert.deepEqual(summary.map(r=>r.total).sort(),['2250000.00','500000.00']);
    const report=await call('reconciliation/report?month=2026-12','GET',undefined,'reader');
    assert.equal(report.status,200);const pdf=await PDFDocument.load(await report.arrayBuffer());
    assert.ok(pdf.getPageCount()>=2);assert.equal((await call('reconciliation/report?month=2026-11')).status,404);
  });
  it('freezes final documents and keeps distinct historical bus usage',async()=>{
    await success('penalties/'+penalty,'PATCH',{docStatus:'Finalized'});
    assert.equal((await call('penalties/'+penalty,'PATCH',{docStatus:'Draft'})).status,409);
    await assert.rejects(pg.query('UPDATE spm_penalties SET amount=0 WHERE id=$1',[penalty]),{code:'23514'});
    assert.equal((await sql("SELECT count(*)::int n FROM bus_usage WHERE source='spm' AND bus_id=$1",[ami]))[0].n,2);
  });
  it('retains an unmatched operator row and reconciles it exactly once when resubmitted after Dishub',async()=>{
    const row={...finding('J901','OP-001','14:00',null),date:'2027-01-03'};
    const a=await ingest('OPERATOR',[row],'PT JTT');
    assert.equal(a.unmatched,1);
    assert.equal((await sql('SELECT payload FROM spm_pending_rows WHERE batch_id=$1',[a.batchId])).length,1);
    await ingest('DISHUB',[row]);
    const b=await ingest('OPERATOR',[row],'PT JTT');assert.equal(b.matched,1);assert.equal(b.unmatched,0);
    assert.deepEqual(b,await ingest('OPERATOR',[row],'PT JTT'));
    assert.equal((await sql('SELECT payload FROM spm_pending_rows WHERE batch_id=$1',[a.batchId])).length,0);
  });
  it('keeps a configurable tariff snapshot and rejects changes to mandatory rates',async()=>{
    const input={kode_pelanggaran:'SYN-TEST',deskripsi_pelanggaran:'SYN tarif',amount:'100000.75'};
    await success('rates','POST',input);
    const row={...finding('J901','SYN-TEST','17:00',null),date:'2028-01-05'};
    await ingest('DISHUB',[row]);
    const {findings:[f]}=await success('findings?year=2028');
    await success('findings/'+f.id,'PATCH',{status:'Disetujui',quantity:'2'});
    await success('penalties','POST',{year:'2028'});
    await success('rates','POST',{...input,amount:'999'});
    const {penalties:[fine]}=await success('penalties?year=2028');assert.equal(fine.amount,'200001.50');
    const [snap]=await sql("SELECT snapshot->>'rate' original,monitoring_only FROM spm_penalties WHERE id=$1",[fine.id]);
    assert.equal(snap.original,'100000.75');assert.equal(snap.monitoring_only,true);
    assert.equal((await call('rates','POST',{...input,kode_pelanggaran:'OP-021',amount:'999'})).status,400);
  });
  it('restarts the API and reads the committed snapshot, decision and audit',async()=>{
    await stop();await start();const {penalties}=await success('penalties','GET',undefined,'reader');
    const p=penalties.find(p=>p.id===penalty);assert.deepEqual([p.amount,p.docStatus],['500000.00','Finalized']);
    assert.equal((await sql("SELECT count(*)::int n FROM spm_audit WHERE entity_id=$1 AND action='spm.penalty.status'",[penalty]))[0].n,1);
  });
});

describe('Rekonsiliasi lintas operator dan berita acara',()=>{
 const period='2025-02';
 const entry=(fleet,time,duration,extra={})=>({...finding(fleet,'OP-006',time,duration),date:period+'-05',...extra});
 const info={kind:'BA',number:'SYN/II/25',periods:[period],operator:'PT JTT',issued:'2025-04-01',signer:'SYN',title:'SYN'};
 it('maps mixed A/J by operator and numeric hull and checks the time gap, written duration and notes',async()=>{
  await sql("INSERT INTO buses(no_polisi,hull_no,operator) VALUES('SYN 071 A','071','PT AMI'),('SYN 71 J','71','PT JTT')");
  const rows=[entry('J071','08:00',180),entry('A071','09:00',180),entry('A071','10:00',180),
   entry('A071','11:00',180),entry('A071','12:00',180),entry('A071','13:00',null,{code:'OP-028'})];
  assert.equal((await ingest('DISHUB',rows)).inserted,6);
  const reported=[entry('J71','08:00',199),entry('A071','09:00',200),entry('A071','10:00',180,{stopAt:'10:00',resumeAt:'13:10'}),
    entry('A071','11:00',180,{evidence:'SYN correction'}),entry('A071','12:00',179),rows[5]];
  const response=await ingest('OPERATOR',reported,'AUTO');
  assert.equal(response.automatic,2);
  assert.deepEqual(response,await ingest('OPERATOR',reported,'AUTO'));
  const list=await success('findings?month='+period+'&page=1&sort=date');
  assert.deepEqual(list.counts,{auto:2,review:3,clarification:1});
  const row=t=>list.findings.find(x=>x.time===t);
  assert.equal(row('08:00').operator,'PT JTT');assert.equal(row('08:00').fleet,'71');
  assert.equal(row('09:00').mappedOperator,'PT AMI');assert.match(row('09:00').reviewReason,/20 menit/);
  assert.match(row('10:00').reviewReason,/tertulis/);assert.match(row('11:00').reviewReason,/Keterangan/);
  assert.equal(row('12:00').eligible,false);assert.equal(row('13:00').automatic,true);
  const path='findings/'+row('11:00').id;
  assert.equal((await call(path,'PATCH',{status:'Disanggah'})).status,400);
  await success(path,'PATCH',{status:'Disanggah',explanation:'SYN selisih'});
  const retried=await ingest('OPERATOR',[entry('A071','11:00',180)],'AUTO');
  assert.equal(retried.manualKept,1);
  assert.equal((await success('findings?month='+period+'&queue=disputed')).findings.length,1);
 });
 it('checks preview, access, monthly scope and immutable BA before publishing a multi-month letter',async()=>{
  const row=entry('J071','07:00',200,{date:'2025-03-01'});
  await ingest('DISHUB',[row]);await ingest('OPERATOR',[row],'AUTO');
  assert.equal((await call('documents','POST',info,'reader')).status,403);
  assert.equal((await call('documents','POST',info)).status,409);
  for(const m of [period,'2025-03']){
   const post={period:m,operator:'PT JTT'};
   assert.equal((await success('penalties','POST',post)).created,1);
   assert.equal((await success('penalties','POST',post)).created,0);
   const body={...info,periods:[m],number:info.number+'-'+m};
   const preview=await success('documents','POST',body);
   const doc=await PDFDocument.load(Buffer.from(preview.preview,'base64'));
   assert.ok(doc.getPageCount()>=2);assert.ok(doc.getPage(0).getWidth()<doc.getPage(0).getHeight());
   const data={...body,confirm:preview.hash};
   assert.equal((await call('documents','POST',{...data,signer:'SYN changed'})).status,409);
   const attempts=await Promise.all([call('documents','POST',data),call('documents','POST',data)]);
   assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409]);
   const {id}=await attempts.find(r=>r.ok).json();
   await assert.rejects(sql('DELETE FROM spm_documents WHERE id=$1',[id]));
   assert.equal((await call('documents/'+id+'/pdf','GET',undefined,'none')).status,403);
  }
  const late=entry('J071','14:00',240);
  assert.equal((await call('findings','POST',{source:'DISHUB',rows:[late],fileName:'SYN.csv'})).status,409);
  const letter={...info,kind:'LETTER',periods:['2025-03',period],number:'SYN/LETTER'};
  const preview=await success('documents','POST',letter);
  const {id}=await success('documents','POST',{...letter,confirm:preview.hash});
  const list=await success('documents');
  assert.equal(list.find(d=>d.id===id).total,'1000000.00');
  const pdf=await call('documents/'+id+'/pdf','GET',undefined,'reader');
  assert.equal(pdf.headers.get('content-type'),'application/pdf');await PDFDocument.load(await pdf.arrayBuffer());
  const event={day:'2025-04-03',note:'SYN operator',stage:'Diterima'},path='documents/'+id+'/delivery';
  assert.equal((await call(path,'POST',event)).status,409);
  await success(path,'POST',{...event,stage:'Terkirim'});
  assert.equal((await call(path,'POST',{...event,day:'2025-04-02'})).status,400);
  await success(path,'POST',event);
  assert.equal((await call(path,'POST',event)).status,409);
  assert.equal((await success('documents')).find(d=>d.id===id).delivery.Diterima.note,event.note);
 });
 it('holds ambiguous hulls, missing notes and contradictions even below the three-hour limit',async()=>{
  await sql("INSERT INTO buses(no_polisi,hull_no,operator) VALUES('SYN 900','900','PT JTT'),('SYN 0900','0900','PT JTT')");
  const entries=[entry('J900','10:00',215),entry('A071','09:00',195,{evidence:''}),entry('A071','11:00',180)]
    .map(r=>({...r,date:'2025-06-01'}));
  await ingest('DISHUB',entries);
  const result=await ingest('OPERATOR',[entries[0],entries[1],{...entries[2],durationMinutes:179,stopAt:'11:00',resumeAt:'14:05'}],'AUTO');
  assert.equal(result.automatic,0);
  const {findings}=await success('findings?month=2025-06&queue=review');
  assert.equal(findings.length,3);assert.equal(findings.find(f=>f.time==='10:00').busId,null);
  const discrepancy=findings.find(f=>f.time==='11:00');
  assert.match(discrepancy.reviewReason,/tertulis/);
  await success('findings/'+discrepancy.id,'PATCH',{status:'Klarifikasi Diajukan',explanation:'SYN diperiksa'});
  assert.equal((await success('findings?month=2025-06&queue=clarification')).findings[0].eligible,false);
 });
 it('limits the dashboard comparison to users with both reporting permissions',async()=>{
  const read=async()=>await (await fetch(origin+'/api/dashboard',{headers:{cookie:'fimo_session='+sessions.reader}})).json();
  await sql("INSERT INTO role_permissions VALUES('reader','platform.dashboard.view')");
  assert.deepEqual((await read()).comparison,[]);
  await sql("INSERT INTO role_permissions VALUES('reader','claim.reports.view')");
  const data=await read();
  assert.equal(data.comparison.length,12);
  assert.equal(data.comparison[11].fines,data.today.startsWith('2026')?'500000.00':'0');
  assert.equal(data.comparison[11].profit,'0');
  await sql("DELETE FROM role_permissions WHERE role='reader' AND permission='spm.view'");
  assert.deepEqual((await read()).comparison,[]);
 });
});
