-- Tenants that are no billed customers: objects without a contract raise no
-- `not_contracted` billing finding.
ALTER TABLE "tenants" ADD COLUMN "billing_ignored" boolean DEFAULT false NOT NULL;