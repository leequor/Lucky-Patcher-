-- Missing prerequisites for the historical chain, not an import of HopeDB_audit.sql.
-- Preserve existing relations/data; incompatible existing schemas must fail visibly.
CREATE SCHEMA IF NOT EXISTS extensions;

CREATE TABLE IF NOT EXISTS public.customer (
    custno VARCHAR(20) PRIMARY KEY,
    custname TEXT NOT NULL,
    address TEXT,
    payterm VARCHAR(20),
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    stamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.product (
    prodcode VARCHAR(20) PRIMARY KEY,
    description TEXT NOT NULL,
    unit VARCHAR(20) NOT NULL,
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    stamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pricehist (
    effdate DATE NOT NULL,
    prodcode VARCHAR(20) NOT NULL REFERENCES public.product(prodcode),
    unitprice NUMERIC(12, 2) NOT NULL CHECK (unitprice > 0),
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    stamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (effdate, prodcode)
);

CREATE TABLE IF NOT EXISTS public.employee (
    empno VARCHAR(20) PRIMARY KEY,
    lastname TEXT,
    firstname TEXT,
    gender CHAR(1) CHECK (gender IN ('M', 'F')),
    birthdate DATE,
    hiredate DATE,
    sepdate DATE,
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    stamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The department migration grants this view before defining it.
CREATE TABLE IF NOT EXISTS public.department (
    deptcode TEXT PRIMARY KEY,
    deptname TEXT NOT NULL,
    description TEXT,
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    stamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- CRUD uses jobtitle; the later current-job view/index reads legacy jobdesc.
-- On fresh databases both spellings refer to one stored job title.
CREATE TABLE IF NOT EXISTS public.job (
    jobcode TEXT PRIMARY KEY,
    jobtitle TEXT NOT NULL,
    jobdesc TEXT GENERATED ALWAYS AS (jobtitle) STORED,
    description TEXT,
    is_deleted BOOLEAN NOT NULL DEFAULT false,
    stamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Retained only for the old lifecycle/product-price migrations. This is not the
-- singular live catalogue; no implicit copying/merging of business records.
CREATE TABLE IF NOT EXISTS public.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    current_price NUMERIC(12, 2) CHECK (current_price >= 0)
);

ALTER TABLE public.customer ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricehist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

-- Do not replace a later employee_active view when replaying this baseline.
-- These are real active views of versioned tables, never test-harness stand-ins.
DO $$
BEGIN
    IF to_regclass('public.employee_active') IS NULL THEN
        EXECUTE 'CREATE VIEW public.employee_active WITH (security_invoker = true)
                 AS SELECT * FROM public.employee WHERE is_deleted = false';
    END IF;
    IF to_regclass('public.department_active') IS NULL THEN
        EXECUTE 'CREATE VIEW public.department_active WITH (security_invoker = true)
                 AS SELECT deptcode, deptname, description, is_deleted, stamp
                 FROM public.department WHERE is_deleted = false';
    END IF;
END;
$$;
