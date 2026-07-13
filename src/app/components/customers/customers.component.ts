import { Component, HostListener, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ConfirmationService } from '../../services/confirmation.service';

@Component({
 selector:'app-customers',
 standalone:true,
 imports:[CommonModule,FormsModule],
 templateUrl:'./customers.component.html'
})

export class CustomersComponent implements OnInit {
  customers: any[] = [];
  selectedCustomer: any = null;
  currentTransactions: any[] = [];
  editingTransactionId: number | null = null;

  form: any = { id: null, name: '', address: '', gstin: '', pan: '', phone: '' };
  newTx: any = { id: null, date: '', type: 'Credit', note: '', debit: 0, credit: 0 };

  constructor(private http: HttpClient, private confirmation: ConfirmationService) {}

  ngOnInit() { this.refreshRegistry(); }

  @HostListener('window:app-refresh')
  onAppRefresh() {
    this.refreshRegistry();
  }

  refreshRegistry() {
    this.http.get<any[]>('http://localhost:3000/api/customers').subscribe(res => this.customers = res);
  }

  saveCustomer() {
    if (this.form.id) {
      this.http.put(`http://localhost:3000/api/customers/${this.form.id}`, this.form).subscribe(() => {
        this.customers = this.customers.map(customer => customer.id === this.form.id ? { ...customer, ...this.form } : customer);
        this.clearForm();
      });
    } else {
      this.http.post('http://localhost:3000/api/customers', this.form).subscribe((res: any) => {
        this.customers = [{ ...this.form, id: res?.id, balance: 0 }, ...this.customers];
        this.clearForm();
      });
    }
  }

  initEdit(c: any, event?: Event) {
    event?.preventDefault();
    event?.stopPropagation();
    this.form = { ...c };
  }

  clearForm() { this.form = { id: null, name: '', address: '', gstin: '', pan: '', phone: '' }; }

  viewLedger(c: any, event?: Event) {
    event?.preventDefault();
    event?.stopPropagation();
    this.selectedCustomer = c;
    this.loadTransactionsForCurrentCustomer();
  }

  private loadTransactionsForCurrentCustomer() {
    if (!this.selectedCustomer) return;
    this.http.get<any[]>(`http://localhost:3000/api/customers/${this.selectedCustomer.id}/transactions`).subscribe({
      next: (res) => {
        this.currentTransactions = res.map(t => ({
          id: t.id,
          customerId: t.customer_id || t.customerId,
          date: t.date,
          type: t.debit > 0 ? 'Debit' : 'Credit',
          referenceNote: t.reference,
          debitAmount: t.debit,
          creditAmount: t.credit
        }));
      },
      error: (err) => console.error('Load transactions failed:', err)
    });
  }

  private reloadCustomersAndSelection() {
    this.http.get<any[]>('http://localhost:3000/api/customers').subscribe(res => {
      this.customers = res;
      if (this.selectedCustomer) {
        const refreshed = res.find(c => c.id === this.selectedCustomer.id);
        if (refreshed) {
          this.selectedCustomer = { ...this.selectedCustomer, ...refreshed };
        }
      }
    });
  }

  formatDate(value: string): string {
    if (!value) return '';

    const normalized = String(value).trim();
    // Handle YYYY-MM-DD format
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
      const [year, month, day] = normalized.split('-');
      return `${day}-${month}-${year}`;
    }

    // Handle DD-MM-YYYY format (already correct)
    if (/^\d{2}-\d{2}-\d{4}$/.test(normalized)) {
      return normalized;
    }

    // Try parsing as date object
    const parsed = new Date(normalized);
    if (!Number.isNaN(parsed.getTime())) {
      const day = String(parsed.getDate()).padStart(2, '0');
      const month = String(parsed.getMonth() + 1).padStart(2, '0');
      const year = parsed.getFullYear();
      return `${day}-${month}-${year}`;
    }

