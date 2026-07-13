const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const electron = require('electron');
const db = require('./database');

const { app, BrowserWindow, ipcMain } = electron;

const apiApp = express();
apiApp.use(cors());
apiApp.use(express.json());

let dbOperationQueue = Promise.resolve();

function enqueueDbOperation(task) {
  const nextTask = dbOperationQueue.then(task, task);
  dbOperationQueue = nextTask.catch(() => undefined);
  return nextTask;
}

function runQuery(query, params = [], mode = 'all') {
  return enqueueDbOperation(() => new Promise((resolve, reject) => {
    if (mode === 'run') {
      db.run(query, params, function (err) {
        if (err) return reject(err);
        resolve({ success: true, changes: this.changes, lastID: this.lastID });
      });
      return;
    }

    if (mode === 'get') {
      db.get(query, params, (err, row) => {
        if (err) return reject(err);
        resolve(row);
      });
      return;
    }

    db.all(query, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  }));
}

function runPreparedStatement(stmt, params = []) {
  return enqueueDbOperation(() => new Promise((resolve, reject) => {
    stmt.run(params, function (err) {
      if (err) return reject(err);
      resolve({ success: true, changes: this.changes, lastID: this.lastID });
    });
  }));
}

function finalizeStatement(stmt) {
  return enqueueDbOperation(() => new Promise((resolve, reject) => {
    stmt.finalize((err) => {
      if (err) return reject(err);
      resolve({ success: true });
    });
  }));
}

if (ipcMain && typeof ipcMain.handle === 'function') {
  ipcMain.handle('db-query', async (_event, payload) => {
    const { query, params = [], mode = 'all' } = payload || {};
    return runQuery(query, params, mode);
  });

  ipcMain.handle('backup-data', async () => {
    const backupDir = path.join(app.getPath('documents'), 'SriAmaraBillingBackups');
    fs.mkdirSync(backupDir, { recursive: true });
    const backupPath = path.join(backupDir, `billing-${Date.now()}.db`);
    fs.copyFileSync(path.join(__dirname, 'billing.db'), backupPath);
    return { success: true, path: backupPath };
  });

  ipcMain.handle('generate-pdf', async () => {
    if (!mainWindow || !mainWindow.webContents) {
      throw new Error('PDF generation failed because the main window is not available.');
    }

    const pdfBuffer = await mainWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      marginsType: 1
    });

    return pdfBuffer.toString('base64');
  });

  ipcMain.handle('app-logout', async () => {
    app.quit();
    return { success: true };
  });

  ipcMain.handle('app-relaunch', async () => {
    app.relaunch({ args: process.argv.slice(1) });
    app.exit(0);
    return { success: true };
  });
}

