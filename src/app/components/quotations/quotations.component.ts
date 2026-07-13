import { ChangeDetectorRef, Component, HostListener, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { NumberToWordsService } from '../../services/number-to-words.service';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ConfirmationService } from '../../services/confirmation.service';

@Component({
  selector: 'app-quotations',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './quotations.component.html',
  styleUrls: ['./quotations.component.css']
})
export class QuotationsComponent implements OnInit {
  customers: any[] = [];
  quoteCustomer: any = null;
  shipToType: 'same' | 'custom' = 'same';
  shipToCustomAddress = '';
  shipToCustomPhone = '';
  shipToCustomPan = '';
  quoteItems: any[] = [];
  tax = { sgst: 9, cgst: 9 };
  totals = { qty: 0, amount: 0, taxAmount: 0, finalValuation: 0 };
  quoteErrorMessage = '';
  private nextQuoteRowId = 0;

  company = {
    name: "S J SUPER BAG'S",
    tagline: 'MANUFACTURERS OF BAGS & POLYMERS',
    mainAddress: ['1/653/C/1 Opp Tamilnadu Housing Board, Maniyanoor Mainroad,'],
    addressLines: ['Amani Kondalampatty, Salem-636033'],
    phone: '+91 96555-55499',
    email: 'ajagathis12@gmail.com',
    gstin: '33BAPPJ8416H1ZJ'
  };

  constructor(
    private http: HttpClient,
    private numToWords: NumberToWordsService,
    private cdr: ChangeDetectorRef,
    private confirmation: ConfirmationService
  ) {}

  ngOnInit(): void {
    this.fetchCustomers();
    this.clearAllEntries();
  }

  @HostListener('window:app-refresh')
  onAppRefresh(): void {
    this.fetchCustomers();
  }

  fetchCustomers(): void {
    this.http.get<any[]>('http://localhost:3000/api/customers').subscribe({
      next: (res) => (this.customers = res),
      error: (err) => console.error('Failed to load customers:', err)
    });
  }

  get hasQuoteParticulars(): boolean {
    return this.quoteItems.some(item => item.particulars && item.particulars.trim() !== '');
  }

  clearAllEntries(): void {
    this.quoteCustomer = null;
    this.shipToType = 'same';
    this.shipToCustomAddress = '';
    this.shipToCustomPhone = '';
    this.shipToCustomPan = '';
    this.quoteItems = [];
    this.totals = { qty: 0, amount: 0, taxAmount: 0, finalValuation: 0 };
    this.quoteErrorMessage = '';
    this.appendQuoteRow();
  }

  private createQuoteItem(overrides: Partial<any> = {}): any {
    return {
      id: `quote-row-${Date.now()}-${this.nextQuoteRowId++}`,
      particulars: '',
      size: '',
      colour: '',
      quantity: null,
      unit: 'bags',
      price_unit: null,
      amount: 0,
      hsn_code: '',
      gst_percent: 18,
      gst_amount: 0,
      ...overrides
    };
  }

  trackByQuoteItem(index: number, item: any): string {
    return item?.id ?? `quote-row-${index}`;
  }

  appendQuoteRow(): void {
    this.quoteItems.push(this.createQuoteItem());
    this.cdr.markForCheck();
    this.computeTaxationTotals();
  }