    return normalized;
  }

  editTransaction(t: any) {
    this.editingTransactionId = t.id;
    this.newTx = {
      id: t.id,
      date: t.date,
      type: t.type,
      note: t.referenceNote,
      debit: t.debitAmount,
      credit: t.creditAmount
    };
  }

  cancelEditTransaction() {
    this.editingTransactionId = null;
    this.newTx = { id: null, date: '', type: 'Credit', note: '', debit: 0, credit: 0 };
  }

  closeLedger() {
    this.selectedCustomer = null;
    this.editingTransactionId = null;
    this.newTx = { id: null, date: '', type: 'Credit', note: '', debit: 0, credit: 0 };
    this.refreshRegistry();
  }

  async deleteTransaction(id: number) {
    if (!this.selectedCustomer) return;
    const target = this.currentTransactions.find(tx => tx.id === id);
    const note = target?.referenceNote ? `"${target.referenceNote}"` : 'this transaction';
    const confirmed = await this.confirmation.confirm({
      title: 'Delete transaction',
      message: `Delete ${note}?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) {
      return;
    }

    const previousTransactions = [...this.currentTransactions];
    const targetTransaction = this.currentTransactions.find(tx => tx.id === id);
    this.currentTransactions = this.currentTransactions.filter(tx => tx.id !== id);
    if (this.editingTransactionId === id) {
      this.cancelEditTransaction();
    }

    this.selectedCustomer = {
      ...this.selectedCustomer,
      balance: (this.selectedCustomer?.balance || 0) - (targetTransaction?.debitAmount || 0) + (targetTransaction?.creditAmount || 0)
    };

    this.http.delete(`http://localhost:3000/api/customers/${this.selectedCustomer.id}/transaction/${id}`).subscribe({
      next: () => {},
      error: (err) => {
        this.currentTransactions = previousTransactions;
        this.selectedCustomer = {
          ...this.selectedCustomer,
          balance: (this.selectedCustomer?.balance || 0) - (targetTransaction?.debitAmount || 0) + (targetTransaction?.creditAmount || 0)
        };
        console.error('Delete transaction HTTP error:', err);
        alert('Failed to delete transaction. Error: ' + (err.error?.error || err.message || 'Unknown error'));
      }
    });
  }

  async deleteCustomer(c: any, event: Event) {
    event.preventDefault();
    event.stopPropagation();
    const confirmed = await this.confirmation.confirm({
      title: 'Delete customer',
      message: `Delete customer "${c.name}" and its transactions?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) {
      return;
    }

    const previousCustomers = [...this.customers];
    const previousSelection = this.selectedCustomer;
    const previousTransactions = [...this.currentTransactions];
    this.customers = this.customers.filter(customer => customer.id !== c.id);
    if (this.selectedCustomer?.id === c.id) {
      this.selectedCustomer = null;
      this.currentTransactions = [];
    }

    this.http.delete(`http://localhost:3000/api/customers/${c.id}`).subscribe({
      next: (res: any) => {
        if (!res.success) {
          this.customers = previousCustomers;
          this.selectedCustomer = previousSelection;
          this.currentTransactions = previousTransactions;
          console.error('Delete returned non-success:', res);
        }
      },
      error: (err) => {
        this.customers = previousCustomers;
        this.selectedCustomer = previousSelection;
        this.currentTransactions = previousTransactions;
        console.error('Delete customer HTTP error:', err);
      }
    });
  }

  addCustomTransaction() {
    if (!this.selectedCustomer) return;

    const payload = {
      date: this.newTx.date || new Date().toISOString().split('T')[0],
      type: this.newTx.type,
      reference: this.newTx.note || 'Manual Register Entry',
      debit: this.newTx.type === 'Debit' ? this.newTx.debit : 0,
      credit: this.newTx.type === 'Credit' ? this.newTx.credit : 0
    };

    if (this.editingTransactionId !== null) {
      const originalTx = this.currentTransactions.find(tx => tx.id === this.editingTransactionId);
      const originalContribution = (originalTx?.debitAmount || 0) - (originalTx?.creditAmount || 0);
      const updatedContribution = (payload.debit || 0) - (payload.credit || 0);

      this.http.put(`http://localhost:3000/api/customers/${this.selectedCustomer.id}/transaction/${this.editingTransactionId}`, payload).subscribe({
        next: () => {
          this.currentTransactions = this.currentTransactions.map(tx => tx.id === this.editingTransactionId ? {
            ...tx,
            date: payload.date,
            type: payload.type,
            referenceNote: payload.reference,
            debitAmount: payload.debit,
            creditAmount: payload.credit
          } : tx);
          this.selectedCustomer = {
            ...this.selectedCustomer,
            balance: (this.selectedCustomer?.balance || 0) - originalContribution + updatedContribution
          };
          this.newTx = { id: null, date: '', type: 'Credit', note: '', debit: 0, credit: 0 };
          this.editingTransactionId = null;
        },
        error: (err) => console.error('Update transaction failed:', err)
      });
    } else {
      this.http.post(`http://localhost:3000/api/customers/${this.selectedCustomer.id}/transaction`, payload).subscribe({
        next: () => {
          const tempTx = {
            id: Date.now(),
            customerId: this.selectedCustomer.id,
            date: payload.date,
            type: payload.type,
            referenceNote: payload.reference,
            debitAmount: payload.debit,
            creditAmount: payload.credit
          };
          this.currentTransactions = [tempTx, ...this.currentTransactions];
          this.selectedCustomer = { ...this.selectedCustomer, balance: (this.selectedCustomer?.balance || 0) + (payload.debit || 0) - (payload.credit || 0) };
          this.newTx = { id: null, date: '', type: 'Credit', note: '', debit: 0, credit: 0 };
        },
        error: (err) => console.error('Add transaction failed:', err)
      });
    }
  }
}