apiApp.get('/api/stock', async (req, res) => {
  try {
    const rows = await runQuery('SELECT * FROM stock ORDER BY sno DESC', [], 'all');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.post('/api/stock/bulk', async (req, res) => {
  try {
    const items = req.body;
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'Invalid data format' });

    const stmt = db.prepare('INSERT INTO stock (size, colour, quantity, rate, gst) VALUES (?, ?, ?, ?, ?)');
    for (const item of items) {
      await runPreparedStatement(stmt, [item.size, item.colour, item.quantity, item.rate, item.gst]);
    }
    await finalizeStatement(stmt);
    res.json({ success: true, count: items.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.put('/api/stock/:sno', async (req, res) => {
  try {
    const { size, colour, quantity, rate, gst } = req.body;
    await runQuery('UPDATE stock SET size=?, colour=?, quantity=?, rate=?, gst=? WHERE sno=?', [size, colour, quantity, rate, gst, req.params.sno], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.delete('/api/stock/:sno', async (req, res) => {
  try {
    await runQuery('DELETE FROM stock WHERE sno=?', [req.params.sno], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/customers', async (req, res) => {
  try {
    const query = `SELECT c.*, COALESCE((SELECT SUM(t.debit) - SUM(t.credit) FROM customer_transactions t WHERE t.customer_id = c.id), 0) as balance FROM customers c ORDER BY balance DESC`;
    const rows = await runQuery(query, [], 'all');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/summary', async (req, res) => {
  try {
    const startDate = req.query.startDate;
    const endDate = req.query.endDate;
    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const normalizeDateColumn = (columnName) => `CASE
      WHEN ${columnName} LIKE '__-__-____' THEN printf('%s-%s-%s', substr(${columnName}, 7, 4), substr(${columnName}, 4, 2), substr(${columnName}, 1, 2))
      ELSE ${columnName}
    END`;

    const invoiceDateExpr = normalizeDateColumn('date');
    const customerDateExpr = normalizeDateColumn('t.date');
    const supplierDateExpr = normalizeDateColumn('t.date');

    const salesQuery = `SELECT COALESCE(SUM(total_value),0) AS totalSales, COUNT(*) AS saleCount FROM invoices WHERE ${invoiceDateExpr} BETWEEN ? AND ?`;
    const invoiceQuery = `SELECT COUNT(*) AS invoiceCount FROM invoices WHERE ${invoiceDateExpr} BETWEEN ? AND ?`;
    const customerTotalsQuery = `SELECT
          COALESCE(SUM(t.debit),0) AS debit,
          COALESCE(SUM(t.credit),0) AS credit,
          (COALESCE(SUM(t.debit),0) - COALESCE(SUM(t.credit),0)) AS balance
        FROM customer_transactions t
        WHERE ${customerDateExpr} BETWEEN ? AND ?`;
    const supplierTotalsQuery = `SELECT
          COALESCE(SUM(t.debit),0) AS debit,
          COALESCE(SUM(t.credit),0) AS credit,
          (COALESCE(SUM(t.credit),0) - COALESCE(SUM(t.debit),0)) AS balance
        FROM supplier_transactions t
        WHERE ${supplierDateExpr} BETWEEN ? AND ?`;
    const customerQuery = `SELECT c.id, c.name,
          COALESCE(SUM(t.debit),0) AS debit,
          COALESCE(SUM(t.credit),0) AS credit,
          (COALESCE(SUM(t.debit),0) - COALESCE(SUM(t.credit),0)) AS balance
        FROM customers c
        LEFT JOIN customer_transactions t ON t.customer_id = c.id AND ${customerDateExpr} BETWEEN ? AND ?
        GROUP BY c.id, c.name
        ORDER BY balance DESC
        LIMIT 10`;
    const supplierQuery = `SELECT s.id, s.name,
          COALESCE(SUM(t.debit),0) AS debit,
          COALESCE(SUM(t.credit),0) AS credit,
          (COALESCE(SUM(t.credit),0) - COALESCE(SUM(t.debit),0)) AS balance
        FROM suppliers s
        LEFT JOIN supplier_transactions t ON t.supplier_id = s.id AND ${supplierDateExpr} BETWEEN ? AND ?
        GROUP BY s.id, s.name
        ORDER BY balance DESC
        LIMIT 10`;

    const [salesRow, invoiceRow, customerTotalsRow, supplierTotalsRow, customerRows, supplierRows] = await Promise.all([
      runQuery(salesQuery, [startDate, endDate], 'get'),
      runQuery(invoiceQuery, [startDate, endDate], 'get'),
      runQuery(customerTotalsQuery, [startDate, endDate], 'get'),
      runQuery(supplierTotalsQuery, [startDate, endDate], 'get'),
      runQuery(customerQuery, [startDate, endDate], 'all'),
      runQuery(supplierQuery, [startDate, endDate], 'all')
    ]);

    const totalSales = Number(salesRow?.totalSales) || 0;
    const saleCount = Number(salesRow?.saleCount) || 0;
    const invoiceCount = Number(invoiceRow?.invoiceCount) || 0;

    const totalCustomerDebit = Number(customerTotalsRow?.debit) || 0;
    const totalCustomerCredit = Number(customerTotalsRow?.credit) || 0;
    const totalReceivable = Number(customerTotalsRow?.balance) || 0;

    const totalSupplierDebit = Number(supplierTotalsRow?.debit) || 0;
    const totalSupplierCredit = Number(supplierTotalsRow?.credit) || 0;
    const totalPayable = Number(supplierTotalsRow?.balance) || 0;

    res.json({
      totalSales,
      saleCount,
      invoiceCount,
      totalCustomerDebit,
      totalCustomerCredit,
      totalReceivable,
      totalSupplierDebit,
      totalSupplierCredit,
      totalPurchase: totalSupplierCredit,
      totalPayable,
      topCustomers: customerRows,
      topSuppliers: supplierRows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.post('/api/customers', async (req, res) => {
  try {
    const { name, address, gstin, pan, phone } = req.body;
    const result = await runQuery('INSERT INTO customers (name, address, gstin, pan, phone) VALUES (?, ?, ?, ?, ?)', [name, address, gstin, pan, phone], 'run');
    res.json({ id: result.lastID });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.put('/api/customers/:id', async (req, res) => {
  try {
    const { name, address, gstin, pan, phone } = req.body;
    await runQuery('UPDATE customers SET name=?, address=?, gstin=?, pan=?, phone=? WHERE id=?', [name, address, gstin, pan, phone, req.params.id], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.delete('/api/customers/:id', async (req, res) => {
  try {
    const customerId = req.params.id;
    await runQuery('DELETE FROM customer_transactions WHERE customer_id = ?', [customerId], 'run');
    await runQuery('DELETE FROM customers WHERE id = ?', [customerId], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/customers/:id/transactions', async (req, res) => {
  try {
    const rows = await runQuery('SELECT * FROM customer_transactions WHERE customer_id = ? ORDER BY date DESC', [req.params.id], 'all');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.post('/api/customers/:id/transaction', async (req, res) => {
  try {
    const { date, type, reference, debit, credit } = req.body;
    await runQuery('INSERT INTO customer_transactions (customer_id, date, type, reference, debit, credit) VALUES (?, ?, ?, ?, ?, ?)', [req.params.id, date, type || 'credit', reference || 'Manual Entry', debit || 0, credit || 0], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.put('/api/customers/:id/transaction/:txId', async (req, res) => {
  try {
    const { date, type, reference, debit, credit } = req.body;
    await runQuery('UPDATE customer_transactions SET date=?, type=?, reference=?, debit=?, credit=? WHERE id=? AND customer_id=?', [date, type || 'credit', reference || 'Manual Entry', debit || 0, credit || 0, req.params.txId, req.params.id], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.delete('/api/customers/:id/transaction/:txId', async (req, res) => {
  try {
    await runQuery('DELETE FROM customer_transactions WHERE id=? AND customer_id=?', [req.params.txId, req.params.id], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.post('/api/customers/:id/credit', async (req, res) => {
  try {
    const { date, reference, credit } = req.body;
    await runQuery("INSERT INTO customer_transactions (customer_id, date, type, reference, debit, credit) VALUES (?, ?, 'credit', ?, 0, ?)", [req.params.id, date, reference, credit], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/suppliers', async (req, res) => {
  try {
    const query = `SELECT s.*, COALESCE((SELECT SUM(t.credit) - SUM(t.debit) FROM supplier_transactions t WHERE t.supplier_id = s.id), 0) as balance FROM suppliers s ORDER BY balance DESC`;
    const rows = await runQuery(query, [], 'all');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.post('/api/suppliers', async (req, res) => {
  try {
    const { name, address, gstin, pan, phone } = req.body;
    const result = await runQuery('INSERT INTO suppliers (name, address, gstin, pan, phone) VALUES (?, ?, ?, ?, ?)', [name, address, gstin, pan, phone], 'run');
    res.json({ id: result.lastID });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.put('/api/suppliers/:id', async (req, res) => {
  try {
    const { name, address, gstin, pan, phone } = req.body;
    await runQuery('UPDATE suppliers SET name=?, address=?, gstin=?, pan=?, phone=? WHERE id=?', [name, address, gstin, pan, phone, req.params.id], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.delete('/api/suppliers/:id', async (req, res) => {
  try {
    const supplierId = req.params.id;
    await runQuery('DELETE FROM supplier_transactions WHERE supplier_id = ?', [supplierId], 'run');
    await runQuery('DELETE FROM suppliers WHERE id = ?', [supplierId], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/suppliers/:id/transactions', async (req, res) => {
  try {
    const rows = await runQuery('SELECT * FROM supplier_transactions WHERE supplier_id = ? ORDER BY date DESC', [req.params.id], 'all');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.post('/api/suppliers/:id/transaction', async (req, res) => {
  try {
    const { date, type, reference, debit, credit } = req.body;
    await runQuery('INSERT INTO supplier_transactions (supplier_id, date, type, reference, debit, credit) VALUES (?, ?, ?, ?, ?, ?)', [req.params.id, date, type, reference, debit, credit], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.put('/api/suppliers/:id/transaction/:txId', async (req, res) => {
  try {
    const { date, type, reference, debit, credit } = req.body;
    await runQuery('UPDATE supplier_transactions SET date=?, type=?, reference=?, debit=?, credit=? WHERE id=? AND supplier_id=?', [date, type, reference, debit, credit, req.params.txId, req.params.id], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.delete('/api/suppliers/:id/transaction/:txId', async (req, res) => {
  try {
    await runQuery('DELETE FROM supplier_transactions WHERE id=? AND supplier_id=?', [req.params.txId, req.params.id], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/invoices', async (req, res) => {
  try {
    const rows = await runQuery(`SELECT i.*, COALESCE(c.name, 'Unknown Customer') as customer_name
            FROM invoices i
            LEFT JOIN customers c ON i.customer_id = c.id
            ORDER BY i.date DESC, i.invoice_no DESC`, [], 'all');
    res.json(rows || []);
  } catch (err) {
    console.error('Database query error on fetching records: ', err.message);
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/invoices/next-no', async (req, res) => {
  try {
    const targetDateStr = req.query.date || new Date().toISOString().split('T')[0];
    const targetDate = new Date(targetDateStr);

    let fiscalYearStart = targetDate.getFullYear();
    if (targetDate.getMonth() < 3) {
      fiscalYearStart -= 1;
    }
    const currentFiscalPrefix = `FY${String(fiscalYearStart).slice(-2)}-${String(fiscalYearStart + 1).slice(-2)}`;

    const row = await runQuery(
      `SELECT MAX(CAST(SUBSTR(invoice_no, INSTR(invoice_no, '/') + 1) AS INTEGER)) as max_id 
       FROM invoices 
       WHERE invoice_no LIKE ?`,
      [`${currentFiscalPrefix}/%`],
      'get'
    );

    const nextId = (row && row.max_id) ? (row.max_id + 1) : 1;
    res.json({ invoice_no: `${currentFiscalPrefix}/${nextId}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/invoices/by-number', async (req, res) => {
  try {
    const invoiceNo = req.query.invoiceNo;
    if (!invoiceNo) return res.status(400).json({ error: 'invoiceNo query param is required' });

    const inv = await runQuery('SELECT i.*, c.name, c.address as customer_address, c.gstin as customer_gstin, c.pan as customer_pan, c.phone as customer_phone FROM invoices i LEFT JOIN customers c ON i.customer_id = c.id WHERE i.invoice_no = ?', [invoiceNo], 'get');
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const items = await runQuery('SELECT * FROM invoice_items WHERE invoice_no = ?', [invoiceNo], 'all');
    res.json({ invoice: inv, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.get('/api/invoices/:invoiceNo', async (req, res) => {
  try {
    const encNo = decodeURIComponent(req.params.invoiceNo);
    const inv = await runQuery(`SELECT i.*, c.name, c.address as customer_address, c.gstin as customer_gstin, c.pan as customer_pan, c.phone as customer_phone 
            FROM invoices i 
            LEFT JOIN customers c ON i.customer_id = c.id 
            WHERE i.invoice_no = ?`, [encNo], 'get');
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const items = await runQuery('SELECT * FROM invoice_items WHERE invoice_no = ?', [encNo], 'all');
    res.json({ invoice: inv, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.post('/api/invoices', async (req, res) => {
  try {
    const { master, items = [] } = req.body;
    const existingInvoice = await runQuery('SELECT id FROM invoices WHERE invoice_no = ?', [master.invoice_no], 'get');
    if (existingInvoice) {
      return res.status(400).json({ error: 'Invoice Number code configuration conflict! This ID already exists.' });
    }

    await runQuery(`INSERT INTO invoices (invoice_no, date, eway_bill, customer_id, ship_to_type, ship_to_address, ship_to_phone, ship_to_pan, transport_mode, vehicle_no, driver_name, sgst_p, cgst_p, total_qty, total_amount, gst_amount, round_off, total_value, amount_words) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      master.invoice_no,
      master.date,
      master.eway_bill,
      master.customer_id,
      master.ship_to_type,
      master.ship_to_address,
      master.ship_to_phone,
      master.ship_to_pan,
      master.transport_mode,
      master.vehicle_no,
      master.driver_name,
      master.sgst_p,
      master.cgst_p,
      master.total_qty,
      master.total_amount,
      master.gst_amount,
      master.round_off,
      master.total_value,
      master.amount_words
    ], 'run');

    const stmt = db.prepare('INSERT INTO invoice_items (invoice_no, particulars, size, colour, quantity, unit, price_unit, amount, hsn_code, gst_percent, gst_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const item of items) {
      await runPreparedStatement(stmt, [master.invoice_no, item.particulars, item.size, item.colour, item.quantity, 'bag', item.price_unit, item.amount, item.hsn_code || '', item.gst_percent || 18, item.gst_amount || 0]);
    }
    await finalizeStatement(stmt);

    if (master.customer_id) {
      const transactionNote = `Invoice ${master.invoice_no}`;
      await runQuery("INSERT INTO customer_transactions (customer_id, date, type, reference, debit, credit) VALUES (?, ?, 'debit', ?, ?, 0)", [master.customer_id, master.date, transactionNote, master.total_value], 'run');
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.put('/api/invoices/:invoiceNo', async (req, res) => {
  try {
    const encNo = decodeURIComponent(req.params.invoiceNo);
    const { master, items = [] } = req.body;

    await runQuery('DELETE FROM invoice_items WHERE invoice_no = ?', [encNo], 'run');
    await runQuery('DELETE FROM customer_transactions WHERE reference = ? OR reference = ?', [encNo, `Invoice ${encNo}`], 'run');

    const updateQuery = `
      UPDATE invoices SET 
        date=?, eway_bill=?, customer_id=?, ship_to_type=?, ship_to_address=?, 
        ship_to_phone=?, ship_to_pan=?, transport_mode=?, vehicle_no=?, driver_name=?, sgst_p=?, cgst_p=?, total_qty=?, 
        total_amount=?, gst_amount=?, round_off=?, total_value=?, amount_words=? 
      WHERE invoice_no=?`;

    const updateParams = [
      master.date, master.eway_bill, master.customer_id, master.ship_to_type, master.ship_to_address,
      master.ship_to_phone, master.ship_to_pan, master.transport_mode, master.vehicle_no, master.driver_name, master.sgst_p, master.cgst_p, master.total_qty,
      master.total_amount, master.gst_amount, master.round_off, master.total_value, master.amount_words, encNo
    ];

    await runQuery(updateQuery, updateParams, 'run');

    const stmt = db.prepare('INSERT INTO invoice_items (invoice_no, particulars, size, colour, quantity, unit, price_unit, amount, hsn_code, gst_percent, gst_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const item of items) {
      await runPreparedStatement(stmt, [encNo, item.particulars, item.size, item.colour, item.quantity, item.unit || 'bag', item.price_unit, item.amount, item.hsn_code || '', item.gst_percent || 18, item.gst_amount || 0]);
    }
    await finalizeStatement(stmt);

    if (master.customer_id) {
      const transactionNote = `Invoice ${encNo}`;
      await runQuery("INSERT INTO customer_transactions (customer_id, date, type, reference, debit, credit) VALUES (?, ?, 'debit', ?, ?, 0)", [master.customer_id, master.date, transactionNote, master.total_value], 'run');
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

apiApp.delete('/api/invoices/:invoiceNo', async (req, res) => {
  try {
    const encNo = decodeURIComponent(req.params.invoiceNo);
    await runQuery('DELETE FROM invoices WHERE invoice_no = ?', [encNo], 'run');
    await runQuery('DELETE FROM invoice_items WHERE invoice_no = ?', [encNo], 'run');
    await runQuery('DELETE FROM customer_transactions WHERE reference = ? OR reference = ?', [encNo, `Invoice ${encNo}`], 'run');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

let mainWindow;
let apiServer;

function startApiServer() {
  if (apiServer) return apiServer;
  apiServer = apiApp.listen(3000);
  return apiServer;
}

function stopApiServer() {
  if (!apiServer) return Promise.resolve();
  return new Promise((resolve) => {
    apiServer.close(() => {
      apiServer = null;
      resolve();
    });
  });
}

function createWindow() {
  if (typeof BrowserWindow === 'undefined') return;
  const appIconPath = path.join(__dirname, 'src', 'assets', 'SJ_Gold_Green_App_Icon.ico');

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'S J Super Bags Billing Portal',
    icon: appIconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const indexPath = path.join(__dirname, 'dist', 'sj-super-bags-billing-portal', 'browser', 'index.html');
  mainWindow.loadFile(indexPath).catch(() => {
    console.error('Angular build output not found. Run npm run build:ui first.');
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

if (app && typeof app.whenReady === 'function') {
  app.whenReady().then(() => {
    createWindow();
    startApiServer();
  });

  app.on('before-quit', () => {
    stopApiServer();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
} else {
  startApiServer();
}
