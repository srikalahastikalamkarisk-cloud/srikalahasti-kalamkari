ALTER TABLE `StoreSettings`
ADD COLUMN `ourGalleryEnabled` BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE `OurGalleryItem` (
    `id` VARCHAR(191) NOT NULL,
    `mediaType` VARCHAR(20) NOT NULL DEFAULT 'image',
    `mediaUrl` TEXT NOT NULL,
    `posterImage` TEXT NULL,
    `title` VARCHAR(191) NOT NULL DEFAULT '',
    `description` TEXT NULL,
    `category` VARCHAR(100) NOT NULL DEFAULT 'Photoshoot',
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `OurGalleryItem_enabled_sortOrder_idx` (`enabled`, `sortOrder`),
    INDEX `OurGalleryItem_mediaType_idx` (`mediaType`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
