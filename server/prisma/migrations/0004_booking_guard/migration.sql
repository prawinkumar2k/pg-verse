-- One live hold per bed. Expired holds are flipped to 'expired' before a new one is taken.
ALTER TABLE `Booking`
  ADD COLUMN `held_bed_id` INT GENERATED ALWAYS AS (IF(`status` = 'held', `bedId`, NULL)) VIRTUAL,
  ADD UNIQUE KEY `uq_one_hold_per_bed` (`held_bed_id`);
