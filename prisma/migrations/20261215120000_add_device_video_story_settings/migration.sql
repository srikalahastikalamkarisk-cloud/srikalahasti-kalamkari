ALTER TABLE `StoreSettings`
  ADD COLUMN `desktopVideoStoriesEnabled` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `mobileVideoStoriesEnabled` BOOLEAN NOT NULL DEFAULT false;
