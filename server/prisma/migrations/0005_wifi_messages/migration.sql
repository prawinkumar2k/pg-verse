-- AlterTable
ALTER TABLE `Property` ADD COLUMN `wifiName` VARCHAR(191) NOT NULL DEFAULT '',
    ADD COLUMN `wifiPassword` VARCHAR(191) NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE `Message` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `organizationId` INTEGER NOT NULL,
    `propertyId` INTEGER NOT NULL,
    `tenantId` INTEGER NOT NULL,
    `senderId` INTEGER NOT NULL,
    `senderName` VARCHAR(191) NOT NULL,
    `senderRole` VARCHAR(191) NOT NULL,
    `body` VARCHAR(2000) NOT NULL,
    `readAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Message_organizationId_idx`(`organizationId`),
    INDEX `Message_tenantId_idx`(`tenantId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

