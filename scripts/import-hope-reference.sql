-- Owner-controlled, complete canonical import. Plain SQL for psql or db.exec().
-- Requires 20261211100000_reference_import_compatibility.sql and staged format 2.
-- Caller sets hope.reference_target to the explicitly approved database name,
-- and request.jwt.claim.sub/claims to an EXISTING active admin/superadmin actor.
-- Run with ON_ERROR_STOP, never continue/reuse an aborted transaction.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL standard_conforming_strings = on;
SET LOCAL hope.reference_import = '6ba15033ea860bcf6fd7ee0a94f059730b623237426f9de5066b470cfdabd7f7';

DO $authority$ BEGIN
  IF NOT COALESCE(public.erp_reference_import_allowed(),false) THEN
    RAISE EXCEPTION 'Actual database owner, exact approved target and existing active administrator actor are required.' USING ERRCODE='42501';
  END IF;
  -- Keep the validated actor from being blocked/deleted during application.
  PERFORM 1 FROM public.users WHERE id=auth.uid() FOR SHARE;
  IF NOT COALESCE(public.erp_reference_import_allowed(),false) THEN
    RAISE EXCEPTION 'Import actor changed.' USING ERRCODE='42501';
  END IF;
END $authority$;

-- Serialize reference import/replay and prevent concurrent target edits between
-- comparison and insertion. No source, Auth or existing business row is updated.
SELECT pg_advisory_xact_lock(721904732);
LOCK TABLE hope_reference.batches,hope_reference.rows,hope_reference.applications,
  public.employee,public.department,public.job,public.customer,public.product,
  public.pricehist,public.jobhistory,public.sale,public.sale_detail,public.sale_payment,
  public.audit_log IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE hope_reference_trigger_modes (
  table_name text NOT NULL, trigger_name text NOT NULL, mode "char" NOT NULL,
  PRIMARY KEY(table_name,trigger_name)
) ON COMMIT DROP;
REVOKE ALL ON pg_temp.hope_reference_trigger_modes FROM PUBLIC,anon,authenticated,service_role;
-- Only known business stamp/audit functions, including the catalogue guard
-- that also writes stamp, are suspended. FK/lifecycle/reserved-value guards
-- and every unknown trigger remain enabled. All physical checks remain active.
INSERT INTO pg_temp.hope_reference_trigger_modes
SELECT c.relname,t.tgname,t.tgenabled
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
WHERE n.nspname='public' AND pn.nspname='public' AND NOT t.tgisinternal
  AND c.relname IN ('employee','department','job','customer','product','pricehist','jobhistory','sale','sale_detail','sale_payment')
  AND p.proname IN ('hr_stamp_change','hr_audit_master_change','audit_customer_product_change',
    'erp_catalogue_guard','erp_sales_stamp','erp_sales_audit','audit_department_change','audit_job_change',
    'audit_sale_change','audit_sale_detail_change','audit_sale_payment_change');

DO $import$
DECLARE
  v_sha constant text:='6ba15033ea860bcf6fd7ee0a94f059730b623237426f9de5066b470cfdabd7f7';
  v_payload constant text:='163716a095f52827ba09ebb1dfea700104ac5b365dc7d77c186b7736eb7c7b3a';
  v_counts constant jsonb:='{"employee":32,"department":8,"job":14,"jobhistory":54,"customer":82,"product":57,"pricehist":79,"sales":124,"salesdetail":313,"payment":165}';
  v_audit_id constant uuid:='74ccd545-66f5-8ddc-bf1a-65d9fb6db332';
  v_manifest jsonb; v_actual_counts jsonb; v_existing_application hope_reference.applications;
  v_row record; v_trigger record; v_table text; v_keys text[]; v_fields text[];
  v_columns text; v_match text; v_typed jsonb; v_expected jsonb; v_existing jsonb;
  v_matches bigint; v_inserted jsonb:='{}'; v_had_application boolean; v_verified integer:=0;
  v_total numeric; v_paid numeric; v_totals record; v_grand_total numeric:=0; v_grand_paid numeric:=0;
