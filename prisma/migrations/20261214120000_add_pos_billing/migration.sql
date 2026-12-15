CREATE TABLE `BillingInvoice` (
    `id` VARCHAR(191) NOT NULL,
    `invoiceNumber` VARCHAR(64) NOT NULL,
    `customerName` VARCHAR(191) NULL,
    `customerPhone` VARCHAR(32) NULL,
    `customerEmail` VARCHAR(191) NULL,
    `subtotal` DECIMAL(12, 2) NOT NULL,
    `discountType` VARCHAR(20) NOT NULL DEFAULT 'PERCENT',
    `discountValue` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `discountAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `gstRate` DECIMAL(6, 2) NOT NULL DEFAULT 0,
    `gstAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `totalAmount` DECIMAL(12, 2) NOT NULL,
    `paymentMethod` VARCHAR(32) NOT NULL DEFAULT 'CASH',
    `paymentStatus` VARCHAR(24) NOT NULL DEFAULT 'PAID',
    `amountPaid` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,
    `themeId` VARCHAR(100) NOT NULL,
    `shopName` VARCHAR(191) NOT NULL,
    `shopGstin` VARCHAR(32) NULL,
    `shopPhone` VARCHAR(32) NULL,
    `shopAddress` TEXT NULL,
    `shopLogoUrl` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `BillingInvoice_invoiceNumber_key`(`invoiceNumber`),
    INDEX `BillingInvoice_createdAt_idx`(`createdAt`),
    INDEX `BillingInvoice_customerPhone_idx`(`customerPhone`),
    INDEX `BillingInvoice_paymentStatus_createdAt_idx`(`paymentStatus`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `BillingInvoiceItem` (
    `id` VARCHAR(191) NOT NULL,
    `invoiceId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NULL,
    `productName` VARCHAR(255) NOT NULL,
    `productSku` VARCHAR(100) NULL,
    `hsnCode` VARCHAR(32) NULL,
    `quantity` DECIMAL(10, 3) NOT NULL,
    `unitPrice` DECIMAL(12, 2) NOT NULL,
    `totalPrice` DECIMAL(12, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `BillingInvoiceItem_invoiceId_idx`(`invoiceId`),
    INDEX `BillingInvoiceItem_productId_idx`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `BillingInvoiceItem`
ADD CONSTRAINT `BillingInvoiceItem_invoiceId_fkey`
FOREIGN KEY (`invoiceId`) REFERENCES `BillingInvoice`(`id`)
ON DELETE CASCADE ON UPDATE CASCADE;
