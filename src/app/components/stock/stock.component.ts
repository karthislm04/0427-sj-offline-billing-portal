import { ChangeDetectorRef, Component, HostListener, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ConfirmationService } from '../../services/confirmation.service';

@Component({
  selector: 'app-stock',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './stock.component.html',
  styleUrls: ['./stock.component.css']
})
export class StockComponent implements OnInit {
  liveStock: any[] = [];
  entryRows: any[] = [];
  editSno: number | null = null;
  editData: any = {};
  private nextEntryRowId = 0;

  constructor(private http: HttpClient, private cdr: ChangeDetectorRef, private confirmation: ConfirmationService) {}

  ngOnInit() {
    this.resetFormGrid();
    this.fetchStock();
  }

  @HostListener('window:app-refresh')
  onAppRefresh() {
    this.fetchStock();
  }

  private createEntryRow(overrides: Partial<any> = {}): any {
    return {
      id: `stock-entry-${Date.now()}-${this.nextEntryRowId++}`,
      size: '',
      colour: '',
      quantity: null,
      rate: null,
      gstType: '18',
      manualGst: null,
      ...overrides
    };
  }

  resetFormGrid() {
    this.entryRows = [this.createEntryRow()];
  }

  trackByEntryRow(index: number, item: any): string {
    return item?.id ?? `stock-entry-${index}`;
  }

  trackByStockItem(index: number, stock: any): number {
    return stock?.sno ?? index;
  }

  addNewRow() {
    this.entryRows.push(this.createEntryRow());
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

  removeEntryRow(index: number) {
    this.entryRows.splice(index, 1);
    this.cdr.markForCheck();
    this.restoreFocusAfterRowChange();
  }

  onGstTypeChange(index: number) {
    if (this.entryRows[index].gstType !== 'manual') {
      this.entryRows[index].manualGst = null;
    }
  }

  fetchStock() {
    this.http.get<any[]>('http://localhost:3000/api/stock').subscribe(res => {
      this.liveStock = res.sort((a, b) => (a.sno || 0) - (b.sno || 0));
    });
  }

  submitBulkStock() {
    const payloads = this.entryRows.map(r => ({
      size: r.size,
      colour: r.colour,
      quantity: r.quantity || 0,
      rate: r.rate || 0,
      gst: r.gstType === 'manual' ? String(r.manualGst) : String(r.gstType)
    }));

    this.http.post('http://localhost:3000/api/stock/bulk', payloads).subscribe(() => {
      const insertedItems = payloads.map((entry, index) => ({
        sno: Date.now() + index,
        size: entry.size,
        colour: entry.colour,
        quantity: entry.quantity,
        rate: entry.rate,
        gst: entry.gst
      }));
      this.liveStock = [...insertedItems, ...this.liveStock].sort((a, b) => (a.sno || 0) - (b.sno || 0));
      this.resetFormGrid();
    });
  }

  startInlineEdit(stock: any) {
    this.editSno = stock.sno;
    this.editData = { ...stock };
  }

  cancelInlineEdit() {
    this.editSno = null;
  }

  saveInlineEdit() {
    this.http.put(`http://localhost:3000/api/stock/${this.editSno}`, this.editData).subscribe(() => {
      this.liveStock = this.liveStock.map(item => item.sno === this.editSno ? { ...item, ...this.editData } : item);
      this.editSno = null;
      this.editData = {};
    });
  }

  async deleteStock(sno: number) {
    const target = this.liveStock.find(item => item.sno === sno);
    const itemLabel = target ? `${target.size || 'this item'} / ${target.colour || ''}`.trim() : 'this stock entry';
    const confirmed = await this.confirmation.confirm({
      title: 'Delete stock entry',
      message: `Delete ${itemLabel}?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      type: 'danger'
    });
    if (!confirmed) {
      return;
    }

    this.editSno = null;
    this.editData = {};
    const previousStock = [...this.liveStock];
    this.liveStock = this.liveStock.filter(item => item.sno !== sno);
    this.cdr.detectChanges();

    this.http.delete(`http://localhost:3000/api/stock/${sno}`).subscribe({
      next: () => {},
      error: () => {
        this.liveStock = previousStock;
        this.cdr.detectChanges();
      }
    });
  }
}