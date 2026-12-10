-- Disposable local PostgreSQL/PGlite only; synthetic identities and all writes roll back.
BEGIN;
DO $$ BEGIN
  ASSERT current_setting('erp.test_runtime',true) = 'in-memory-pglite'
    OR (current_setting('erp.test_runtime',true) = 'local-mail-fixture'
      AND current_setting('server_version_num') = '170012'
      AND host(inet_server_addr()) = '127.0.0.1'
      AND replace(current_setting('data_directory'),E'\\','/') LIKE '%/hope-erp-reference-final/db-final-mail-%/data'),
    'This fixture requires an explicitly disposable local database';
END $$;
INSERT INTO auth.users(id,email,encrypted_password,raw_user_meta_data)
  SELECT ('f0800000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
    'setup-delivery-'||n||'@example.invalid','synthetic-initial-hash','{"name":"Setup delivery fixture"}'
  FROM generate_series(1,12) n;
ALTER TABLE public.users DISABLE TRIGGER erp_guard_identity_update;
UPDATE public.users SET role=CASE WHEN id::text LIKE '%000000000001' OR id::text LIKE '%000000000002' THEN 'superadmin'
    WHEN id::text LIKE '%000000000003' THEN 'admin' ELSE 'user' END,
  account_status=CASE WHEN id::text < 'f0800000-0000-4000-8000-000000000005' THEN 'active' ELSE 'pending' END,
  password_setup_required=id::text >= 'f0800000-0000-4000-8000-000000000005',
  approved_at=now()-interval '1 minute',approved_by='f0800000-0000-4000-8000-000000000001'
  WHERE id::text LIKE 'f0800000-0000-4000-8000-%';
ALTER TABLE public.users ENABLE TRIGGER erp_guard_identity_update;
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000001',true);
-- An already emailed token predates this release; owner-only setup models it.
SELECT public.erp_issue_password_setup('f0800000-0000-4000-8000-000000000005',repeat('a',64));
SELECT set_config('erp.mail_saved',(SELECT to_jsonb(s)::text FROM public.user_password_setup s
  WHERE user_id='f0800000-0000-4000-8000-000000000005'),true);
SET LOCAL ROLE authenticated;
SELECT public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000005',repeat('b',64),'setup-delivery-5@example.invalid',0);
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_issue_password_setup('f0800000-0000-4000-8000-000000000005',repeat('f',64));
    RAISE EXCEPTION 'Authenticated caller bypassed publication';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM 1 FROM public.user_password_setup_attempts;
    RAISE EXCEPTION 'Authenticated caller read private attempts';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM public.user_password_setup_attempts WHERE false;
    RAISE EXCEPTION 'Authenticated caller deleted private attempts';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT to_jsonb(s)=current_setting('erp.mail_saved')::jsonb FROM public.user_password_setup s
    WHERE user_id='f0800000-0000-4000-8000-000000000005'), 'Reserve or failed delivery changed the usable token/progress';
END $$;
SET LOCAL ROLE authenticated;
-- An unknown provider outcome blocks any second send, even after lease expiry.
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000005',repeat('c',64),'setup-delivery-5@example.invalid',0);
    RAISE EXCEPTION 'Overlapping unresolved provider request accepted';
  EXCEPTION WHEN lock_not_available THEN NULL; END;
END $$;
-- Only a known rejected send releases its exact reservation.
SELECT public.erp_cancel_password_setup('f0800000-0000-4000-8000-000000000005',repeat('b',64));
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT to_jsonb(s)=current_setting('erp.mail_saved')::jsonb FROM public.user_password_setup s
    WHERE user_id='f0800000-0000-4000-8000-000000000005'), 'Cancellation changed the currently usable token';
