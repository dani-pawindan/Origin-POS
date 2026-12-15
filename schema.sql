CREATE TABLE IF NOT EXISTS products (
  id BIGSERIAL PRIMARY KEY,
  sku VARCHAR(80) NOT NULL UNIQUE,
  barcode VARCHAR(100) UNIQUE,
  name VARCHAR(180) NOT NULL,
  category VARCHAR(100) NOT NULL DEFAULT 'Umum',
  price NUMERIC(14,2) NOT NULL CHECK(price >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id BIGSERIAL PRIMARY KEY,
  receipt_no VARCHAR(80) NOT NULL UNIQUE,
  total NUMERIC(14,2) NOT NULL CHECK(total >= 0),
  payment_method VARCHAR(20) NOT NULL CHECK(payment_method IN ('TUNAI','QRIS','TRANSFER','KARTU')),
  paid_amount NUMERIC(14,2) NOT NULL CHECK(paid_amount >= total),
  change_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'PAID',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transaction_items (
  id BIGSERIAL PRIMARY KEY,
  transaction_id BIGINT NOT NULL REFERENCES transactions(id),
  product_id BIGINT REFERENCES products(id),
  product_name VARCHAR(180) NOT NULL,
  qty INTEGER NOT NULL CHECK(qty > 0),
  unit_price NUMERIC(14,2) NOT NULL,
  line_total NUMERIC(14,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id BIGSERIAL PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES products(id),
  movement_type VARCHAR(20) NOT NULL,
  qty INTEGER NOT NULL,
  reference VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Contoh produk awal untuk pengujian. Ganti/hapus sesuai data toko.
INSERT INTO products(sku,barcode,name,category,price,stock) VALUES
('SKU001','8991002101010','Air Mineral 600 ml','Minuman',4000,50),
('SKU002','8991002202020','Mi Goreng','Makanan',3500,40),
('SKU003','8991002303030','Roti Cokelat','Makanan',6000,20)
ON CONFLICT (sku) DO NOTHING;
