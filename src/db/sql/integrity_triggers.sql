-- Custom PostgreSQL Integrity Triggers (Fase 1 - Cakupan FSD)
-- Jalankan setelah migrasi awal Drizzle (drizzle-kit migrate / push)

-- 1. Immutable Catalog Price Versions (FR-05): melarang UPDATE dan DELETE
CREATE OR REPLACE FUNCTION prevent_catalog_price_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'catalog_price_versions bersifat immutable dan tidak dapat diubah atau dihapus';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_catalog_price_versions ON catalog_price_versions;
CREATE TRIGGER trg_immutable_catalog_price_versions
BEFORE UPDATE OR DELETE ON catalog_price_versions
FOR EACH ROW EXECUTE FUNCTION prevent_catalog_price_mutation();

-- 2. Permanently Locked HPS Documents (FR-07): melarang UPDATE/DELETE jika is_permanently_locked = TRUE
CREATE OR REPLACE FUNCTION prevent_locked_hps_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.is_permanently_locked = TRUE THEN
    RAISE EXCEPTION 'HPS berstatus Disetujui - Terkunci bersifat permanen read-only';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_locked_hps_update ON hps_documents;
CREATE TRIGGER trg_prevent_locked_hps_update
BEFORE UPDATE OR DELETE ON hps_documents
FOR EACH ROW EXECUTE FUNCTION prevent_locked_hps_mutation();

-- 3. Immutable Audit Logs (FR-08): append-only
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs bersifat append-only dan tidak dapat diubah atau dihapus';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_audit_logs ON audit_logs;
CREATE TRIGGER trg_immutable_audit_logs
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
