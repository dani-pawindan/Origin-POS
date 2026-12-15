require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL belum diatur. Salin .env.example menjadi .env dan isi koneksi PostgreSQL.");
  process.exit(1);
}
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined
});

app.get("/api/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ ok: true, database: "connected" }); }
  catch (e) { res.status(503).json({ ok:false, error:"Database belum terhubung" }); }
});

app.get("/api/products", async (_req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id, sku, barcode, name, category, price, stock FROM products WHERE active=true ORDER BY name"
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error:"Gagal mengambil produk" }); }
});

app.post("/api/products", async (req, res) => {
  const { sku, barcode=null, name, category="Umum", price, stock=0 } = req.body || {};
  if (!sku || !name || !Number.isFinite(Number(price)) || Number(price)<0 || !Number.isInteger(Number(stock)) || Number(stock)<0)
    return res.status(400).json({ error:"SKU, nama, harga valid, dan stok bilangan bulat wajib diisi." });
  try {
    const { rows } = await pool.query(
      `INSERT INTO products(sku,barcode,name,category,price,stock)
       VALUES($1,$2,$3,$4,$5,$6)
       RETURNING id,sku,barcode,name,category,price,stock`,
      [String(sku).trim(), barcode ? String(barcode).trim() : null, String(name).trim(),
       String(category).trim(), Number(price), Number(stock)]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    res.status(e.code==="23505" ? 409 : 500).json({error:e.code==="23505" ? "SKU atau barcode sudah digunakan." : "Gagal menyimpan produk."});
  }
});

app.get("/api/summary", async (_req,res) => {
  try {
    const today = await pool.query(
      `SELECT COALESCE(SUM(total),0) AS sales, COUNT(*)::int AS transactions
       FROM transactions WHERE created_at::date=CURRENT_DATE AND status='PAID'`
    );
    const low = await pool.query("SELECT COUNT(*)::int AS count FROM products WHERE active=true AND stock<=5");
    res.json({ sales:Number(today.rows[0].sales), transactions:today.rows[0].transactions, lowStock:low.rows[0].count });
  } catch(e) { res.status(500).json({error:"Gagal mengambil ringkasan"}); }
});

app.get("/api/transactions", async (_req,res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, receipt_no, total, payment_method, paid_amount, change_amount, created_at
       FROM transactions ORDER BY created_at DESC LIMIT 50`
    );
    res.json(rows);
  } catch(e) { res.status(500).json({error:"Gagal mengambil transaksi"}); }
});

app.post("/api/transactions", async (req,res) => {
  const { items, paymentMethod, paidAmount } = req.body || {};
  const methods = ["TUNAI","QRIS","TRANSFER","KARTU"];
  if (!Array.isArray(items) || !items.length || !methods.includes(paymentMethod))
    return res.status(400).json({error:"Barang dan metode pembayaran wajib dipilih."});
  if (!Number.isFinite(Number(paidAmount)) || Number(paidAmount)<0)
    return res.status(400).json({error:"Jumlah pembayaran tidak valid."});
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let total=0, normalized=[];
    for (const item of items) {
      const qty=Number(item.qty);
      if (!Number.isInteger(qty) || qty<1) throw new Error("Jumlah barang tidak valid.");
      const p=await client.query("SELECT id,name,price,stock FROM products WHERE id=$1 AND active=true FOR UPDATE",[item.productId]);
      if (!p.rowCount) throw new Error("Produk tidak ditemukan.");
      const product=p.rows[0];
      if (product.stock<qty) throw new Error(`Stok ${product.name} tidak mencukupi.`);
      const line=Number(product.price)*qty;
      total+=line;
      normalized.push({product,qty,line});
    }
    const paid=Number(paidAmount);
    if (paid<total) throw new Error("Pembayaran kurang dari total transaksi.");
    const receipt="OR-"+Date.now().toString();
    const tr=await client.query(
      `INSERT INTO transactions(receipt_no,total,payment_method,paid_amount,change_amount,status)
       VALUES($1,$2,$3,$4,$5,'PAID') RETURNING id,receipt_no,total,payment_method,paid_amount,change_amount,created_at`,
      [receipt,total,paymentMethod,paid,paid-total]
    );
    for (const row of normalized) {
      await client.query(
        "INSERT INTO transaction_items(transaction_id,product_id,product_name,qty,unit_price,line_total) VALUES($1,$2,$3,$4,$5,$6)",
        [tr.rows[0].id,row.product.id,row.product.name,row.qty,row.product.price,row.line]
      );
      await client.query("UPDATE products SET stock=stock-$1,updated_at=NOW() WHERE id=$2",[row.qty,row.product.id]);
      await client.query(
        "INSERT INTO stock_movements(product_id,movement_type,qty,reference) VALUES($1,'SALE',$2,$3)",
        [row.product.id,-row.qty,receipt]
      );
    }
    await client.query("COMMIT");
    res.status(201).json({...tr.rows[0], items:normalized.map(x=>({name:x.product.name,qty:x.qty,price:Number(x.product.price),lineTotal:x.line}))});
  } catch(e) {
    await client.query("ROLLBACK");
    res.status(400).json({error:e.message || "Transaksi gagal."});
  } finally { client.release(); }
});

const port=process.env.PORT || 3000;
app.listen(port,()=>console.log(`ORIGIN POS berjalan pada port ${port}`));
