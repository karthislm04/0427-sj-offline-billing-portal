import { Routes } from '@angular/router';
import { StockComponent } from './components/stock/stock.component';
import { CustomersComponent } from './components/customers/customers.component';
import { SupplierComponent } from './components/suppliers/suppliers.component';
import { QuotationsComponent } from './components/quotations/quotations.component';
import { InvoicesComponent } from './components/invoices/invoices.component';
import { ViewInvoiceComponent } from './components/view-invoice/view-invoice.component';
import { SummaryComponent } from './components/summary/summary.component';

export const routes: Routes = [
  { path: '', redirectTo: 'stock', pathMatch: 'full' },
  { path: 'stock', component: StockComponent },
  { path: 'customers', component: CustomersComponent },
  { path: 'suppliers', component: SupplierComponent },
  { path: 'quotations', component: QuotationsComponent },
  { path: 'summary', component: SummaryComponent },
  { path: 'invoices', component: InvoicesComponent, data: { tab: 'create' } },
  { path: 'invoices/create', component: InvoicesComponent, data: { tab: 'create' } },
  { path: 'invoices/history', component: InvoicesComponent, data: { tab: 'history' } },
  { path: 'view-invoice', component: ViewInvoiceComponent },
  { path: 'view-invoice/:invoiceNo', component: ViewInvoiceComponent }
];
