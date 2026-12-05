ALTER TABLE `Commodity`
    ADD COLUMN `quoteDenomination` ENUM('USD', 'USD_CENT') NULL,
    ADD COLUMN `kgPerQuoteUnit` DECIMAL(16, 10) NULL;

ALTER TABLE `CommodityRate`
    ADD COLUMN `usdPerQuoteUnit` DECIMAL(30, 8) NULL,
    ADD COLUMN `usdPerKg` DECIMAL(30, 8) NULL,
    ADD COLUMN `usdPerTonne` DECIMAL(30, 8) NULL;