BEGIN
  SELECT manifest INTO STRICT v_manifest FROM hope_reference.batches WHERE source_sha256=v_sha AND format_version=2;
  SELECT jsonb_object_agg(source_table,n) INTO v_actual_counts FROM (
    SELECT data->>'sourceTable' AS source_table,count(*) AS n FROM hope_reference.rows
    WHERE source_sha256=v_sha AND format_version=2 GROUP BY data->>'sourceTable'
  ) counts;
  IF v_manifest->>'sourceSha256' IS DISTINCT FROM v_sha
     OR v_manifest->>'payloadSha256' IS DISTINCT FROM v_payload
     OR v_manifest->>'mode' IS DISTINCT FROM 'canonical-import-plan'
     OR v_manifest->>'readyForApplication' IS DISTINCT FROM 'true'
     OR v_manifest->>'sourceBytes' IS DISTINCT FROM '77620'
     OR v_manifest->'counts' IS DISTINCT FROM v_counts OR v_actual_counts IS DISTINCT FROM v_counts
     OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_manifest->'issues') x WHERE x->>'severity'='blocker')
     OR (SELECT count(*) FROM hope_reference.rows WHERE source_sha256=v_sha AND format_version=2)<>928
     OR EXISTS(SELECT 1 FROM hope_reference.rows WHERE source_sha256=v_sha AND format_version=2
       AND (serialized IS NULL OR serialized::jsonb IS DISTINCT FROM data OR (data->>'ordinal')::integer<>ordinal))
     OR (SELECT encode(sha256(convert_to(string_agg(serialized,E'\n' ORDER BY ordinal),'UTF8')),'hex')
         FROM hope_reference.rows WHERE source_sha256=v_sha AND format_version=2) IS DISTINCT FROM v_payload THEN
    RAISE EXCEPTION 'Source hash/counts/payload/provenance differ from the approved authoritative reference.' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_existing_application FROM hope_reference.applications WHERE source_sha256=v_sha AND format_version=2;
  v_had_application:=FOUND;
  IF v_had_application AND (v_existing_application.payload_sha256<>v_payload OR v_existing_application.audit_id<>v_audit_id) THEN
    RAISE EXCEPTION 'Previous application receipt conflicts with this batch.' USING ERRCODE='23514';
  END IF;

  FOR v_trigger IN SELECT * FROM pg_temp.hope_reference_trigger_modes WHERE mode<>'D' ORDER BY table_name,trigger_name LOOP
    EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER %I',v_trigger.table_name,v_trigger.trigger_name);
  END LOOP;
  -- Dependency order is independent of the source file's original INSERT order.
  FOREACH v_table IN ARRAY ARRAY['employee','department','job','customer','product','pricehist','jobhistory','sale','sale_detail','sale_payment'] LOOP
    v_inserted:=v_inserted||jsonb_build_object(v_table,0);
    v_keys:=CASE v_table WHEN 'employee' THEN ARRAY['empno'] WHEN 'department' THEN ARRAY['deptcode']
      WHEN 'job' THEN ARRAY['jobcode'] WHEN 'customer' THEN ARRAY['custno'] WHEN 'product' THEN ARRAY['prodcode']
      WHEN 'pricehist' THEN ARRAY['effdate','prodcode'] WHEN 'jobhistory' THEN ARRAY['empno','jobcode','effdate']
      WHEN 'sale' THEN ARRAY['saleno'] WHEN 'sale_detail' THEN ARRAY['saleno','prodcode'] ELSE ARRAY['receipt_no'] END;
    FOR v_row IN SELECT ordinal,data FROM hope_reference.rows
      WHERE source_sha256=v_sha AND format_version=2 AND data->>'targetTable'=v_table ORDER BY ordinal LOOP
      -- Cast through the actual canonical record type before equality. Decimal
      -- spellings such as 1000 and 1000.00 denote the same stored numeric fact.
      SELECT array_agg(k ORDER BY k) INTO v_fields FROM jsonb_object_keys(v_row.data->'targetData') AS fields(k);
      EXECUTE format('SELECT to_jsonb(x) FROM jsonb_populate_record(NULL::public.%I,$1) x',v_table)
        INTO v_typed USING v_row.data->'targetData';
      SELECT jsonb_object_agg(k,v_typed->k) INTO v_expected FROM unnest(v_fields) AS fields(k);
      SELECT string_agg(format('to_jsonb(t)->%L=$1->%L',k,k),' AND ') INTO v_match FROM unnest(v_keys) AS identity(k);
      v_match:='('||v_match||')';
      IF 'id'=ANY(v_fields) THEN v_match:=v_match||' OR t.id=($1->>''id'')::uuid'; END IF;
      IF v_table='sale_payment' THEN v_match:=v_match||' OR t.request_id=($1->>''request_id'')::uuid'; END IF;
      EXECUTE format('SELECT count(*),(jsonb_agg(to_jsonb(t)))->0 FROM public.%I t WHERE %s',v_table,v_match)
        INTO v_matches,v_existing USING v_typed;
      IF v_matches>1 THEN
        RAISE EXCEPTION 'Natural/technical identity collision in % at source ordinal %.',v_table,v_row.ordinal USING ERRCODE='23505';
      ELSIF v_matches=1 THEN
        SELECT jsonb_object_agg(k,v_existing->k) INTO v_existing FROM unnest(v_fields) AS fields(k);
        IF v_existing IS DISTINCT FROM v_expected THEN
          RAISE EXCEPTION 'Existing canonical row differs in % at source ordinal %; no overwrite allowed.',v_table,v_row.ordinal USING ERRCODE='23514';
        END IF;
      ELSE
        IF v_had_application THEN
          RAISE EXCEPTION 'Previously imported row is missing in % at source ordinal %; replay must not repair drift.',v_table,v_row.ordinal USING ERRCODE='23514';
        END IF;
        SELECT string_agg(format('%I',k),',') INTO v_columns FROM unnest(v_fields) AS fields(k);
        EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I,$1)',v_table,v_columns,v_columns,v_table)
          USING v_row.data->'targetData';
        v_inserted:=jsonb_set(v_inserted,ARRAY[v_table],to_jsonb((v_inserted->>v_table)::integer+1));
        EXECUTE format('SELECT count(*),(jsonb_agg(to_jsonb(t)))->0 FROM public.%I t WHERE %s',v_table,v_match)
          INTO v_matches,v_existing USING v_typed;
        SELECT jsonb_object_agg(k,v_existing->k) INTO v_existing FROM unnest(v_fields) AS fields(k);
        IF v_matches<>1 OR v_existing IS DISTINCT FROM v_expected THEN
          RAISE EXCEPTION 'A trigger changed imported facts in % at source ordinal %.',v_table,v_row.ordinal USING ERRCODE='23514';
        END IF;
      END IF;
      v_verified:=v_verified+1;
    END LOOP;
  END LOOP;
  IF v_verified<>928 THEN
    RAISE EXCEPTION 'Canonical routing omitted source records: verified % of 928.',v_verified USING ERRCODE='23514';
  END IF;

  -- Restore every original O/D/R/A trigger mode, including pre-disabled ones.
  FOR v_trigger IN SELECT * FROM pg_temp.hope_reference_trigger_modes ORDER BY table_name,trigger_name LOOP
    EXECUTE format('ALTER TABLE public.%I %s TRIGGER %I',v_trigger.table_name,
      CASE v_trigger.mode WHEN 'D' THEN 'DISABLE' WHEN 'A' THEN 'ENABLE ALWAYS' WHEN 'R' THEN 'ENABLE REPLICA' ELSE 'ENABLE' END,
      v_trigger.trigger_name);
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_temp.hope_reference_trigger_modes saved
      LEFT JOIN pg_class c ON c.relname=saved.table_name AND c.relnamespace='public'::regnamespace
      LEFT JOIN pg_trigger t ON t.tgrelid=c.oid AND t.tgname=saved.trigger_name
      WHERE t.tgenabled IS DISTINCT FROM saved.mode) THEN
    RAISE EXCEPTION 'Original business trigger mode was not restored.' USING ERRCODE='23514';
  END IF;

  FOR v_row IN SELECT data->'targetData'->>'saleno' AS saleno FROM hope_reference.rows
    WHERE source_sha256=v_sha AND format_version=2 AND data->>'sourceTable'='sales' LOOP
    SELECT coalesce(sum((data->'evidence'->>'lineTotal')::numeric),0) INTO v_total FROM hope_reference.rows
      WHERE source_sha256=v_sha AND format_version=2 AND data->>'sourceTable'='salesdetail' AND data->'targetData'->>'saleno'=v_row.saleno;
    SELECT coalesce(sum((data->'targetData'->>'amount')::numeric),0) INTO v_paid FROM hope_reference.rows
      WHERE source_sha256=v_sha AND format_version=2 AND data->>'sourceTable'='payment' AND data->'targetData'->>'saleno'=v_row.saleno;
    SELECT * INTO STRICT v_totals FROM public.erp_sale_totals(v_row.saleno);
    IF ROW(v_totals.total,v_totals.paid,v_totals.balance) IS DISTINCT FROM ROW(v_total,v_paid,v_total-v_paid) THEN
      RAISE EXCEPTION 'Canonical totals do not reconcile for %.',v_row.saleno USING ERRCODE='23514';
    END IF;
    v_grand_total:=v_grand_total+v_total; v_grand_paid:=v_grand_paid+v_paid;
  END LOOP;
  IF v_grand_total<>688935.47 OR v_grand_paid<>665326.58
     OR (SELECT balance FROM public.erp_sale_totals('TR000093'))<>-1000.00 THEN
    RAISE EXCEPTION 'Authoritative revenue/payments/credit balance changed.' USING ERRCODE='23514';
  END IF;

  -- Prove the normal entry paths reject the reserved value even in this owner
  -- session. These expected errors roll back their own subtransactions.
  BEGIN
    PERFORM public.save_employee_history('00001',NULL,
      '{"jobCode":"PR1","departmentCode":"IT","effectiveDate":"2010-05-11","salary":"48000","action":"legacy"}'::jsonb);
    RAISE EXCEPTION 'Normal history RPC accepted a new legacy action.';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.erp_record_sale_payment('TR000042',
      '{"paymentDate":"2020-10-25","amount":"0.01","method":"legacy","requestId":"8a76d7b2-f131-4c21-8b14-4f8e080a5c14"}'::jsonb);
    RAISE EXCEPTION 'Normal payment RPC accepted a new legacy method.';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  IF NOT v_had_application THEN
    -- One present-day import event. NULL historical metadata remains NULL in
    -- canonical rows and restricted source provenance; no synthetic past actor.
    INSERT INTO public.audit_log(id,entity_type,entity_id,action,actor_id,details,created_at)
    VALUES(v_audit_id,'reference_import',v_sha,'import',auth.uid(),jsonb_build_object(
      'classification','legacy_reference_import','source_sha256',v_sha,'payload_sha256',v_payload,
      'format_version',2,'source_counts',v_counts,'inserted_counts',v_inserted,
      'legacy_meaning','unspecified in source','source_actor',NULL,'source_timestamp',NULL,
      'import_database_role',session_user,'source_anomalies',v_manifest->'issueCounts',
      'total','688935.47','paid','665326.58','balance','23608.89'),clock_timestamp());
    INSERT INTO hope_reference.applications(source_sha256,format_version,payload_sha256,actor_id,applied_at,inserted_counts,audit_id)
    SELECT v_sha,2,v_payload,auth.uid(),created_at,v_inserted,v_audit_id FROM public.audit_log WHERE id=v_audit_id;
  ELSE
    IF NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=v_audit_id AND entity_type='reference_import' AND entity_id=v_sha
      AND action='import' AND actor_id=v_existing_application.actor_id AND created_at=v_existing_application.applied_at
      AND details->>'classification'='legacy_reference_import' AND details->>'payload_sha256'=v_payload
      AND details->'source_counts'=v_counts AND details->'inserted_counts'=v_existing_application.inserted_counts) THEN
      RAISE EXCEPTION 'Original import audit receipt is unavailable or changed.' USING ERRCODE='23514';
    END IF;
  END IF;
  RAISE NOTICE 'Canonical reference verified: 928 rows, 124 sales, 313 details, 165 payments. Revenue 688935.47, paid 665326.58, balance 23608.89. Replay=%',v_had_application;
END $import$;
COMMIT;