END $$;
SET LOCAL ROLE authenticated;
SELECT public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000005',repeat('c',64),'setup-delivery-5@example.invalid',0);
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000005',repeat('b',64));
    RAISE EXCEPTION 'Superseded provider response published';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_cancel_password_setup('f0800000-0000-4000-8000-000000000005',repeat('c',64));
    RAISE EXCEPTION 'Another superadmin cancelled the reserved attempt';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000005',repeat('c',64));
    RAISE EXCEPTION 'Another superadmin published the reserved attempt';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000001',true);
SELECT public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000005',repeat('c',64));
RESET ROLE;
SELECT set_config('erp.mail_published',(SELECT to_jsonb(s)::text FROM public.user_password_setup s
  WHERE user_id='f0800000-0000-4000-8000-000000000005'),true);
SELECT set_config('erp.mail_audits',(SELECT count(*)::text FROM public.audit_log),true);
SET LOCAL ROLE authenticated;
-- An HTTP response loss after publication may retry without reissuing/resetting.
SELECT public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000005',repeat('c',64));
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000005','not-a-hash','setup-delivery-5@example.invalid',0);
    RAISE EXCEPTION 'Malformed token hash accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000005',repeat('d',64),'wrong@example.invalid',0);
    RAISE EXCEPTION 'Mismatched mailbox accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN
    PERFORM public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000005',repeat('d',64),'setup-delivery-5@example.invalid',99);
    RAISE EXCEPTION 'Stale access version accepted';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT to_jsonb(s)=current_setting('erp.mail_published')::jsonb FROM public.user_password_setup s
    WHERE user_id='f0800000-0000-4000-8000-000000000005'), 'Publish retry reset token/progress';
  ASSERT (SELECT count(*)::text=current_setting('erp.mail_audits') FROM public.audit_log), 'Publish retry duplicated audit';
  ASSERT (SELECT token_hash=repeat('c',64) AND password_changed_at IS NULL AND used_at IS NULL FROM public.user_password_setup
    WHERE user_id='f0800000-0000-4000-8000-000000000005'), 'Accepted publication did not replace only the current token';
  ASSERT NOT EXISTS(SELECT 1 FROM public.user_password_setup_attempts WHERE user_id='f0800000-0000-4000-8000-000000000005'), 'Consumed attempt retained';
END $$;
SET LOCAL ROLE authenticated;
SELECT public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000006',repeat('d',64),'setup-delivery-6@example.invalid',0);
SELECT public.erp_update_user('f0800000-0000-4000-8000-000000000006','{"expectedVersion":0,"name":"Version changed"}');
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000006',repeat('d',64));
    RAISE EXCEPTION 'Changed identity version published';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
SELECT public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000007',repeat('e',64),'setup-delivery-7@example.invalid',0);
RESET ROLE;
UPDATE public.user_password_setup_attempts SET expires_at=clock_timestamp()-interval '1 second'
  WHERE user_id='f0800000-0000-4000-8000-000000000007';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000007',repeat('e',64));
    RAISE EXCEPTION 'Expired attempt published';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000007',repeat('f',64),'setup-delivery-7@example.invalid',0);
    RAISE EXCEPTION 'Expired unknown outcome was replaced';
  EXCEPTION WHEN lock_not_available THEN NULL; END;
END $$;
-- Blocked or demoted actors cannot reserve or finish a prior attempt.
SELECT public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000008',repeat('f',64),'setup-delivery-8@example.invalid',0);
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000002',true);
SELECT public.erp_update_user('f0800000-0000-4000-8000-000000000001','{"expectedVersion":0,"account_status":"blocked"}');
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000008',repeat('f',64));
    RAISE EXCEPTION 'Blocked actor published';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000003',true);
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000008',repeat('f',64),'setup-delivery-8@example.invalid',0);
    RAISE EXCEPTION 'Admin reserved a setup attempt';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT NOT EXISTS(SELECT 1 FROM public.user_password_setup WHERE user_id IN
    ('f0800000-0000-4000-8000-000000000006','f0800000-0000-4000-8000-000000000007','f0800000-0000-4000-8000-000000000008')), 'Rejected publication mutated current setup';
