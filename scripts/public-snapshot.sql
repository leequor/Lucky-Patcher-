-- Only SELECTs and transaction-local settings. Never run a restore against hosted DBs.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '45s';
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog;
SET LOCAL timezone = 'UTC';
SET LOCAL datestyle = 'ISO, YMD';
SET LOCAL intervalstyle = 'postgres';
SET LOCAL extra_float_digits = 3;
WITH
rels AS MATERIALIZED (
  SELECT c.* FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
),
funcs AS MATERIALIZED (
  SELECT p.* FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
),
types AS MATERIALIZED (
  SELECT t.* FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
  WHERE n.nspname='public' AND t.typrelid=0 AND t.typelem=0
),
data_rows AS MATERIALIZED (
  /*TABLE_DATA*/
),
sequence_states AS MATERIALIZED (
  /*SEQUENCE_STATE*/
),
columns AS MATERIALIZED (
  SELECT a.attrelid,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod) AS type,
    a.attnotnull,a.attidentity,a.attgenerated,a.attstorage,a.attcompression,a.attstattarget,
    a.attcollation::regcollation::text AS collation,pg_get_expr(d.adbin,d.adrelid) AS default_expr,
    format('%I %s%s%s%s',a.attname,format_type(a.atttypid,a.atttypmod),
      CASE WHEN a.attcollation<>t.typcollation THEN ' COLLATE '||a.attcollation::regcollation::text ELSE '' END,
      CASE WHEN d.oid IS NOT NULL THEN ' DEFAULT '||pg_get_expr(d.adbin,d.adrelid) ELSE '' END,
      CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END) AS ddl
  FROM pg_attribute a JOIN rels c ON c.oid=a.attrelid AND c.relkind='r'
  JOIN pg_type t ON t.oid=a.atttypid LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
  WHERE a.attnum>0 AND NOT a.attisdropped
),
acl_objects AS MATERIALIZED (
  SELECT 'SCHEMA public' AS target,n.nspowner AS owner,n.nspacl AS raw_acl,
    coalesce(n.nspacl,acldefault('n',n.nspowner)) AS acl FROM pg_namespace n WHERE n.nspname='public'
  UNION ALL SELECT format('%s public.%I',CASE WHEN c.relkind='S' THEN 'SEQUENCE' ELSE 'TABLE' END,c.relname),
    c.relowner,c.relacl,coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 's'::"char" ELSE 'r'::"char" END,c.relowner))
    FROM rels c WHERE c.relkind IN ('r','S','v','m','p','f')
  UNION ALL SELECT format('%s public.%I(%s)',CASE WHEN p.prokind='p' THEN 'PROCEDURE' ELSE 'FUNCTION' END,p.proname,pg_get_function_identity_arguments(p.oid)),
    p.proowner,p.proacl,coalesce(p.proacl,acldefault('f',p.proowner)) FROM funcs p WHERE p.prokind IN ('f','p')
  UNION ALL SELECT format('TYPE public.%I',t.typname),t.typowner,t.typacl,coalesce(t.typacl,acldefault('T',t.typowner)) FROM types t
),
acl_entries AS MATERIALIZED (
  SELECT o.target,pg_get_userbyid(a.grantor) AS grantor,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
    a.privilege_type AS privilege,a.is_grantable AS grantable
  FROM acl_objects o CROSS JOIN LATERAL aclexplode(o.acl) a
),
snapshot AS (
SELECT jsonb_build_object(
  'format','patchwork-public-v1','captured_at',clock_timestamp()::text,
  'server_version',current_setting('server_version'),'database',current_database(),'role',current_user,
  'read_only',current_setting('transaction_read_only'),'isolation',current_setting('transaction_isolation'),
  'mvcc_snapshot',pg_current_snapshot()::text,
  'settings',jsonb_build_object('timezone',current_setting('timezone'),'datestyle',current_setting('datestyle'),
    'intervalstyle',current_setting('intervalstyle'),'extra_float_digits',current_setting('extra_float_digits')),
  'sequence_consistency','Sequence last_value/is_called are not MVCC; concurrent nextval/cache reservations are not frozen.',
  'enums',coalesce((SELECT jsonb_agg(jsonb_build_object('name',t.typname,'owner',pg_get_userbyid(t.typowner),
    'labels',(SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid),
    'ddl',format('CREATE TYPE public.%I AS ENUM (%s);',t.typname,
      (SELECT string_agg(quote_literal(e.enumlabel),', ' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid))) ORDER BY t.typname)
    FROM types t WHERE t.typtype='e'),'[]'::jsonb),
  'types',coalesce((SELECT jsonb_agg(jsonb_build_object('name',typname,'kind',typtype,'definition',to_jsonb(t)) ORDER BY typname) FROM types t),'[]'::jsonb),
  'tables',coalesce((SELECT jsonb_agg(jsonb_build_object('name',c.relname,'owner',pg_get_userbyid(c.relowner),
    'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'persistence',c.relpersistence,'replica_identity',c.relreplident,
    'options',c.reloptions,'catalog',to_jsonb(c),
    'columns',(SELECT jsonb_agg(to_jsonb(a)-'attrelid' ORDER BY a.attnum) FROM columns a WHERE a.attrelid=c.oid),
    'ddl',format('CREATE %sTABLE public.%I (%s)%s;',CASE WHEN c.relpersistence='u' THEN 'UNLOGGED ' ELSE '' END,c.relname,
      (SELECT string_agg(a.ddl,', ' ORDER BY a.attnum) FROM columns a WHERE a.attrelid=c.oid),
      CASE WHEN c.reloptions IS NOT NULL THEN ' WITH ('||array_to_string(c.reloptions,', ')||')' ELSE '' END),
    'count',d.count,'md5',d.md5,'rows',d.rows) ORDER BY c.relname)
    FROM rels c LEFT JOIN data_rows d ON d.name=c.relname WHERE c.relkind='r'),'[]'::jsonb),
  'sequences',coalesce((SELECT jsonb_agg(jsonb_build_object('name',c.relname,'owner',pg_get_userbyid(c.relowner),
    'catalog',to_jsonb(s),'last_value',x.last_value,'is_called',x.is_called,
    'ddl',format('CREATE SEQUENCE public.%I AS %s INCREMENT BY %s MINVALUE %s MAXVALUE %s START WITH %s CACHE %s %s;',
      c.relname,format_type(s.seqtypid,NULL),s.seqincrement,s.seqmin,s.seqmax,s.seqstart,s.seqcache,CASE WHEN s.seqcycle THEN 'CYCLE' ELSE 'NO CYCLE' END),
    'owned_by',(SELECT format('ALTER SEQUENCE public.%I OWNED BY public.%I.%I;',c.relname,r.relname,a.attname)
      FROM pg_depend dep JOIN rels r ON r.oid=dep.refobjid JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum=dep.refobjsubid
      WHERE dep.classid='pg_class'::regclass AND dep.objid=c.oid AND dep.deptype='a')) ORDER BY c.relname)
    FROM rels c JOIN pg_sequence s ON s.seqrelid=c.oid
    LEFT JOIN sequence_states x ON x.name=c.relname WHERE c.relkind='S'),'[]'::jsonb),
  'constraints',coalesce((SELECT jsonb_agg(jsonb_build_object('table',c.relname,'name',k.conname,'kind',k.contype,
    'definition',pg_get_constraintdef(k.oid),'catalog',to_jsonb(k),
    'ddl',format('ALTER TABLE public.%I ADD CONSTRAINT %I %s;',c.relname,k.conname,pg_get_constraintdef(k.oid))) ORDER BY c.relname,k.conname)
    FROM pg_constraint k JOIN rels c ON c.oid=k.conrelid WHERE k.contype<>'n'),'[]'::jsonb),
  'indexes',coalesce((SELECT jsonb_agg(jsonb_build_object('name',i.relname,'table',c.relname,'definition',pg_get_indexdef(i.oid),
    'catalog',to_jsonb(x),'constraint_owned',EXISTS(SELECT 1 FROM pg_constraint k WHERE k.conindid=i.oid),
    'ddl',pg_get_indexdef(i.oid)||';') ORDER BY i.relname) FROM rels i JOIN pg_index x ON x.indexrelid=i.oid JOIN rels c ON c.oid=x.indrelid),'[]'::jsonb),
  'routines',coalesce((SELECT jsonb_agg(jsonb_build_object('name',p.proname,'identity',pg_get_function_identity_arguments(p.oid),
    'owner',pg_get_userbyid(p.proowner),'kind',p.prokind,'catalog',to_jsonb(p),'ddl',pg_get_functiondef(p.oid)) ORDER BY p.proname,p.oid)
    FROM funcs p WHERE p.prokind IN ('f','p')),'[]'::jsonb),
  'triggers',coalesce((SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'table',c.relname,'name',t.tgname,
    'enabled',t.tgenabled,'catalog',to_jsonb(t),'ddl',pg_get_triggerdef(t.oid)||';') ORDER BY n.nspname,c.relname,t.tgname)
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE NOT t.tgisinternal AND (n.nspname='public' OR t.tgfoid IN (SELECT oid FROM funcs))),'[]'::jsonb),
  'policies',coalesce((SELECT jsonb_agg(jsonb_build_object('table',c.relname,'name',p.polname,'catalog',to_jsonb(p),
    'ddl',format('CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s;',p.polname,c.relname,
      CASE WHEN p.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END,
      CASE p.polcmd WHEN '*' THEN 'ALL' WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' END,
      (SELECT string_agg(CASE WHEN r=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(r)) END,', ' ORDER BY r) FROM unnest(p.polroles) r),
      CASE WHEN p.polqual IS NULL THEN '' ELSE ' USING ('||pg_get_expr(p.polqual,p.polrelid)||')' END,
      CASE WHEN p.polwithcheck IS NULL THEN '' ELSE ' WITH CHECK ('||pg_get_expr(p.polwithcheck,p.polrelid)||')' END)) ORDER BY c.relname,p.polname)
    FROM pg_policy p JOIN rels c ON c.oid=p.polrelid),'[]'::jsonb),
  'acl_objects',(SELECT jsonb_agg(jsonb_build_object('target',target,'owner',pg_get_userbyid(owner),'raw_acl',raw_acl) ORDER BY target) FROM acl_objects),
  'acl_entries',(SELECT jsonb_agg(to_jsonb(a) ORDER BY target,grantor,grantee,privilege,grantable) FROM acl_entries a),
  'column_grants',coalesce((SELECT jsonb_agg(jsonb_build_object('table',c.relname,'column',a.attname,'acl',a.attacl) ORDER BY c.relname,a.attnum)
    FROM pg_attribute a JOIN rels c ON c.oid=a.attrelid WHERE a.attnum>0 AND a.attacl IS NOT NULL),'[]'::jsonb),
  'default_privileges',coalesce((SELECT jsonb_agg(jsonb_build_object('owner',pg_get_userbyid(d.defaclrole),
    'schema',n.nspname,'kind',d.defaclobjtype,'acl',d.defaclacl,
    'entries',(SELECT jsonb_agg(jsonb_build_object('grantor',pg_get_userbyid(a.grantor),'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY a.grantor,a.grantee,a.privilege_type) FROM aclexplode(d.defaclacl) a)) ORDER BY d.defaclrole,d.defaclnamespace,d.defaclobjtype)
    FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE d.defaclnamespace=0 OR n.nspname='public'),'[]'::jsonb),
  'extensions',(SELECT jsonb_agg(jsonb_build_object('name',e.extname,'version',e.extversion,'schema',n.nspname) ORDER BY e.extname) FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace),
  'comments',coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY d.classoid,d.objoid,d.objsubid) FROM pg_description d
    WHERE (d.classoid='pg_class'::regclass AND d.objoid IN (SELECT oid FROM rels))
      OR (d.classoid='pg_proc'::regclass AND d.objoid IN (SELECT oid FROM funcs))
      OR (d.classoid='pg_type'::regclass AND d.objoid IN (SELECT oid FROM types))),'[]'::jsonb),
  'unsupported',coalesce((SELECT jsonb_agg(issue ORDER BY issue) FROM (
    SELECT 'relation kind: '||relname||'/'||relkind::text AS issue FROM rels WHERE relkind NOT IN ('r','S','i')
    UNION ALL SELECT 'type kind: '||typname||'/'||typtype::text FROM types WHERE typtype<>'e'
    UNION ALL SELECT 'standalone composite type: '||t.typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      LEFT JOIN rels c ON c.oid=t.typrelid WHERE n.nspname='public' AND t.typtype='c' AND c.relkind IS DISTINCT FROM 'r'
    UNION ALL SELECT 'identity/generated: '||c.relname||'.'||a.attname FROM pg_attribute a JOIN rels c ON c.oid=a.attrelid WHERE a.attidentity<>'' OR a.attgenerated<>''
    UNION ALL SELECT 'external column type: '||c.relname||'.'||a.attname FROM pg_attribute a JOIN rels c ON c.oid=a.attrelid
      JOIN pg_type t ON t.oid=a.atttypid JOIN pg_namespace tn ON tn.oid=t.typnamespace
      WHERE c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped AND tn.nspname NOT IN ('pg_catalog','public')
    UNION ALL SELECT 'inheritance: '||c.relname FROM pg_inherits i JOIN rels c ON c.oid=i.inhrelid
    UNION ALL SELECT 'external foreign key: '||c.relname||'.'||k.conname FROM pg_constraint k JOIN rels c ON c.oid=k.conrelid
      JOIN pg_class f ON f.oid=k.confrelid JOIN pg_namespace fn ON fn.oid=f.relnamespace
      WHERE k.contype='f' AND fn.nspname<>'public' AND NOT (fn.nspname='auth' AND f.relname='users')
    UNION ALL SELECT 'routine kind: '||proname FROM funcs WHERE prokind NOT IN ('f','p')
    UNION ALL SELECT 'routine language: '||p.proname||'/'||l.lanname FROM funcs p JOIN pg_language l ON l.oid=p.prolang WHERE l.lanname NOT IN ('sql','plpgsql')
    UNION ALL SELECT 'invalid index: '||c.relname FROM pg_index i JOIN rels c ON c.oid=i.indexrelid WHERE NOT i.indisvalid OR NOT i.indisready
    UNION ALL SELECT 'column grants: '||c.relname||'.'||a.attname FROM pg_attribute a JOIN rels c ON c.oid=a.attrelid WHERE a.attacl IS NOT NULL
    UNION ALL SELECT 'non-default replica identity: '||relname FROM rels WHERE relkind='r' AND relreplident<>'d'
  ) u),'[]'::jsonb)
) AS payload
)
SELECT payload::text AS snapshot_text FROM snapshot;
COMMIT;
