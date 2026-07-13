const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, 'billing.db');
const db = new sqlite3.Database(dbPath);
db.configure('busyTimeout', 5000);

db.serialize(() => {
    // Stock Table
    db.run(`CREATE TABLE IF NOT EXISTS stock (
        sno INTEGER PRIMARY KEY AUTOINCREMENT,
        size TEXT,
        colour TEXT,
        quantity INTEGER,
        rate REAL,
        gst TEXT
    )`);

    // Customers Table
    db.run(`CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        address TEXT,
        gstin TEXT,
        pan TEXT,
        phone TEXT
    )`);

    // Customer Transactions
    db.run(`CREATE TABLE IF NOT EXISTS customer_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER,
        date TEXT,
        type TEXT,
        reference TEXT,
        debit REAL DEFAULT 0,
        credit REAL DEFAULT 0
    )`);

    // Suppliers Table
    db.run(`CREATE TABLE IF NOT EXISTS suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        address TEXT,
        gstin TEXT,
        pan TEXT,
        phone TEXT
    )`);

    // Supplier Transactions
    db.run(`CREATE TABLE IF NOT EXISTS supplier_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        supplier_id INTEGER,
        date TEXT,
        type TEXT,
        reference TEXT,
        debit REAL DEFAULT 0,
        credit REAL DEFAULT 0
    )`);

    // Invoices Master Table
    db.run(`CREATE TABLE IF NOT EXISTS invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_no TEXT UNIQUE,
        date TEXT,
        eway_bill TEXT,
        customer_id INTEGER,
        ship_to_type TEXT,
        ship_to_address TEXT,
        ship_to_phone TEXT,
        ship_to_pan TEXT,
        transport_mode TEXT,
        vehicle_no TEXT,
        driver_name TEXT,
        sgst_p REAL,
        cgst_p REAL,
        total_qty INTEGER,
        total_amount REAL,
        gst_amount REAL,
        round_off REAL,
        total_value REAL,
        amount_words TEXT
    )`);

    const ensureColumnExists = (table, column, definition) => {
      db.all(`PRAGMA table_info(${table})`, (err, rows) => {
        if (err || !rows) return;
        const exists = rows.some(r => r.name === column);
        if (!exists) {
          db.run(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
        }
      });
    };

    ensureColumnExists('invoices', 'transport_mode', 'transport_mode TEXT');
    ensureColumnExists('invoices', 'vehicle_no', 'vehicle_no TEXT');
    ensureColumnExists('invoices', 'driver_name', 'driver_name TEXT');
    ensureColumnExists('invoice_items', 'hsn_code', 'hsn_code TEXT');
    ensureColumnExists('invoice_items', 'gst_percent', 'gst_percent REAL DEFAULT 18');
    ensureColumnExists('invoice_items', 'gst_amount', 'gst_amount REAL DEFAULT 0');

    // Invoice Items
    db.run(`CREATE TABLE IF NOT EXISTS invoice_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_no TEXT,
        particulars TEXT,
        size TEXT,
        colour TEXT,
        quantity INTEGER,
        unit TEXT DEFAULT 'bag',
        price_unit REAL,
        amount REAL,
        hsn_code TEXT,
        gst_percent REAL DEFAULT 18,
        gst_amount REAL DEFAULT 0
    )`);

    // Quotations Table
    db.run(`CREATE TABLE IF NOT EXISTS quotations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quotation_no TEXT UNIQUE,
        date TEXT,
        customer_id INTEGER,
        total_qty INTEGER,
        total_amount REAL,
        gst_amount REAL,
        total_value REAL
    )`);

    // Quotation Items
    db.run(`CREATE TABLE IF NOT EXISTS quotation_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quotation_no TEXT,
        particulars TEXT,
        size TEXT,
        colour TEXT,
        quantity INTEGER,
        unit TEXT DEFAULT 'bag',
        price_unit REAL,
        amount REAL
    )`);
});

module.exports = db;