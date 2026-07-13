import { Component, HostListener, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ConfirmationService } from '../../services/confirmation.service';

interface Supplier {
  id: number;
  name: string;
  address: string;
  gstin: string;
  pan: string;
  phone: string;
  balance: number;
}

interface SupplierTransaction {
  id: number;
  supplierId: number;
  date: string;
  type: 'Debit' | 'Credit';
  referenceNote: string;
  debitAmount: number;
  creditAmount: number;
}

@Component({
  selector: 'app-supplier',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './suppliers.component.html'
})
export class SupplierComponent implements OnInit {
  suppliers: Supplier[] = [];
  selectedSupplier: Supplier | null = null;
  transactions: SupplierTransaction[] = [];
  
  isDetailedView = false;
  isEditingSupplier = false;
  editingTransactionId: number | null = null;
  
  supplierForm: any = { id: null, name: '', address: '', gstin: '', pan: '', phone: '' };
  currentSupplierCache: Supplier = this.clearSupplierObject();
  newTx: any = { id: null, date: '', type: 'Credit', note: '', debit: 0, credit: 0 };

  constructor(private http: HttpClient, private confirmation: ConfirmationService) {}

  ngOnInit(): void {
    this.loadSuppliers();
  }

  @HostListener('window:app-refresh')
  onAppRefresh(): void {
    this.loadSuppliers();
  }

  loadSuppliers() {
    this.http.get<Supplier[]>('http://localhost:3000/api/suppliers').subscribe(res => {
      this.suppliers = res.sort((a, b) => b.balance - a.balance);
    });
  }

