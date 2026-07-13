import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { IpcService } from './services/ipc.service';
import { ConfirmationComponent } from './components/confirmation/confirmation.component';
import { ConfirmationService } from './services/confirmation.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterModule, ConfirmationComponent],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})
export class AppComponent implements OnInit {
  currentTab = 'stock';

  stockItems: any[] = [];
  customers: any[] = [];
  suppliers: any[] = [];
  quotations: any[] = [];
  invoices: any[] = [];
  selectedInvoiceId: number | null = null;
  zoomLevel = 1;
  confirmationOpen = false;
  confirmationTitle = 'Confirm action';
  confirmationMessage = 'Are you sure?';
  confirmationConfirmText = 'Confirm';
  confirmationCancelText = 'Cancel';
  confirmationType: 'danger' | 'warning' | 'info' = 'warning';

  constructor(private ipc: IpcService, private router: Router, public confirmation: ConfirmationService) {}

  ngOnInit() {
    this.reloadSystemStatePipeline();
    this.confirmation.state$.subscribe((state) => {
      this.confirmationOpen = !!state?.open;
      this.confirmationTitle = state?.title ?? 'Confirm action';
      this.confirmationMessage = state?.message ?? 'Are you sure?';
      this.confirmationConfirmText = state?.confirmText ?? 'Confirm';
      this.confirmationCancelText = state?.cancelText ?? 'Cancel';
      this.confirmationType = state?.type ?? 'warning';
    });
  }

  handleOpenInvoice(id: number) {
    this.selectedInvoiceId = id;
    this.currentTab = 'view-invoice';
  }

  async reloadSystemStatePipeline() {
    if (!this.ipc.isElectronAvailable()) {
      console.warn('Electron bridge unavailable; skipping database refresh.');
      return;
    }

    try {
      this.stockItems = await this.ipc.query('SELECT * FROM stock');

      this.customers = await this.ipc.query(`
        SELECT c.*, 
        (COALESCE((SELECT SUM(debit) FROM customer_transactions WHERE customer_id = c.id), 0) - 
         COALESCE((SELECT SUM(credit) FROM customer_transactions WHERE customer_id = c.id), 0)) as pending_balance
        FROM customers c`);

      this.suppliers = await this.ipc.query(`
        SELECT s.*,
        (COALESCE((SELECT SUM(credit) FROM supplier_transactions WHERE supplier_id = s.id), 0) - 
         COALESCE((SELECT SUM(debit) FROM supplier_transactions WHERE supplier_id = s.id), 0)) as pending_balance
        FROM suppliers s`);

      this.invoices = await this.ipc.query('SELECT * FROM invoices ORDER BY id DESC');
      this.quotations = await this.ipc.query('SELECT * FROM quotations ORDER BY id DESC');
    } catch (err) {
      console.error('System refresh failed:', err);
      alert('Refresh failed. Please try again.');
    }
  }

  async refreshEverything() {
    await this.reloadSystemStatePipeline();
    window.dispatchEvent(new Event('app-refresh'));
    window.dispatchEvent(new CustomEvent('app:refresh'));
  }

  async executeDatabaseBackup() {
    const res = await this.ipc.triggerBackup();
    if (res && res.success) alert(`Local Backup Stored Safely On Drive Space Area At:\n${res.path}`);
  }

  async logoutFromApp() {
    const confirmed = await this.confirmation.confirm({
      title: 'Logout',
      message: 'Do you want to log out and close the application?',
      confirmText: 'Logout',
      cancelText: 'Cancel',
      type: 'warning'
    });
    if (!confirmed) return;
    await this.ipc.logout();
  }

  async relaunchApp() {
    const confirmed = await this.confirmation.confirm({
      title: 'Relaunch',
      message: 'Do you want to relaunch the application?',
      confirmText: 'Relaunch',
      cancelText: 'Cancel',
      type: 'warning'
    });
    if (!confirmed) return;
    await this.ipc.relaunch();
  }

  zoomIn() {
    this.zoomLevel = Math.min(1.5, this.zoomLevel + 0.1);
  }

  zoomOut() {
    this.zoomLevel = Math.max(0.75, this.zoomLevel - 0.1);
  }

  get pageZoomStyles(): Record<string, string> {
    return {
      transform: `scale(${this.zoomLevel})`,
      transformOrigin: 'top left',
      width: `${100 / this.zoomLevel}%`
    };
  }
}