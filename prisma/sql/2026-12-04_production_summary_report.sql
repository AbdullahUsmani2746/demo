-- =====================================================================
-- Production Summary report (/accounting/reports/productionSummary) —
-- issued vs produced per item, process orders only
-- (lib/reports/productionSummary.js). Re-runnable. No new tables.
--   · its permission report.productionSummary.view (the code
--     scripts/seed-permissions.mjs derives from REPORT_CONFIG), in the same
--     module as Process Order Reconciliation's;
--   · granted to every role / user that holds
--     report.processOrderReconciliation.view (same allow and constraints).
--     Super Admin bypasses the check;
--   · menu item next to PROCESS ORDER RECONCILIATION (same parent), given to
--     every employee who has Process Order Reconciliation in their menus.
-- Keyed by permission code and menu url only — never by database ids.
-- =====================================================================
BEGIN;

INSERT INTO "Permission" (code, module, label, sort)
SELECT 'report.productionSummary.view', p.module, 'View Production Summary report', p.sort
  FROM "Permission" p
 WHERE p.code = 'report.processOrderReconciliation.view'
ON CONFLICT (code) DO NOTHING;

INSERT INTO "PermissionGrant" ("permissionId", "role", "allow", "constraints", "createdAt", "updatedAt")
SELECT np.id, g."role", g.allow, g.constraints, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM "PermissionGrant" g
  JOIN "Permission" op ON op.id = g."permissionId" AND op.code = 'report.processOrderReconciliation.view'
  JOIN "Permission" np ON np.code = 'report.productionSummary.view'
 WHERE g."role" IS NOT NULL AND g."userId" IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO "PermissionGrant" ("permissionId", "userId", "allow", "constraints", "createdAt", "updatedAt")
SELECT np.id, g."userId", g.allow, g.constraints, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM "PermissionGrant" g
  JOIN "Permission" op ON op.id = g."permissionId" AND op.code = 'report.processOrderReconciliation.view'
  JOIN "Permission" np ON np.code = 'report.productionSummary.view'
 WHERE g."userId" IS NOT NULL
ON CONFLICT DO NOTHING;

-- Menu: next to PROCESS ORDER RECONCILIATION (same parent and order_no; the
-- newer id sorts it right after).
INSERT INTO "menus" (title, url, parent_id, order_no, icon, is_active)
SELECT 'PRODUCTION SUMMARY', '/accounting/reports/productionSummary', m.parent_id, m.order_no, m.icon, true
  FROM "menus" m
 WHERE m.url = '/accounting/reports/processOrderReconciliation'
   AND NOT EXISTS (SELECT 1 FROM "menus" WHERE url = '/accounting/reports/productionSummary')
 LIMIT 1;

INSERT INTO employee_menu (employee_id, menu_id)
SELECT DISTINCT em.employee_id, nm.id
  FROM employee_menu em
  JOIN "menus" om ON om.id = em.menu_id AND om.url = '/accounting/reports/processOrderReconciliation'
  JOIN "menus" nm ON nm.url = '/accounting/reports/productionSummary'
ON CONFLICT DO NOTHING;

COMMIT;
