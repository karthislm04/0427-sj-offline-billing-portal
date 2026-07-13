import { Component, HostListener, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

@Component({
  selector: 'app-summary',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './summary.component.html',
  styleUrls: ['./summary.component.css']
})
export class SummaryComponent implements OnInit {
  range = { start: '', end: '' };
  loading = false;
  errorMessage = '';

  summary = {
    totalSales: 0,
    saleCount: 0,
    invoiceCount: 0,
    totalCustomerDebit: 0,
    totalCustomerCredit: 0,
    totalReceivable: 0,
    totalSupplierDebit: 0,
    totalSupplierCredit: 0,
    totalPurchase: 0,
    totalPayable: 0
  };

  topCustomers: Array<any> = [];
  topSuppliers: Array<any> = [];

  constructor(private http: HttpClient) {}

  ngOnInit() {
    const today = new Date();
    const prior = new Date(today);
    prior.setDate(today.getDate() - 30);
    this.range.start = this.toISODate(prior);
    this.range.end = this.toISODate(today);
    this.fetchSummary();
  }

  @HostListener('window:app-refresh')
  onAppRefresh() {
    this.fetchSummary();
  }

  toISODate(value: Date | string): string {
    const date = typeof value === 'string' ? new Date(value) : value;
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  formatDate(value: string): string {
    if (!value) {
      return '';
    }
    const normalized = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
      const [year, month, day] = normalized.split('-');
      return `${day}-${month}-${year}`;
    }
    if (/^\d{2}-\d{2}-\d{4}$/.test(normalized)) {
      return normalized;
    }
    const parsed = new Date(normalized);
    if (!Number.isNaN(parsed.getTime())) {
      const day = String(parsed.getDate()).padStart(2, '0');
      const month = String(parsed.getMonth() + 1).padStart(2, '0');
      const year = parsed.getFullYear();
      return `${day}-${month}-${year}`;
    }
    return normalized;
  }

  formatCurrency(value: number): string {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2
    }).format(value);
  }

  fetchSummary(): void {
    if (!this.range.start || !this.range.end) {
      this.errorMessage = 'Please select a valid date range.';
      return;
    }

    this.loading = true;
    this.errorMessage = '';

    this.http.get<any>(`http://localhost:3000/api/summary?startDate=${encodeURIComponent(this.range.start)}&endDate=${encodeURIComponent(this.range.end)}`)
      .subscribe({
        next: (res) => {
          this.summary = {
            totalSales: res.totalSales || 0,
            saleCount: res.saleCount || 0,
            invoiceCount: res.invoiceCount || 0,
            totalCustomerDebit: res.totalCustomerDebit || 0,
            totalCustomerCredit: res.totalCustomerCredit || 0,
            totalReceivable: res.totalReceivable || 0,
            totalSupplierDebit: res.totalSupplierDebit || 0,
            totalSupplierCredit: res.totalSupplierCredit || 0,
            totalPurchase: res.totalPurchase || 0,
            totalPayable: res.totalPayable || 0
          };
          this.topCustomers = res.topCustomers || [];
          this.topSuppliers = res.topSuppliers || [];
          this.loading = false;
        },
        error: (err) => {
          this.loading = false;
          this.errorMessage = err.error?.error || err.message || 'Summary request failed';
        }
      });
  }

}
