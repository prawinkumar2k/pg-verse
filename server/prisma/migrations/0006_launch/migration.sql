-- AlterTable
ALTER TABLE `User` ADD COLUMN `recoveryCodes` TEXT NULL;

-- AlterTable
ALTER TABLE `tenant_allocations` ADD COLUMN `cycle` VARCHAR(191) NOT NULL DEFAULT 'monthly';

-- AlterTable
ALTER TABLE `RentInvoice` MODIFY `period` VARCHAR(10) NOT NULL;

-- CreateTable
CREATE TABLE `Otp` (
    `phone` VARCHAR(191) NOT NULL,
    `codeHash` VARCHAR(191) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `sent` INTEGER NOT NULL DEFAULT 1,
    `windowStart` DATETIME(3) NOT NULL,
    `sentAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`phone`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

