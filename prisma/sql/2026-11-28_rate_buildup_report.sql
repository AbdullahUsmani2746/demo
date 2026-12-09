-- =====================================================================
-- Rate Build-up report (/accounting/reports/rateBuildup) — how each item's
-- rate in Stock Activity With Rate comes about (lib/reports/rateBuildup.js).
-- Re-runnable. No new tables.
--   · its permission report.rateBuildup.view (the code
--     scripts/seed-permissions.mjs derives from REPORT_CONFIG), in the same
--     module as Stock Activity With Rate's;
--   · granted to every role / user that holds report.stockActivityWithRate.view
--     (same allow and constraints). Super Admin bypasses the check;
--   · menu item under COSTING REPORTS, right after STOCK ACTIVITY WITH RATE,
--     given to every employee who has Stock Activity With Rate in their menus.
-- Apply after 2026-11-27_costing_reports_menu.sql (the COSTING REPORTS menu).
-- =====================================================================
BEGIN;

INSERT INTO "Permission" (code, module, label, sort)
SELECT 'report.rateBuildup.view', p.module, 'View Rate Build-up report', p.sort
  FROM "Permission" p
 WHERE p.code = 'report.stockActivityWithRate.view'
ON CONFLICT (code) DO NOTHING;

INSERT INTO "PermissionGrant" ("permissionId", "role", "allow", "constraints", "createdAt", "updatedAt")
SELECT np.id, g."role", g.allow, g.constraints, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM "PermissionGrant" g
  JOIN "Permission" op ON op.id = g."permissionId" AND op.code = 'report.stockActivityWithRate.view'
  JOIN "Permission" np ON np.code = 'report.rateBuildup.view'
 WHERE g."role" IS NOT NULL AND g."userId" IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO "PermissionGrant" ("permissionId", "userId", "allow", "constraints", "createdAt", "updatedAt")
SELECT np.id, g."userId", g.allow, g.constraints, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM "PermissionGrant" g
  JOIN "Permission" op ON op.id = g."permissionId" AND op.code = 'report.stockActivityWithRate.view'
  JOIN "Permission" np ON np.code = 'report.rateBuildup.view'
 WHERE g."userId" IS NOT NULL
ON CONFLICT DO NOTHING;

-- Menu: COSTING REPORTS, next to STOCK ACTIVITY WITH RATE (same order_no;
-- the newer id sorts it right after).
INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'RATE BUILD-UP', '/accounting/reports/rateBuildup', m.parent_id, m.order_no, 'Calculator', true
  FROM "menus" m
  JOIN "menus" p ON p.id = m.parent_id AND p.parent_id IS NULL AND p.title = 'COSTING REPORTS'
 WHERE m.url = '/accounting/reports/stockActivityWithRate'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/accounting/reports/rateBuildup')
 LIMIT 1;

INSERT INTO employee_menu (employee_id, menu_id)
SELECT DISTINCT em.employee_id, nm.id
  FROM employee_menu em
  JOIN "menus" om ON om.id = em.menu_id AND om.url = '/accounting/reports/stockActivityWithRate'
  JOIN "menus" nm ON nm.url = '/accounting/reports/rateBuildup'
ON CONFLICT DO NOTHING;

COMMIT;
