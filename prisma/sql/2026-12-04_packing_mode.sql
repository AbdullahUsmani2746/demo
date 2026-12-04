-- Returnable / Loan packing on GRN, GRN Return, Dispatch and Dispatch Return
-- lines (lib/packing/returnable.js).
--
--   Transactions.packing_mode  NULL        not tracked (sold / bought / not returnable)
--                              RETURNABLE  OUR packing with the party, must come back
--                              LOAN        the PARTY's packing with us, must go back
--
-- Transactions.returnable stays = (packing_mode IS NOT NULL), kept in step by
-- the voucher route, so COGS packing and Invoicing keep reading it.
--
-- Additive and re-runnable. The backfill only names what the old tick meant
-- (every line ticked Returnable becomes RETURNABLE); nothing else changes. It is
-- a one-time schema backfill in SQL, so it is not in the Audit Trail.

ALTER TABLE "Transactions" ADD COLUMN IF NOT EXISTS packing_mode VARCHAR(12);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transactions_packing_mode_check') THEN
    ALTER TABLE "Transactions"
      ADD CONSTRAINT transactions_packing_mode_check
      CHECK (packing_mode IS NULL OR packing_mode IN ('RETURNABLE', 'LOAN'));
  END IF;
END $$;

UPDATE "Transactions" t
   SET packing_mode = 'RETURNABLE'
  FROM "TRANSACTIONS_MASTER" m
 WHERE m.tran_id = t.tran_id
   AND m.tran_code IN (4, 6, 9, 10)
   AND t.returnable = true
   AND t.packing_mode IS NULL;
