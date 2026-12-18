-- Expected EV snapshotted when a claim is logged, so the ledger's realised vs
-- expected comparison does not drift as offers are re-scored.
ALTER TABLE claims ADD COLUMN expected_ev REAL;