  private restoreFocusAfterRowChange(): void {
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

  async removeQuoteRow(index: number): Promise<void> {
    if (this.quoteItems.length > 1) {
      const row = this.quoteItems[index];
      const label = row?.particulars ? `"${row.particulars}"` : 'this quotation item';
      const confirmed = await this.confirmation.confirm({
        title: 'Remove quotation item',
        message: `Remove ${label}?`,
        confirmText: 'Remove',
        cancelText: 'Cancel',
        type: 'warning'
      });
      if (!confirmed) {
        return;
      }
      this.quoteItems.splice(index, 1);
      this.cdr.markForCheck();
      this.computeTaxationTotals();
      this.restoreFocusAfterRowChange();
    } else {
      this.quoteErrorMessage = 'At least one item line entry must remain on the quotation form.';
      setTimeout(() => this.quoteErrorMessage = '', 4000);
    }
  }

  recalculateLine(index: number): void {
    const item = this.quoteItems[index];
    const qty = Number(item.quantity) || 0;
    const rate = Number(item.price_unit) || 0;
    item.amount = qty * rate;
    this.computeTaxationTotals();
  }

  computeTaxationTotals(): void {
    let rawQty = 0;
    let rawAmount = 0;

    let calculatedTax = 0;

    this.quoteItems.forEach((item) => {
      const qty = Number(item.quantity) || 0;
      const rate = Number(item.price_unit) || 0;
      item.amount = qty * rate;
      const gstPercent = Number(item.gst_percent) || 18;
      item.gst_amount = (item.amount * gstPercent) / 100;
      calculatedTax += item.gst_amount;
      rawQty += qty;
      rawAmount += item.amount;
    });

    const finalVal = Math.round(rawAmount + calculatedTax);

    this.totals = {
      qty: rawQty,
      amount: rawAmount,
      taxAmount: calculatedTax,
      finalValuation: finalVal
    };
  }

  generateQuotationPdf(): void {
    const logoImg = new Image();
    logoImg.src = './assets/logo.png';
    logoImg.crossOrigin = 'anonymous';

    logoImg.onload = () => {
      this.renderPdfLayout(logoImg);
    };

    logoImg.onerror = () => {
      console.warn("Could not load logo at './assets/logo.png'. Rendering fallback layout.");
      this.renderPdfLayout(null);
    };
  }

  private renderPdfLayout(logoImgElement: HTMLImageElement | null): void {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    const docWidth = doc.internal.pageSize.width; // 210mm
    const docHeight = doc.internal.pageSize.height; // 297mm
    const leftMargin = 12;
    const rightMargin = 12;
    const usableWidth = docWidth - leftMargin - rightMargin; // 186mm

    const deepBlack = '#000000';
    const lightFillBg = '#faf9f8';
    const lightFillBg1 = '#da8d29';
    const lightFillBg2 = '#dbd29d';
    const lightFillBg3 = '#b2c091';
    const borderGray = '#201e1e';

    const billName = this.quoteCustomer?.name || '';
    const billAddress = this.quoteCustomer?.address || '';
    const billPhone = this.quoteCustomer?.phone || '';
    const billPan = this.quoteCustomer?.pan || '';
    const shipAddressTarget = this.shipToType === 'same' ? billAddress : (this.shipToCustomAddress || '');
    const shipPhoneTarget = this.shipToType === 'same' ? billPhone : (this.shipToCustomPhone || '');
    const shipPanTarget = this.shipToType === 'same' ? billPan : (this.shipToCustomPan || '');

    // ==========================================
    // 1. BRAND PROFILE HEADER & INCREASED LOGO
    // ==========================================
    const headerCenterX = docWidth - rightMargin / 2;

    if (logoImgElement) {
      const logoX = 20;
      const logoY = 4.5;
      const logoW = 36;
      const logoH = 38;
      doc.addImage(logoImgElement, 'png', logoX, logoY, logoW, logoH);
    }

    doc.setTextColor(deepBlack);
    doc.setFont('Gotham', 'bold');
    doc.setFontSize(21);
    doc.text(this.company.name, docWidth - rightMargin - 1, 15, { align: 'right' });

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(deepBlack);
    doc.text(this.company.tagline, docWidth - rightMargin - 1, 20, { align: 'right' });
    doc.text(this.company.mainAddress.join(', '), docWidth - rightMargin - 1, 25, { align: 'right' });
    doc.text(this.company.addressLines.join(', '), docWidth - rightMargin - 1, 30, { align: 'right' });
    doc.text(`GSTIN: ${this.company.gstin}`, docWidth - rightMargin - 1, 35, { align: 'right' });
    doc.text(`Phone: ${this.company.phone} Email: ${this.company.email}`, docWidth - rightMargin - 1, 40, { align: 'right' });

    const currentDateString = this.formatDateToDDMMYYYY(new Date());

    // Light Gray "QUOTATION" Shaded Header Block
    const titleBoxWidth = 45;
    const titleBoxHeight = 9;
    const titleBoxX = docWidth - rightMargin - titleBoxWidth;
    const titleBoxY = 11;

    // ==========================================
    // 2. STABLE BILL TO & SHIP TO ALIGNMENT
    // ==========================================
    const cardsY = 44;
    const cardHeight = 34; // Expanded height for alignment buffer
    const shipToCardHeight = 22;
    const termsBoxHeight = 58;
    const cardWidth = (usableWidth - 5) / 2;

    // --- BILL TO CARD (Left Side, Top) ---
    doc.setFillColor('#ffffff');
    doc.setDrawColor(borderGray);
    doc.setLineWidth(0.2);
    doc.roundedRect(leftMargin, cardsY, cardWidth, cardHeight, 1, 1, 'FD');
    doc.setFillColor(lightFillBg1);
    doc.roundedRect(leftMargin, cardsY, cardWidth, 6, 1, 1, 'FD');
    doc.rect(leftMargin, cardsY + 4, cardWidth, 2, 'F');

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(deepBlack);
    doc.text('BILL TO', leftMargin + 4, cardsY + 4.2);

    // --- RIGHT SIDE: QUOTATION HEADER & TERMS & CONDITIONS BOX ---
    const termsBoxX = leftMargin + cardWidth + 5;
    const quotationHeaderHeight = 8;
    const quotationHeaderY = cardsY;
    const termsBoxY = cardsY + quotationHeaderHeight + 3;
    const reducedTermsBoxHeight = 47;

    // Quotation Header Box
    doc.setFillColor(lightFillBg1);
    doc.setDrawColor(borderGray);
    doc.setLineWidth(0.2);
    doc.roundedRect(termsBoxX, quotationHeaderY, cardWidth, quotationHeaderHeight, 1, 1, 'FD');

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(deepBlack);
    doc.text('QUOTATION', termsBoxX + 4, quotationHeaderY + 5.5);

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(11);
    doc.text('||           Date: ' + currentDateString, docWidth - rightMargin - 4, quotationHeaderY + 5.5, { align: 'right' });

    // Terms & Conditions Box (Reduced Height)
    doc.setFillColor('#ffffff');
    doc.setDrawColor(borderGray);
    doc.setLineWidth(0.2);
    doc.roundedRect(termsBoxX, termsBoxY, cardWidth, reducedTermsBoxHeight, 1, 1, 'FD');
    doc.setFillColor(lightFillBg1);
    doc.roundedRect(termsBoxX, termsBoxY, cardWidth, 6, 1, 1, 'FD');
    doc.rect(termsBoxX, termsBoxY + 4, cardWidth, 2, 'F');

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(deepBlack);
    doc.text('Terms & Conditions', termsBoxX + 4, termsBoxY + 4.2);

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(deepBlack);
    doc.text('• Price details are valid for 10 days', termsBoxX + 4, termsBoxY + 14);
    doc.text('• Same day delivery is possible', termsBoxX + 4, termsBoxY + 22);
    doc.text('• Advance payment is acceptable', termsBoxX + 4, termsBoxY + 30);
    doc.text('• Online payment is acceptable', termsBoxX + 4, termsBoxY + 38);


    doc.setFontSize(8.5);
    doc.setFont('Helvetica', 'normal');
    doc.text('Name:', leftMargin + 4, cardsY + 11);
    doc.setFont('Helvetica', 'bold');
    doc.text(billName, leftMargin + 18, cardsY + 11);

    doc.setFont('Helvetica', 'normal');
    doc.text('Address:', leftMargin + 4, cardsY + 15.5);
    const billAddressLines = doc.splitTextToSize(billAddress, cardWidth - 21);
    doc.text(billAddressLines, leftMargin + 18, cardsY + 15.5);

    const billDetailY = cardsY + 16.5 + (billAddressLines.length * 3.5);
    doc.text('Phone:', leftMargin + 4, Math.min(billDetailY, cardsY + 25.5));
    doc.text(billPhone, leftMargin + 18, Math.min(billDetailY, cardsY + 25.5));

    doc.text('GSTIN:', leftMargin + 4, Math.min(billDetailY + 4, cardsY + 29.5));
    doc.text(this.quoteCustomer?.gstin || '', leftMargin + 18, Math.min(billDetailY + 4, cardsY + 29.5));

    doc.text('PAN:', leftMargin + 4, Math.min(billDetailY + 8, cardsY + 33.5));
    doc.setFont('Helvetica', 'normal');
    doc.text(billPan, leftMargin + 18, Math.min(billDetailY + 8, cardsY + 33.5));

    // --- SHIP TO CARD (Left Side, Bottom) ---

    const shipToY = cardsY + cardHeight + 3;
    
    doc.setFillColor('#ffffff');
    doc.setDrawColor(borderGray);
    doc.setLineWidth(0.2);
    doc.roundedRect(leftMargin, shipToY, cardWidth, shipToCardHeight, 1, 1, 'FD');
    doc.setFillColor(lightFillBg1);
    doc.roundedRect(leftMargin, shipToY, cardWidth, 6, 1, 1, 'FD');
    doc.rect(leftMargin, shipToY + 4, cardWidth, 2, 'F');

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(deepBlack);
    doc.text('SHIP TO', leftMargin + 4, shipToY + 3.7);

    doc.setFontSize(8.5);
    doc.setFont('Helvetica', 'normal');
    doc.text('Address:', leftMargin + 4, shipToY + 11);
    const shipAddressLines = doc.splitTextToSize(shipAddressTarget, cardWidth - 21);
    doc.text(shipAddressLines, leftMargin + 18, shipToY + 11);

    const shipPhoneY = shipToY + 11 + (shipAddressLines.length * 3.5);
    doc.text('Phone:', leftMargin + 4, Math.min(shipPhoneY, shipToY + 25.5));
    doc.text(shipPhoneTarget, leftMargin + 18, Math.min(shipPhoneY, shipToY + 25.5));

    // ==========================================
    // 3. TABLE MATRIX (NO BORDERS FOR BLANK ROWS)
    // ==========================================
    const tableStartY = shipToY + shipToCardHeight + 3;
    const tableRows = [];
    let totalQty = 0;
    let totalAmount = 0;

    // Parse only real active items into the table row mapping loop array
    for (let i = 0; i < this.quoteItems.length; i++) {
      const item = this.quoteItems[i];
      const itemQty = Number(item.quantity) || 0;
      const itemAmount = itemQty * (Number(item.price_unit) || 0);
      totalQty += itemQty;
      totalAmount += itemAmount;

      tableRows.push([
        (i + 1).toString(),
        item.particulars || '',
        item.hsn_code || '',
        item.size || '',
        item.colour || '',
        item.quantity !== null && item.quantity !== undefined ? item.quantity.toString() : '',
        item.unit || 'bags',
        item.price_unit !== null && item.price_unit !== undefined ? Number(item.price_unit).toFixed(2) : '',
        `${item.gst_amount ? Number(item.gst_amount).toFixed(2) : '0.00'} (${item.gst_percent !== null && item.gst_percent !== undefined ? Number(item.gst_percent).toFixed(0) : '18'}%)`,
        item.quantity !== null && item.price_unit !== null ? itemAmount.toFixed(2) : '0.00'
      ]);
    }

    const minRows = 12;
    for (let i = tableRows.length; i < minRows; i++) {
      tableRows.push(['', '', '', '', '', '', '', '', '', '', '']);
    }

    tableRows.push([
      '',
      '',
      '',
      '',
      'Total Qty',
      totalQty.toString(),
      '',
      '',
      'Total Amount',
      totalAmount.toFixed(2)
    ]);

    const summaryRowIndex = tableRows.length - 1;

    autoTable(doc, {
      startY: tableStartY,
      margin: { left: leftMargin, right: rightMargin },
      head: [['S.No', 'Particulars', 'HSN', 'Size', 'Colour', 'Qty', 'Unit', 'Rate', 'GST', 'Amount']],
      body: tableRows,
      theme: 'plain',
      styles: {
        font: 'Helvetica',
        fontSize: 8.2,
        cellPadding: 1.3,
        lineColor: borderGray,
        lineWidth: 0.15,
        textColor: deepBlack,
        valign: 'middle',
        halign: 'center'
      },
      headStyles: {
        fillColor: lightFillBg1,
        textColor: deepBlack,
        fontStyle: 'bold',
        lineWidth: 0.2,
        lineColor: borderGray,
        fontSize: 8.2
      },
      columnStyles: {
        0: { cellWidth: 'auto', halign: 'center' },
        1: { cellWidth: 'auto', halign: 'left' },
        2: { cellWidth: 'auto', halign: 'center' },
        3: { cellWidth: 'auto', halign: 'center' },
        4: { cellWidth: 'auto', halign: 'center' },
        5: { cellWidth: 'auto', halign: 'center' },
        6: { cellWidth: 'auto', halign: 'center' },
        7: { cellWidth: 'auto', halign: 'center' },
        8: { cellWidth: 24, halign: 'right' },
        9: { cellWidth: 'auto', halign: 'right' },
        10: { cellWidth: 'auto', halign: 'center' }
      },
      didParseCell: (data) => {
        data.cell.styles.minCellHeight = 7.0;
        // Remove horizontal borders from data rows, keep vertical
        if (data.section === 'body' && data.row.index !== summaryRowIndex) {
          data.cell.styles.lineWidth = { top: 0, right: 0.15, bottom: 0, left: 0.15 };
          data.cell.styles.lineColor = borderGray;
        }
        // Keep borders on summary row
        if (data.row.index === summaryRowIndex) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = '#f8f9fa';
          data.cell.styles.lineColor = borderGray;
          data.cell.styles.lineWidth = { top: 0.2, right: 0.15, bottom: 0.2, left: 0.15 };
          if (data.column.index === 5 || data.column.index === 8 || data.column.index === 9) {
            data.cell.styles.halign = 'right';
          }
        }
      }
    });

    const finalTableY = (doc as any).lastAutoTable.finalY || 85;
    // ==========================================
    // 4. BALANCED LAYOUT OUTER WRAPPER RECTANGLE
    // ==========================================
    // Breakdown Y: base position but adjust dynamically so bottom blocks always fit A4
    const extraYOffset = 5; // adjusted to match provided PDF reference
    // let breakdownY = docHeight - 52 + extraYOffset;
    let totalsBoxY = docHeight - 76 + extraYOffset;

    // Reserve space measurements for totals and footer
    const totalsBoxHeight = 32;
    const footerBlockHeight = 24;
    let footerGapOffset = 5; // reduced gap for better spacing without overlap
    const footerNoteHeight = 7; // "Thank you" note
    const bottomLimit = docHeight - rightMargin; // safe bottom boundary
    

    // Calculate required space below the table and reduce gap if necessary
    const requiredBelow = totalsBoxHeight + footerGapOffset + footerBlockHeight + footerNoteHeight + 4;
    const overflow = (finalTableY + requiredBelow) - bottomLimit;
    if (overflow > 0) {
      const maxReduce = Math.max(0, footerGapOffset - 8); // don't reduce gap below 8mm
      const reduceAmount = Math.min(overflow + 2, maxReduce);
      footerGapOffset = Math.max(8, footerGapOffset - reduceAmount);

      // If still overflowing after reducing gap, nudge breakdownY upward (closer to table)
      const remainingOverflow = (finalTableY + (totalsBoxHeight + footerGapOffset + footerBlockHeight + footerNoteHeight + 4)) - bottomLimit;
      if (remainingOverflow > 0) {
        totalsBoxY = Math.max(finalTableY + 8, totalsBoxY - (remainingOverflow + 2));
      }
    }

    doc.setDrawColor(borderGray);
    doc.setLineWidth(0.15);
    doc.rect(leftMargin, finalTableY, usableWidth, Math.max(2, totalsBoxY - finalTableY));

    // ==========================================
    // 5. SUB-TOTALS BOX
    // ==========================================
    const splitWidth = (usableWidth - 5) / 2;
    const totalsCardX = leftMargin + splitWidth + 5;
    const leftTextWidth = splitWidth;

    doc.setFillColor(lightFillBg);
    doc.setDrawColor(borderGray);
    doc.setLineWidth(0.2);
    doc.roundedRect(totalsCardX, totalsBoxY, splitWidth, 32, 1, 1, 'FD');

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(deepBlack);

    const labelX = totalsCardX + 4;
    const rightValueX = docWidth - rightMargin - 4;

    const subtotalVal = Number(this.totals.amount) || totalAmount || 0;
    const gstAmount = Number(this.totals.taxAmount) || 0;
    
    // Check if all items have same GST percentage
    const gstPercentages = this.quoteItems.map((item: any) => Number(item.gst_percent) || 18);
    const uniqueGstPercentages = [...new Set(gstPercentages)];
    const singleGstPercent = uniqueGstPercentages.length === 1 ? uniqueGstPercentages[0] : null;

    doc.text('Subtotal:', labelX, totalsBoxY + 6.5);
    doc.text(`${subtotalVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightValueX, totalsBoxY + 6.5, { align: 'right' });

    if (singleGstPercent && (singleGstPercent === 18 || singleGstPercent === 9)) {
      const cgstAmount = gstAmount / 2;
      const sgstAmount = gstAmount / 2;
      doc.text(`CGST (${singleGstPercent / 2}%)`, labelX, totalsBoxY + 13);
      doc.text(`${cgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightValueX, totalsBoxY + 13, { align: 'right' });
      doc.text(`SGST (${singleGstPercent / 2}%)`, labelX, totalsBoxY + 18);
      doc.text(`${sgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightValueX, totalsBoxY + 18, { align: 'right' });
    } else {
      doc.text('GST Amount:', labelX, totalsBoxY + 15);
      doc.text(`${gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightValueX, totalsBoxY + 15, { align: 'right' });
    }

    const roundOffY = singleGstPercent && (singleGstPercent === 18 || singleGstPercent === 9) ? totalsBoxY + 23 : totalsBoxY + 23;
    doc.text('Round Off:', labelX, roundOffY);
    doc.text('0.00', rightValueX, roundOffY, { align: 'right' });

    const dividerY = singleGstPercent && (singleGstPercent === 18 || singleGstPercent === 9) ? totalsBoxY + 25 : totalsBoxY + 25;
    const totalPayableY = singleGstPercent && (singleGstPercent === 18 || singleGstPercent === 9) ? totalsBoxY + 30.2 : totalsBoxY + 30.2;
    
    doc.setDrawColor(borderGray);
    doc.line(totalsCardX, dividerY, docWidth - rightMargin, dividerY + 0.1);

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(deepBlack);
    doc.text('Total Payable:', labelX, totalPayableY);
    doc.text(`${(Number(this.totals.finalValuation) || subtotalVal + gstAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightValueX, totalPayableY, { align: 'right' });

    // Amount in words
    doc.setFillColor(lightFillBg);
    doc.setDrawColor(borderGray);
    doc.roundedRect(leftMargin, totalsBoxY, splitWidth, 32, 1, 1, 'FD');

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(deepBlack);
    doc.text('Amount in Words : ', leftMargin + 4, totalsBoxY + 6.5);

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(deepBlack);
    let wordsCalculated = this.fallbackManualWordCalculation(Number(this.totals.finalValuation) || subtotalVal || 0);
    const wordsSplit = doc.splitTextToSize(`${wordsCalculated} Only`, leftTextWidth - 8);
    doc.text(wordsSplit, leftMargin + 4, totalsBoxY + 13);

    // ==========================================
    // 6. BOTTOM PANELS LOCK (BANK & SIGNATURE)
    // ==========================================
    // const footerBlocksY = totalsBoxY + footerGapOffset;
    const footerBlockWidth = (usableWidth - 5) / 2;

    let footerBlocksY = docHeight - 40 + extraYOffset;

    // Bank Details
    doc.setFillColor('#ffffff');
    doc.setDrawColor(borderGray);
    doc.setLineWidth(0.2);
    doc.roundedRect(leftMargin, footerBlocksY, footerBlockWidth, footerBlockHeight, 1, 1, 'FD');
    doc.setFillColor(lightFillBg1);
    doc.roundedRect(leftMargin, footerBlocksY, footerBlockWidth, 6, 1, 1, 'FD');
    doc.rect(leftMargin, footerBlocksY + 4, footerBlockWidth, 2, 'F');

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(deepBlack);
    doc.text('Bank Details', leftMargin + 4, footerBlocksY + 4);

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(deepBlack);
    doc.text(`Beneficiary: ${this.company.name}`, leftMargin + 4, footerBlocksY + 10);
    doc.text('Account No: 1785 1350 0000 0451', leftMargin + 4, footerBlocksY + 14);
    doc.text('Bank: KARUR VYSYA BANK', leftMargin + 4, footerBlocksY + 18);
    doc.text('IFSC: KVBL0001785', leftMargin + 4, footerBlocksY + 22);

    // Signatory Area
    const signX = leftMargin + footerBlockWidth + 5;

    doc.setFillColor('#ffffff');
    doc.roundedRect(signX, footerBlocksY, footerBlockWidth, footerBlockHeight, 1, 1, 'FD');

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(deepBlack);
    doc.text(`For ${this.company.name}`, signX + (footerBlockWidth / 2), footerBlocksY + 4, { align: 'center' });

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(deepBlack);
    doc.text('Authorised Signatory', signX + (footerBlockWidth / 2), footerBlocksY + 20, { align: 'center' });

    // Thanks Footer Note
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(deepBlack);
    doc.text('Thank you for your business !!', docWidth / 2, footerBlocksY + footerBlockHeight + 5, { align: 'center' });

    const fileClientName = (this.quoteCustomer?.name || 'new_customer').replace(/[^a-z0-9]/gi, '_').toLowerCase();
    doc.save(`quotation_${fileClientName}.pdf`);
  }

  private formatDateToDDMMYYYY(dateValue: string | Date | null | undefined): string {
    if (!dateValue) return '';
    const parsed = dateValue instanceof Date ? dateValue : new Date(dateValue);

    if (Number.isNaN(parsed.getTime())) {
      const normalized = String(dateValue).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
        const [year, month, day] = normalized.split('-');
        return `${day}-${month}-${year}`;
      }
      if (/^\d{2}-\d{2}-\d{4}$/.test(normalized)) {
        return normalized;
      }
      return normalized;
    }

    const day = String(parsed.getDate()).padStart(2, '0');
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const year = parsed.getFullYear();
    return `${day}-${month}-${year}`;
  }

  private fallbackManualWordCalculation(num: number): string {
    if (num === 0) return 'Zero Rupees';
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
                  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const parseLessThanThousand = (v: number): string => {
      if (v < 20) return ones[v];
      const remainder = v % 10;
      if (v < 100) return tens[Math.floor(v / 10)] + (remainder ? ' ' + ones[remainder] : '');
      return ones[Math.floor(v / 100)] + ' Hundred' + (v % 100 !== 0 ? ' and ' + parseLessThanThousand(v % 100) : '');
    };

    let words = '';
    let rem = Math.round(num);

    if (rem >= 10000000) {
      words += parseLessThanThousand(Math.floor(rem / 10000000)) + ' Crore ';
      rem %= 10000000;
    }
    if (rem >= 100000) {
      words += parseLessThanThousand(Math.floor(rem / 100000)) + ' Lakh ';
      rem %= 100000;
    }
    if (rem >= 1000) {
      words += parseLessThanThousand(Math.floor(rem / 1000)) + ' Thousand ';
      rem %= 1000;
    }
    if (rem > 0) {
      words += parseLessThanThousand(rem);
    }

    return words.trim() + ' Rupees';
  }
}