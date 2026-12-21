ALTER TABLE spm_findings ADD COLUMN auto_approved boolean NOT NULL DEFAULT false,
 ADD COLUMN duration_conflict boolean NOT NULL DEFAULT false,
 ADD COLUMN review_reason text, ADD COLUMN operator_batch uuid REFERENCES spm_batches;
CREATE VIEW spm_queue AS SELECT r.*,f.auto_approved,f.review_reason,f.operator_batch,
 EXISTS(SELECT FROM spm_penalties p WHERE p.finding_id=r.id) AS locked,
 CASE WHEN f.duration_conflict AND r.status NOT IN ('Disanggah','Rejected','Disetujui') THEN 'review'
      WHEN r.clarification AND (f.operator_batch IS NOT NULL OR r.operator_reported IS NOT NULL) THEN 'clarification'
      WHEN r.status='Disetujui' AND r.eligible THEN CASE WHEN f.auto_approved THEN 'auto' ELSE 'approved' END
      WHEN r.status IN ('Disanggah','Rejected') THEN 'disputed'
      ELSE 'review' END AS queue
 FROM spm_reconciliation r JOIN spm_findings f ON f.id=r.id;

-- A final document owns an immutable set of penalties. Dispatch is a separate event.
CREATE TABLE spm_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK(kind IN ('BA','LETTER')),
 number text NOT NULL, issued date NOT NULL, operator text NOT NULL, periods text[] NOT NULL,
 payload jsonb NOT NULL, pdf bytea NOT NULL, actor_id uuid NOT NULL REFERENCES staff,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX spm_unique_number ON spm_documents (kind,lower(number),operator);
CREATE TABLE spm_document_periods (
 document_id uuid NOT NULL REFERENCES spm_documents, operator text NOT NULL, period text NOT NULL,
 kind text NOT NULL, PRIMARY KEY(kind,operator,period)
);
CREATE TABLE spm_document_lines (
 penalty_id uuid PRIMARY KEY REFERENCES spm_penalties, document_id uuid NOT NULL REFERENCES spm_documents
);
CREATE TABLE spm_delivery (
 document_id uuid NOT NULL REFERENCES spm_documents, stage text NOT NULL CHECK(stage IN ('Terkirim','Diterima')),
 day date NOT NULL, note text NOT NULL, actor_id uuid NOT NULL REFERENCES staff,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(document_id,stage)
);
CREATE TRIGGER spm_doc_locked BEFORE UPDATE OR DELETE ON spm_documents FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER spm_lines_locked BEFORE UPDATE OR DELETE ON spm_document_lines FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER spm_period_locked BEFORE UPDATE OR DELETE ON spm_document_periods FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER spm_sent_locked BEFORE UPDATE OR DELETE ON spm_delivery FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE FUNCTION spm_check_closed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT FROM spm_document_periods WHERE kind='BA'
   AND period=left(NEW.snapshot->>'occurred_date',7)
   AND operator=coalesce(NEW.snapshot->>'operator_reported',NEW.snapshot->>'physical_operator')) THEN
   RAISE EXCEPTION 'Periode BA sudah final.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER spm_period_guard AFTER INSERT ON spm_penalties FOR EACH ROW EXECUTE FUNCTION spm_check_closed();
