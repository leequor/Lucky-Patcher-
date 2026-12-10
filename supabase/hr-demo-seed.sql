
-- ============================================================
-- S3-DBA-05: HR demo employee data
-- Safe to run repeatedly.
-- ============================================================

BEGIN;

INSERT INTO public.employee (
    empno,
    lastname,
    firstname,
    gender,
    birthdate,
    hiredate,
    sepdate,
    is_deleted
)
VALUES
    ('E9001', 'Santos', 'Maria', 'F',
     '1995-04-12', '2022-01-10', NULL, false),

    ('E9002', 'Reyes', 'Daniel', 'M',
     '1992-08-25', '2021-06-15', NULL, false),

    ('E9003', 'Cruz', 'Angela', 'F',
     '1998-11-03', '2023-03-01', NULL, false),

    ('E9004', 'Garcia', 'Miguel', 'M',
     '1990-02-17', '2020-09-21', NULL, false),

    ('E9005', 'Ramos', 'Sofia', 'F',
     '1996-07-30', '2022-11-07', '2025-05-30', false)

ON CONFLICT (empno) DO NOTHING;

COMMIT;

-- ============================================================
-- Expected result:
-- 5 HR demo employees (E9001-E9005)
-- ============================================================
