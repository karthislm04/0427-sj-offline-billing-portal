import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { NumberToWordsService } from '../../services/number-to-words.service';
import { IpcService } from '../../services/ipc.service';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { text } from 'express';

@Component({
  selector: 'app-view-invoice',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './view-invoice.component.html',
  styleUrls: ['./view-invoice.component.css']
})
export class ViewInvoiceComponent implements OnInit {
  invoiceNoString = '';
  dataset: any = null;
  stateModifierActive = false;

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
    private route: ActivatedRoute, 
    private http: HttpClient, 
    private router: Router, 
    private words: NumberToWordsService, 
    private ipc: IpcService
  ) {}

  ngOnInit() {
    // Capture snapshot parameters checking both casings safely
  const initialInvoice = 
    this.route.snapshot.paramMap.get('invoiceNo') || 
    this.route.snapshot.paramMap.get('invoice_no') || 
    this.route.snapshot.queryParamMap.get('invoiceNo') || '';
  
  this.setInvoiceNo(initialInvoice);

  // Monitor subsequent parameter updates dynamically
  this.route.paramMap.subscribe(params => {
    const routeInvoice = params.get('invoiceNo') || params.get('invoice_no') || '';
    if (routeInvoice && routeInvoice !== this.invoiceNoString) {
      this.setInvoiceNo(routeInvoice);
    }
  });
  }

  setInvoiceNo(invNo: string) {
    this.invoiceNoString = invNo;
    if (this.invoiceNoString) {
      this.fetchInvoiceDataPacket();
    }
  }

  fetchInvoiceDataPacket() {
    const safeInvoiceNo = encodeURIComponent(this.invoiceNoString);
    this.http.get<any>(`http://localhost:3000/api/invoices/by-number?invoiceNo=${safeInvoiceNo}`).subscribe({
      next: (res) => {
        this.dataset = {
          ...res,
          items: res.items || res.invoice_items || []
        };
      },
      error: (err) => {
        console.error('Failed to load target invoice dataset:', err);
        alert('Error fetching target invoice records.');
      }
    });
  }

  formatDisplayDate(dateValue: string | null | undefined): string {
    if (!dateValue) return 'N/A';
    const date = new Date(dateValue);
    if (isNaN(date.getTime())) {
      const parts = String(dateValue).split('-');
      if (parts.length === 3) {
        return `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
      return String(dateValue);
    }
    return date.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  get customerName(): string {
    return this.dataset?.invoice?.customer_name || this.dataset?.invoice?.name || 'Customer';
  }

  get shipToAddress(): string {
    if (!this.dataset?.invoice) return 'N/A';
    return this.dataset.invoice.ship_to_type === 'same'
      ? (this.dataset.invoice.customer_address || 'N/A')
      : (this.dataset.invoice.ship_to_address || 'N/A');
  }

  get shipToPhone(): string {
    if (!this.dataset?.invoice) return 'N/A';
    return this.dataset.invoice.ship_to_type === 'same'
      ? (this.dataset.invoice.customer_phone || 'N/A')
      : (this.dataset.invoice.ship_to_phone || 'N/A');
  }

  get shipToPan(): string {
    if (!this.dataset?.invoice) return 'N/A';
    return this.dataset.invoice.ship_to_type === 'same'
      ? (this.dataset.invoice.customer_pan || 'N/A')
      : (this.dataset.invoice.ship_to_pan || 'N/A');
  }

  get itemRows(): any[] {
    return this.dataset?.items || this.dataset?.invoice_items || [];
  }

  get totalQty(): number {
    return this.itemRows.reduce((sum: number, item: any) => sum + (Number(item.quantity) || 0), 0);
  }

  get subtotalValue(): number {
    return this.itemRows.reduce((sum: number, item: any) => sum + this.getItemAmount(item), 0);
  }

  get gstAmountValue(): number {
    return Number(this.dataset?.invoice?.gst_amount) || 0;
  }

  get singleGstPercent(): number | null {
    const percentages = this.itemRows.map((item: any) => Number(item.gst_percent) || 18);
    const unique = [...new Set(percentages)];
    return unique.length === 1 ? unique[0] : null;
  }

  get cgstAmount(): number {
    return this.gstAmountValue / 2;
  }

  get sgstAmount(): number {
    return this.gstAmountValue / 2;
  }

  get totalValue(): number {
    return Number(this.dataset?.invoice?.total_value) || (this.subtotalValue + this.gstAmountValue);
  }

  getFillerRows(): any[] {
    const rows = 12 - this.itemRows.length;
    return Array.from({ length: rows > 0 ? rows : 0 });
  }

  getItemAmount(item: any): number {
    return ((Number(item.quantity) || 0) * (Number(item.price_unit) || 0)) || (Number(item.amount) || 0);
  }

  getAmountInWords(): string {
    let wordsCalculated = this.dataset?.invoice?.amount_words || '';
    if (!wordsCalculated || wordsCalculated === 'Zero Rupees') {
      wordsCalculated = this.fallbackManualWordCalculation(Number(this.dataset?.invoice?.total_value) || this.subtotalValue || 0);
    }
    return wordsCalculated;
  }

  /**
   * Generates a structural pixel-perfect TAX INVOICE matching the quotation layout.
   * Loads logo first from standard assets path prior to rendering viewport layers.
   */
  downloadInvoicePdf(): void {
    if (!this.dataset || !this.dataset.invoice) {
      alert('Invoice dataset not fully loaded.');
      return;
    }

    const logoImg = new Image();
    logoImg.src = './assets/logo.png';
    logoImg.crossOrigin = 'anonymous';

    logoImg.onload = () => {
      this.renderInvoiceLayout(logoImg);
    };

    logoImg.onerror = () => {
      console.warn("Could not find corporate logo at './assets/logo.png'. Defaulting to text layout.");
      this.renderInvoiceLayout(null);
    };
  }

  private renderInvoiceLayout(logoImgElement: HTMLImageElement | null): void {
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
    const lightFillBg1 = '#ccc236';
    const borderGray = '#201e1e';

    const inv = this.dataset.invoice;
    const items = this.dataset.items || this.dataset.invoice_items || [];

    const formattedDate = this.parseInvoiceDate(inv.date);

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

    const currentDateString = this.formatDisplayDate(inv.date || new Date());

    // Light Gray "TAX INVOICE" Shaded Header Block
    // const titleBoxWidth = 45;
    // const titleBoxHeight = 8;
    // const titleBoxX = docWidth - rightMargin - titleBoxWidth;
    // const titleBoxY = 12;

    // doc.setFillColor(lightFillBg1);
    // doc.setDrawColor(borderGray);
    // doc.setLineWidth(0.2);
    // doc.roundedRect(titleBoxX, titleBoxY, titleBoxWidth, titleBoxHeight, 1, 1, 'FD');

    // doc.setFont('Helvetica', 'bold');
    // doc.setFontSize(13);
    // doc.setTextColor(deepBlack);
    // doc.text('TAX INVOICE', titleBoxX + (titleBoxWidth / 2), titleBoxY + 6, { align: 'center' });

    // // Document Meta (Phone on right side)
    // doc.setFont('Helvetica', 'normal');
    // doc.setFontSize(9);
    // doc.setTextColor(deepBlack);
    // doc.text(`Phone: ${this.company.phone}`, docWidth - rightMargin - 5, 25, { align: 'right' });
    // doc.text(`Date: ${formattedDate}`, docWidth - rightMargin - 8, 30, { align: 'right' });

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

    const billName = inv.customer_name || inv.name || '';
    const billAddress = inv.customer_address || '';
    const billPhone = inv.customer_phone || '';
    const billPan = inv.customer_pan || '';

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
    doc.text(inv.customer_gstin || inv.gstin || '', leftMargin + 18, Math.min(billDetailY + 4, cardsY + 29.5));

    doc.text('PAN:', leftMargin + 4, Math.min(billDetailY + 8, cardsY + 33.5));
    doc.setFont('Helvetica', 'normal');
    doc.text(billPan, leftMargin + 18, Math.min(billDetailY + 8, cardsY + 33.5));

    // --- RIGHT SIDE: INVOICE DETAILS BOX ---
    const termsBoxX = leftMargin + cardWidth + 5;
    doc.setFillColor('#ffffff');
    doc.setDrawColor(borderGray);
    doc.setLineWidth(0.2);
    doc.roundedRect(termsBoxX, cardsY, cardWidth, termsBoxHeight, 1, 1, 'FD');
    doc.setFillColor(lightFillBg1);
    doc.roundedRect(termsBoxX, cardsY, cardWidth, 6, 1, 1, 'FD');
    doc.rect(termsBoxX, cardsY + 4, cardWidth, 2, 'F');

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(deepBlack);
    doc.text('Invoice Details', termsBoxX + 4, cardsY + 4.2);

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(deepBlack);
    doc.text(`Invoice No.: ${inv.invoice_no || ''}`, termsBoxX + 4, cardsY + 14);
    doc.text(`Invoice Date: ${formattedDate}`, termsBoxX + 4, cardsY + 22);
    doc.text(`E-Way Bill: ${inv.eway_bill || ''}`, termsBoxX + 4, cardsY + 30);
    doc.text(`Transport: ${inv.transport_mode || ''}`, termsBoxX + 4, cardsY + 38);
    doc.text(`Vehicle No.: ${inv.vehicle_no || ''}`, termsBoxX + 4, cardsY + 46);
    doc.text(`Driver Name: ${inv.driver_name || ''}`, termsBoxX + 4, cardsY + 54);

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
    doc.text('SHIP TO', leftMargin + 4, shipToY + 4.5);

    doc.setFontSize(8.5);
    doc.setFont('Helvetica', 'normal');
    doc.text('Address:', leftMargin + 4, shipToY + 11);
    const shipAddressTarget = inv.ship_to_type === 'same' ? (inv.customer_address || '') : (inv.ship_to_address || '');
    const shipAddressLines = doc.splitTextToSize(shipAddressTarget, cardWidth - 21);
    doc.text(shipAddressLines, leftMargin + 18, shipToY + 11);
    const shipPhoneTarget = inv.ship_to_type === 'same' ? (inv.customer_phone || '') : (inv.ship_to_phone || '');
    const phoneY = shipToY + 11 + shipAddressLines.length * 3.5;
    doc.text('Phone:', leftMargin + 4, phoneY);
    doc.text(shipPhoneTarget, leftMargin + 18, phoneY);

    // ==========================================
    // 3. TABLE MATRIX (NO BORDERS FOR BLANK ROWS)
    // ==========================================
    const tableStartY = shipToY + shipToCardHeight + 3;
    const tableRows = [];
    let totalQty = 0;
    let totalAmount = 0;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const itemQty = Number(item.quantity) || 0;
      const itemAmount = itemQty * (Number(item.price_unit) || 0) || Number(item.amount) || 0;
      totalQty += itemQty;
      totalAmount += itemAmount;

      tableRows.push([
        (i + 1).toString(),
        item.particulars || '',
        item.hsn_code || '',
        item.size || '',
        item.colour || '',
        item.quantity !== null && item.quantity !== undefined ? item.quantity.toString() : '',
        item.unit || 'Bags',
        item.price_unit !== null && item.price_unit !== undefined ? Number(item.price_unit).toFixed(2) : '',
        `${item.gst_amount ? Number(item.gst_amount).toFixed(2) : '0.00'} (${item.gst_percent !== null && item.gst_percent !== undefined ? Number(item.gst_percent).toFixed(0) : '18'}%)`,
        itemAmount ? itemAmount.toFixed(2) : '0.00'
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
        cellPadding: 1.5,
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
        data.cell.styles.minCellHeight = 8.0;
        if (data.section === 'body' && data.row.index !== summaryRowIndex) {
          data.cell.styles.lineWidth = { top: 0, right: 0.15, bottom: 0, left: 0.15 };
          data.cell.styles.lineColor = borderGray;
        }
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

    const subtotalVal = Number(inv.total_amount) || totalAmount || 0;
    const gstAmount = Number(inv.gst_amount) || 0;
    
    // Check if all items have same GST percentage
    const gstPercentages = items.map((item: any) => Number(item.gst_percent) || 18);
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
    doc.text(`${(Number(inv.round_off) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightValueX, roundOffY, { align: 'right' });

    const dividerY = singleGstPercent && (singleGstPercent === 18 || singleGstPercent === 9) ? totalsBoxY + 25 : totalsBoxY + 25;
    const totalPayableY = singleGstPercent && (singleGstPercent === 18 || singleGstPercent === 9) ? totalsBoxY + 30.2 : totalsBoxY + 30.2;
    
    doc.setDrawColor(borderGray);
    doc.line(totalsCardX, dividerY, docWidth - rightMargin, dividerY + 0.1);

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(deepBlack);
    doc.text('Total Payable:', labelX, totalPayableY);
    doc.text(`${(Number(inv.total_value) || subtotalVal + gstAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightValueX, totalPayableY, { align: 'right' });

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
    let wordsCalculated = inv.amount_words || '';
    if (!wordsCalculated || wordsCalculated === 'Zero Rupees') {
      wordsCalculated = this.fallbackManualWordCalculation(Number(inv.total_value) || subtotalVal || 0);
    }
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

    const fileName = `Invoice_${(inv.invoice_no || 'invoice').replace(/[^a-z0-9]/gi, '_').toUpperCase()}`;
    doc.save(`${fileName}.pdf`);
  }

  private parseInvoiceDate(dateValue: string | null | undefined): string {
    if (!dateValue) return 'N/A';
    const normalized = String(dateValue).trim();

    if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
      const [year, month, day] = normalized.split('-');
      return `${day}-${month}-${year}`;
    }

    if (/^\d{2}-\d{2}-\d{4}$/.test(normalized)) {
      return normalized;
    }

    const parsed = new Date(normalized);
    if (!isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    }

    return normalized;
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