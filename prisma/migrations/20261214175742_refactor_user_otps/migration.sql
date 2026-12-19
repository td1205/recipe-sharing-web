/*
  Warnings:

  - You are about to drop the column `OTPExpiredAt` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `OTPIsUsed` on the `users` table. All the data in the column will be lost.
  - You are about to drop the column `otp` on the `users` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE `shopping_list_items` DROP FOREIGN KEY `shopping_list_items_ingredient_fk`;

-- DropForeignKey
ALTER TABLE `shopping_list_items` DROP FOREIGN KEY `shopping_list_items_recipe_fk`;

-- DropForeignKey
ALTER TABLE `shopping_list_items` DROP FOREIGN KEY `shopping_list_items_user_fk`;

-- AlterTable
ALTER TABLE `users` DROP COLUMN `OTPExpiredAt`,
    DROP COLUMN `OTPIsUsed`,
    DROP COLUMN `otp`;

-- CreateTable
CREATE TABLE `user_otps` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `purpose` ENUM('email_verification', 'password_reset') NOT NULL,
    `code_hash` VARCHAR(255) NOT NULL,
    `attempts` TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `user_otps_user_id_purpose_expires_at_idx`(`user_id`, `purpose`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_otps` ADD CONSTRAINT `user_otps_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shopping_list_items` ADD CONSTRAINT `shopping_list_items_user_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shopping_list_items` ADD CONSTRAINT `shopping_list_items_recipe_fk` FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shopping_list_items` ADD CONSTRAINT `shopping_list_items_ingredient_fk` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
