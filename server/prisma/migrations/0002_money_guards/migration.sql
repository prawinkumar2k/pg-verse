-- One open stay per bed. A bug in the app cannot get past this.
ALTER TABLE `tenant_allocations`
  ADD COLUMN `open_bed_id` INT GENERATED ALWAYS AS (IF(`endedAt` IS NULL, `bedId`, NULL)) VIRTUAL,
  ADD UNIQUE KEY `uq_one_open_stay_per_bed` (`open_bed_id`);

-- One live UTR per organization. Rejected proofs can be sent again.
ALTER TABLE `payment_proofs`
  ADD COLUMN `live_utr` VARCHAR(40) GENERATED ALWAYS AS (IF(`status` IN ('draft','rejected'), NULL, UPPER(`utr`))) VIRTUAL,
  ADD UNIQUE KEY `uq_utr_once` (`organizationId`, `live_utr`),
  ADD CONSTRAINT `chk_proof_amount` CHECK (`amount` > 0);
