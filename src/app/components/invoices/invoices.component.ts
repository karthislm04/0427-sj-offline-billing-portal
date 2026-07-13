import { ChangeDetectorRef, Component, HostListener, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { NumberToWordsService } from '../../services/number-to-words.service';
import { ConfirmationService } from '../../services/confirmation.service';

@Component({
  selector: 'app-invoices',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './invoices.component.html' // FIXED: Correct template mapping path
})
export class InvoicesComponent implements OnInit { // FIXED: Correct naming matching app.routes.ts expectations
  activeTab: 'create' | 'history' = 'create';
  customers: any[] = [];
  selectedCustomer: any = null;
  historicalLogs: any[] = [];
  conflictDetected = false;
  feedbackMessage = '';
  feedbackType: 'success' | 'danger' = 'success';

  master: any = { invoice_no: '', date: '', eway_bill: '', customer_id: null, ship_to_type: 'same', ship_to_address: '', ship_to_phone: '', ship_to_pan: '', transport_mode: '', vehicle_no: '', driver_name: '', sgst_p: 9, cgst_p: 9, total_qty: 0, total_amount: 0, gst_amount: 0, round_off: 0, total_value: 0, amount_words: '' };
  invoiceItems: any[] = [];
  searchTerm = '';
  currentPage = 1;
  pageSize = 10;
  private nextInvoiceRowId = 0;
  
  isEditMode = false;
  originalInvoiceNo = '';
  
  private recomputeTimer: any;
  private conflictCheckTimer: any;
  private feedbackTimer: any;

  constructor(
    private http: HttpClient, 
    private words: NumberToWordsService, 
    private route: ActivatedRoute, 
    private router: Router,
    private cdr: ChangeDetectorRef,
    private confirmation: ConfirmationService
  ) {}

  ngOnInit() {
    this.refreshCustomerList();

    this.route.queryParams.subscribe(params => {
      if (params['editNo']) {
        this.loadInvoiceForEditing(params['editNo']);
      } else {
        this.isEditMode = false;
        this.originalInvoiceNo = '';
        if (!this.master.invoice_no) {
          this.setDefaultDate();
          this.fetchNextInvoiceIndexNumber();
        }
        if (this.invoiceItems.length === 0) {
          this.addInvoiceRowLine();
        }
      }
    });

    this.updateTabFromUrl(this.router.url);
    this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        this.updateTabFromUrl(event.urlAfterRedirects);
      }
    });
  }

  @HostListener('window:app-refresh')
  onAppRefresh() {
    this.refreshCustomerList();
    this.fetchHistoricalInvoices();
    if (!this.isEditMode) {
      this.fetchNextInvoiceIndexNumber();
    }
  }

  private refreshCustomerList() {
    this.http.get<any[]>('http://localhost:3000/api/customers').subscribe(res => {
      this.customers = res;
    });
  }

  setDefaultDate() {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    this.master.date = `${yyyy}-${mm}-${dd}`;
  }

  formatDateToDDMMYYYY(dateStr: string): string {
    if (!dateStr) return '';

    const normalized = String(dateStr).trim();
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

  get filteredInvoices() {
    const term = this.searchTerm?.trim().toLowerCase();
    if (!term) return this.historicalLogs;
    return this.historicalLogs.filter(inv => {
      const invoiceNo = String(inv.invoice_no || '').toLowerCase();
      const customerName = String(inv.customer_name || inv.name || '').toLowerCase();
      const invoiceDate = String(inv.date || '').toLowerCase();
      return invoiceNo.includes(term) || customerName.includes(term) || invoiceDate.includes(term);
    });
  }

  get paginatedInvoices() {
    const filtered = this.filteredInvoices;
    const start = (this.currentPage - 1) * this.pageSize;
    return filtered.slice(start, start + this.pageSize);
  }

  get pageNumbers() {
    return Array.from({ length: this.totalPages }, (_, i) => i + 1);
  }

  get totalPages() {
    return Math.max(1, Math.ceil(this.filteredInvoices.length / this.pageSize));
  }

  onSearchTermChange() {
    this.currentPage = 1;
  }

  goToPage(page: number) {
    if (page < 1 || page > this.totalPages) return;
    this.currentPage = page;
  }

  loadInvoiceForEditing(invoiceNo: string) {
    this.isEditMode = true;
    this.originalInvoiceNo = invoiceNo;
    this.activeTab = 'create';
    
    this.http.get<any>(`http://localhost:3000/api/invoices/${encodeURIComponent(invoiceNo)}`).subscribe({
      next: (res) => {
        this.master = { ...res.invoice };
        
        if (this.master.date && this.master.date.includes('-')) {
          const parts = this.master.date.split('-');
          if (parts[0].length !== 4) {
            this.master.date = `${parts[2]}-${parts[1]}-${parts[0]}`;
          }
        }
        
        this.invoiceItems = res.items.length
          ? res.items.map((item: any) => this.createInvoiceItem({ ...item, hsn_code: item.hsn_code || '', gst_percent: item.gst_percent ?? 18, gst_amount: item.gst_amount || 0 }))
          : [this.createInvoiceItem()];
        this.selectedCustomer = this.customers.find(c => c.id === this.master.customer_id) || null;
        this.conflictDetected = false;
        this.recomputeCalculations();
      },
      error: (err) => {
        this.showFeedback('Failed to read invoice properties: ' + (err.error?.error || 'Unknown response error'), 'danger');
        this.clearQueryAndNavigateHistory();
      }
    });
  }

  fetchNextInvoiceIndexNumber() {
    this.http.get<any>(`http://localhost:3000/api/invoices/next-no?date=${this.master.date}`).subscribe({
      next: (res) => {
        if (!this.isEditMode) {
          this.master.invoice_no = res.invoice_no;
          this.conflictDetected = false;
        }
      },
      error: (err) => console.error('Failed to clear matrix increments:', err)
    });
  }

  refreshInvoiceData() {
    this.showFeedback('Refreshing invoice data...', 'success');

    this.http.get<any[]>('http://localhost:3000/api/customers').subscribe({
      next: (res) => {
        this.customers = res;

        if (this.selectedCustomer?.id) {
          const refreshedSelection = this.customers.find(c => c.id === this.selectedCustomer.id);
          if (refreshedSelection) {
            this.selectedCustomer = { ...this.selectedCustomer, ...refreshedSelection };
            this.master.customer_id = this.selectedCustomer.id;
          } else {
            this.selectedCustomer = null;
            this.master.customer_id = null;
          }
        }

        if (this.isEditMode && this.originalInvoiceNo) {
          this.loadInvoiceForEditing(this.originalInvoiceNo);
        } else {
          this.fetchNextInvoiceIndexNumber();
        }

        this.fetchHistoricalInvoices();
      },
      error: (err) => this.showFeedback('Refresh failed: ' + (err.error?.error || 'Unable to reload invoice data'), 'danger')
    });
  }

  onDateChange() {
    if (!this.isEditMode) {
      this.fetchNextInvoiceIndexNumber();
    }
  }

  private createInvoiceItem(overrides: Partial<any> = {}): any {
    return {
      id: `invoice-row-${Date.now()}-${this.nextInvoiceRowId++}`,
      particulars: '',
      size: '',
      colour: '',
      quantity: null,
      price_unit: null,
      amount: 0,
      hsn_code: '',
      gst_percent: 18,
      gst_amount: 0,
      ...overrides
    };
  }

  trackByInvoiceItem(index: number, item: any): string {
    return item?.id ?? `invoice-row-${index}`;
  }

  addInvoiceRowLine() {
    this.invoiceItems.push(this.createInvoiceItem());
    this.cdr.markForCheck();
  }

  private restoreFocusAfterRowChange() {
    window.setTimeout(() => {
      const currentlyFocused = document.activeElement as HTMLElement | null;
      const target = this.isEditableElement(currentlyFocused)
        ? currentlyFocused
        : Array.from(document.querySelectorAll<HTMLElement>('input:not([disabled]):not([readonly]), textarea:not([disabled]), select:not([disabled])'))
            .find((element) => element.offsetParent !== null || element.getClientRects().length > 0) || null;

      if (target && target !== document.body) {
        target.focus({ preventScroll: true });
        if ('setSelectionRange' in target) {
          const input = target as HTMLInputElement;
          const end = input.value?.length ?? 0;
          input.setSelectionRange(end, end);
        }
      }
    }, 0);
  }

  private isEditableElement(element: HTMLElement | null): boolean {
    return !!element && ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) && !element.hasAttribute('disabled') && !element.hasAttribute('readonly');
  }

  async removeInvoiceRow(index: number) {
    const row = this.invoiceItems[index];
    const label = row?.particulars ? `"${row.particulars}"` : 'this invoice item';
    const confirmed = await this.confirmation.confirm({
      title: 'Remove invoice item',
      message: `Remove ${label}?`,
      confirmText: 'Remove',
      cancelText: 'Cancel',
      type: 'warning'
    });
    if (!confirmed) {
      return;
    }

    this.invoiceItems.splice(index, 1);
    this.cdr.markForCheck();
    if (this.invoiceItems.length === 0) {
      this.addInvoiceRowLine();
    }
    this.recomputeCalculations();
    this.restoreFocusAfterRowChange();
  }

  onCustomerSelect() {
    if (this.conflictDetected && !this.isEditMode) {
      this.selectedCustomer = null;
      this.master.customer_id = null;
      return;
    }
    this.master.customer_id = this.selectedCustomer ? this.selectedCustomer.id : null;
  }

  checkInvoiceCodeConflict() {
    if (!this.master.invoice_no || this.isEditMode) return;
    if (this.conflictCheckTimer) clearTimeout(this.conflictCheckTimer);
    
    this.conflictCheckTimer = setTimeout(() => {
      this.http.get<any>(`http://localhost:3000/api/invoices/${encodeURIComponent(this.master.invoice_no)}`).subscribe({
        next: () => {
          this.conflictDetected = true;
          this.selectedCustomer = null;
          this.master.customer_id = null;
          this.showFeedback(`Invoice #${this.master.invoice_no} already exists. Choose another number.`, 'danger');
        },
        error: () => this.conflictDetected = false
      });
    }, 350);
  }

  scheduleRecompute() {
    if (this.recomputeTimer) clearTimeout(this.recomputeTimer);
    this.recomputeTimer = setTimeout(() => this.recomputeCalculations(), 120);
  }

  showFeedback(message: string, type: 'success' | 'danger' = 'danger') {
    this.feedbackMessage = message;
    this.feedbackType = type;
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => {
      this.feedbackMessage = '';
    }, 4000);
  }

  recomputeCalculations() {
    let q = 0; let totalAmt = 0; let gstCalculated = 0;
    this.invoiceItems.forEach(r => {
      const qty = Number(r.quantity) || 0;
      const rate = Number(r.price_unit) || 0;
      r.amount = qty * rate;
      const gstPercent = Number(r.gst_percent) || 18;
      r.gst_amount = (r.amount * gstPercent) / 100;
      q += qty;
      totalAmt += r.amount;
      gstCalculated += r.gst_amount;
    });

    this.master.total_qty = q;
    this.master.total_amount = totalAmt;
    this.master.gst_amount = gstCalculated;

    const aggregateRaw = totalAmt + gstCalculated;
    const terminalRounded = Math.round(aggregateRaw);
    
    this.master.total_value = terminalRounded;
    this.master.round_off = terminalRounded - aggregateRaw;
    this.master.amount_words = '';
  }

  commitAndCompileInvoice() {
    if (this.conflictDetected && !this.isEditMode) {
      return;
    }

    if (this.master.ship_to_type === 'same' && this.selectedCustomer) {
      this.master.ship_to_address = this.selectedCustomer.address;
      this.master.ship_to_phone = this.selectedCustomer.phone;
      this.master.ship_to_pan = this.selectedCustomer.pan;
    }

    const payloadMaster = { ...this.master, date: this.master.date };
    const bundle = { 
      master: payloadMaster, 
      items: this.invoiceItems.filter(item => item.particulars || item.quantity || item.price_unit) 
    };

    const request$ = this.isEditMode 
      ? this.http.put(`http://localhost:3000/api/invoices/${encodeURIComponent(this.originalInvoiceNo)}`, bundle)
      : this.http.post('http://localhost:3000/api/invoices', bundle);

    request$.subscribe({
      next: () => {
        this.showFeedback(this.isEditMode ? 'Invoice updated successfully.' : 'Invoice saved successfully.', 'success');
        this.clearFormState();
        this.clearQueryAndNavigateHistory();
      },
      error: (err) => this.showFeedback('Write operation rejected: ' + (err.error?.error || 'Unknown server error'), 'danger')
    });
  }

  clearFormState() {
    this.isEditMode = false;
    this.originalInvoiceNo = '';
    this.conflictDetected = false;
    this.master = { invoice_no: '', date: '', eway_bill: '', customer_id: null, ship_to_type: 'same', ship_to_address: '', ship_to_phone: '', ship_to_pan: '', transport_mode: '', vehicle_no: '', driver_name: '', sgst_p: 9, cgst_p: 9, total_qty: 0, total_amount: 0, gst_amount: 0, round_off: 0, total_value: 0, amount_words: '' };
    this.selectedCustomer = null;
    this.invoiceItems = [];
    this.setDefaultDate();
    this.fetchNextInvoiceIndexNumber();
    this.addInvoiceRowLine();
  }

  clearQueryAndNavigateHistory() {
    this.activeTab = 'history';
    this.fetchHistoricalInvoices();
  }

  fetchHistoricalInvoices() {
    this.http.get<any[]>('http://localhost:3000/api/invoices').subscribe({
      next: (res) => {
        this.historicalLogs = [...res].sort((a, b) => this.compareInvoiceNumbers(a.invoice_no, b.invoice_no));
        this.currentPage = 1;
      },
      error: (err) => console.error('History load failed:', err)
    });
  }

  async wipeInvoiceTraceLog(invNo: string) {
    const confirmed = await this.confirmation.confirm({
      title: 'Delete invoice',
      message: `Delete invoice "${invNo}" and its records?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) {
      return;
    }

    const previousLogs = [...this.historicalLogs];
    this.historicalLogs = this.historicalLogs.filter(inv => inv.invoice_no !== invNo);
    this.currentPage = Math.max(1, Math.min(this.currentPage, this.totalPages));

    this.http.delete(`http://localhost:3000/api/invoices/${encodeURIComponent(invNo)}`).subscribe({
      next: () => {},
      error: () => {
        this.historicalLogs = previousLogs;
        this.currentPage = Math.max(1, Math.min(this.currentPage, this.totalPages));
      }
    });
  }

  private compareInvoiceNumbers(aValue: string | number | null | undefined, bValue: string | number | null | undefined): number {
    const aRaw = String(aValue ?? '').trim();
    const bRaw = String(bValue ?? '').trim();

    const aNum = Number(aRaw.replace(/\D/g, ''));
    const bNum = Number(bRaw.replace(/\D/g, ''));

    const aHasNumber = Number.isFinite(aNum) && aNum >= 0;
    const bHasNumber = Number.isFinite(bNum) && bNum >= 0;

    if (aHasNumber && bHasNumber) {
      return bNum - aNum;
    }

    return bRaw.localeCompare(aRaw, undefined, { numeric: true, sensitivity: 'base' });
  }

  private updateTabFromUrl(url: string) {
    if (url.includes('/invoices/history')) {
      this.activeTab = 'history';
      this.fetchHistoricalInvoices();
    } else {
      this.activeTab = 'create';
    }
  }
}