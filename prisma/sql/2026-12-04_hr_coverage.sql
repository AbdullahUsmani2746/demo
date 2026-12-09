-- What HR covers for an employee: salary & payroll, attendance, leave,
-- advances & loans (lib/hr/coverage.js). Used only while Settings → Features
-- "hr.employeeCoverage" is on (default off = every employee fully covered).
--
--   "Employement_type".hr_*  NOT NULL DEFAULT true  — the type's default
--                                                     (Setup → Employee Type)
--   "Employee".hr_*          NULL                   — one person's exception
--                                                     (NULL = as the type)
--
-- Additive and re-runnable. Every existing type starts fully covered; which
-- types are not (e.g. non-salaried people) is set by each company on
-- Setup → Employee Type — no type is named here. Nothing recorded before
-- (attendance, shifts …) is touched.

ALTER TABLE "Employement_type" ADD COLUMN IF NOT EXISTS hr_payroll    BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Employement_type" ADD COLUMN IF NOT EXISTS hr_attendance BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Employement_type" ADD COLUMN IF NOT EXISTS hr_leave      BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Employement_type" ADD COLUMN IF NOT EXISTS hr_loans      BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS hr_payroll    BOOLEAN;
ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS hr_attendance BOOLEAN;
ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS hr_leave      BOOLEAN;
ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS hr_loans      BOOLEAN;
