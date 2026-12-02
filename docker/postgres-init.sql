-- Role aplikasi: bukan superuser dan tanpa BYPASSRLS, sehingga RLS berlaku.
-- Migrasi dijalankan sebagai user `pos` (pemilik tabel); API berjalan sebagai `pos_app`.
CREATE ROLE pos_app LOGIN PASSWORD 'pos_app' NOSUPERUSER NOBYPASSRLS;
GRANT CONNECT ON DATABASE pos TO pos_app;