END $$;
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
SELECT public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000009',repeat('1',64),'setup-delivery-9@example.invalid',0);
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000009',true);
DO $$ BEGIN
  ASSERT public.erp_check_password_setup(repeat('1',64))='{"valid":false,"pending":true,"passwordChanged":false}'::jsonb,
    'Early recovery click did not report pending publication';
  BEGIN
    PERFORM public.erp_complete_password_setup(repeat('1',64));
    RAISE EXCEPTION 'Unpublished token completed setup';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000002',true);
SELECT public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000009',repeat('1',64));
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000009',true);
DO $$ BEGIN
  IF (public.erp_check_password_setup(repeat('1',64))->'passwordChanged') IS DISTINCT FROM 'false'::jsonb THEN
    RAISE EXCEPTION 'Fresh nonblank Auth hash must report exact passwordChanged false';
  END IF;
END $$;
RESET ROLE;
-- Model pinned GoTrue's unconfirmed recovery verification: hash -> NULL.
UPDATE auth.users SET encrypted_password=NULL,email_confirmed_at=now()
  WHERE id='f0800000-0000-4000-8000-000000000009';
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000009',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.erp_check_password_setup(repeat('1',64))->'passwordChanged'='false'::jsonb, 'Provider hash clearing advanced setup';
  BEGIN
    PERFORM public.erp_complete_password_setup(repeat('1',64));
    RAISE EXCEPTION 'Cleared Auth password activated the account';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
UPDATE auth.users SET encrypted_password='synthetic-chosen-hash' WHERE id='f0800000-0000-4000-8000-000000000009';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.erp_check_password_setup(repeat('1',64))->'passwordChanged'='true'::jsonb, 'Chosen password installation did not advance';
  ASSERT public.erp_complete_password_setup(repeat('1',64))->>'account_status'='active','Chosen password did not complete';
  BEGIN
    PERFORM public.erp_complete_password_setup(repeat('1',64));
    RAISE EXCEPTION 'Single-use completion replayed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- Late responses cannot publish into a changed mailbox or approval generation.
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
SELECT public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000010',repeat('2',64),'setup-delivery-10@example.invalid',0);
SELECT public.erp_prepare_email_change('f0800000-0000-4000-8000-000000000010','setup-changed-10@example.invalid',0);
RESET ROLE;
UPDATE auth.users SET email='setup-changed-10@example.invalid' WHERE id='f0800000-0000-4000-8000-000000000010';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000010',repeat('2',64));
    RAISE EXCEPTION 'An old mailbox reservation published';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
SELECT public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000011',repeat('3',64),'setup-delivery-11@example.invalid',0);
SELECT public.erp_update_user('f0800000-0000-4000-8000-000000000011','{"expectedVersion":0,"account_status":"disapproved"}');
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000011',repeat('3',64));
    RAISE EXCEPTION 'Disapproved target published';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
SELECT public.erp_issue_password_setup('f0800000-0000-4000-8000-000000000012',repeat('4',64));
SET LOCAL ROLE authenticated;
SELECT public.erp_reserve_password_setup('f0800000-0000-4000-8000-000000000012',repeat('5',64),'setup-delivery-12@example.invalid',0);
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000012',true);
DO $$ BEGIN
  ASSERT (public.erp_check_password_setup(repeat('4',64))->>'valid')='true', 'In-flight resend invalidated an older published link';
END $$;
RESET ROLE;
UPDATE auth.users SET encrypted_password='synthetic-progress-during-mail' WHERE id='f0800000-0000-4000-8000-000000000012';
SELECT set_config('request.jwt.claim.sub','f0800000-0000-4000-8000-000000000002',true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.erp_publish_password_setup('f0800000-0000-4000-8000-000000000012',repeat('5',64));
    RAISE EXCEPTION 'Publication reset newer password progress';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