  openSupplierProfile(supplier: Supplier, event?: Event) {
    event?.preventDefault();
    event?.stopPropagation();
    this.selectedSupplier = supplier;
    this.isDetailedView = true;
    this.loadSupplierTransactions(supplier.id);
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

  loadSupplierTransactions(supplierId: number) {
    this.http.get<any[]>(`http://localhost:3000/api/suppliers/${supplierId}/transactions`).subscribe({
      next: (res) => {
        this.transactions = res.map(t => ({
          id: t.id,
          supplierId: t.supplier_id || t.supplierId,
          date: t.date,
          type: t.type,
          referenceNote: t.reference,
          debitAmount: t.debit,
          creditAmount: t.credit
        }));
      },
      error: (err) => console.error('Load transactions failed:', err)
    });
  }

  saveSupplier() {
    if (this.supplierForm.id) {
      this.http.put(`http://localhost:3000/api/suppliers/${this.supplierForm.id}`, this.supplierForm).subscribe(() => {
        this.suppliers = this.suppliers.map(supplier => supplier.id === this.supplierForm.id ? { ...supplier, ...this.supplierForm } : supplier);
        this.clearSupplierForm();
      });
    } else {
      this.http.post('http://localhost:3000/api/suppliers', this.supplierForm).subscribe((res: any) => {
        this.suppliers = [{ ...this.supplierForm, id: res?.id, balance: 0 }, ...this.suppliers];
        this.clearSupplierForm();
      });
    }
  }

  clearSupplierForm() {
    this.supplierForm = { id: null, name: '', address: '', gstin: '', pan: '', phone: '' };
  }

  initSupplierEdit(supplier: Supplier, event: Event) {
    event.stopPropagation();
    this.supplierForm = {
      id: supplier.id,
      name: supplier.name,
      address: supplier.address,
      gstin: supplier.gstin,
      pan: supplier.pan,
      phone: supplier.phone
    };
  }

  addCustomTransaction() {
    if (!this.selectedSupplier) return;

    const payload = {
      date: this.newTx.date || new Date().toISOString().split('T')[0],
      type: this.newTx.type,
      reference: this.newTx.note || 'Manual Register Entry',
      debit: this.newTx.type === 'Debit' ? this.newTx.debit : 0,
      credit: this.newTx.type === 'Credit' ? this.newTx.credit : 0
    };

    if (this.editingTransactionId !== null) {
      this.http.put(`http://localhost:3000/api/suppliers/${this.selectedSupplier.id}/transaction/${this.editingTransactionId}`, payload).subscribe({
        next: () => {
          this.transactions = this.transactions.map(tx => tx.id === this.editingTransactionId ? {
            ...tx,
            date: payload.date,
            type: payload.type,
            referenceNote: payload.reference,
            debitAmount: payload.debit,
            creditAmount: payload.credit
          } : tx);
          const balanceDelta = (payload.credit || 0) - (payload.debit || 0);
          this.selectedSupplier = {
            ...(this.selectedSupplier ?? this.clearSupplierObject()),
            balance: (this.selectedSupplier?.balance || 0) + balanceDelta
          };
          this.newTx = { id: null, date: '', type: 'Credit', note: '', debit: 0, credit: 0 };
          this.editingTransactionId = null;
        },
        error: (err) => console.error('Update transaction failed:', err)
      });
    } else {
      this.http.post(`http://localhost:3000/api/suppliers/${this.selectedSupplier.id}/transaction`, payload).subscribe({
        next: () => {
          const tempTx = {
            id: Date.now(),
            supplierId: this.selectedSupplier!.id,
            date: payload.date,
            type: payload.type,
            referenceNote: payload.reference,
            debitAmount: payload.debit,
            creditAmount: payload.credit
          } as SupplierTransaction;
          this.transactions = [tempTx, ...this.transactions];
          this.selectedSupplier = {
            ...(this.selectedSupplier ?? this.clearSupplierObject()),
            balance: (this.selectedSupplier?.balance || 0) + (payload.credit || 0) - (payload.debit || 0)
          };
          this.newTx = { id: null, date: '', type: 'Credit', note: '', debit: 0, credit: 0 };
        },
        error: (err) => console.error('Add transaction failed:', err)
      });
    }
  }

  editTransaction(t: SupplierTransaction) {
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

  recalculateSupplierBalance() {
    if (!this.selectedSupplier) return;
    let totalDebit = 0;
    let totalCredit = 0;

    this.transactions.forEach(t => {
      totalDebit += t.debitAmount;
      totalCredit += t.creditAmount;
    });

    // Pending Balance to Pay calculation: Credit (Inward stock value) minus Debit (Payments disbursed)
    this.selectedSupplier.balance = totalCredit - totalDebit;
    this.suppliers.sort((a, b) => b.balance - a.balance);
  }

  startSupplierEdit(sup: Supplier, e: Event) {
    e.stopPropagation();
    this.isEditingSupplier = true;
    this.currentSupplierCache = { ...sup };
  }

  saveSupplierModifications() {
    this.http.put(`http://localhost:3000/api/suppliers/${this.currentSupplierCache.id}`, this.currentSupplierCache).subscribe(() => {
      this.isEditingSupplier = false;
      this.loadSuppliers();
    });
  }

  async deleteSupplier(supplier: Supplier, event: Event) {
    event.stopPropagation();
    const confirmed = await this.confirmation.confirm({
      title: 'Delete supplier',
      message: `Delete supplier "${supplier.name}" and its transactions?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) {
      return;
    }

    const previousSuppliers = [...this.suppliers];
    const previousSelection = this.selectedSupplier;
    this.suppliers = this.suppliers.filter(item => item.id !== supplier.id);
    if (this.selectedSupplier?.id === supplier.id) {
      this.exitToMainLedger();
    }

    this.http.delete<any>(`http://localhost:3000/api/suppliers/${supplier.id}`).subscribe({
      next: () => {},
      error: (err) => {
        this.suppliers = previousSuppliers;
        this.selectedSupplier = previousSelection;
        console.error('Delete supplier HTTP error:', err);
      }
    });
  }

  async deleteTransaction(id: number) {
    if (!this.selectedSupplier) return;
    const target = this.transactions.find(tx => tx.id === id);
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

    const previousTransactions = [...this.transactions];
    const previousSupplier = this.selectedSupplier;
    const targetTransaction = this.transactions.find(tx => tx.id === id);
    this.transactions = this.transactions.filter(tx => tx.id !== id);
    this.selectedSupplier = {
      ...(this.selectedSupplier ?? this.clearSupplierObject()),
      balance: (this.selectedSupplier?.balance || 0) + (targetTransaction?.debitAmount || 0) - (targetTransaction?.creditAmount || 0)
    };
    if (this.editingTransactionId === id) {
      this.cancelEditTransaction();
    }

    this.http.delete<any>(`http://localhost:3000/api/suppliers/${this.selectedSupplier.id}/transaction/${id}`).subscribe({
      next: () => {},
      error: (err) => {
        this.transactions = previousTransactions;
        this.selectedSupplier = previousSupplier;
        console.error('Delete transaction HTTP error:', err);
      }
    });
  }

  exitToMainLedger() {
    this.isDetailedView = false;
    this.selectedSupplier = null;
  }

  private clearSupplierObject(): Supplier {
    return { id: 0, name: '', address: '', gstin: '', pan: '', phone: '', balance: 0 };
  }
}