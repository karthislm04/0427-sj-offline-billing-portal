import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class NumberToWordsService {
  convert(value: number | string): string {
    const amount = Number(value || 0);
    if (!Number.isFinite(amount)) {
      return 'Zero';
    }

    const units = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
    const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const toWords = (n: number): string => {
      if (n < 10) return units[n];
      if (n < 20) return teens[n - 10];
      if (n < 100) {
        const t = Math.floor(n / 10);
        const r = n % 10;
        return r ? `${tens[t]} ${units[r]}` : tens[t];
      }
      if (n < 1000) {
        const h = Math.floor(n / 100);
        const r = n % 100;
        return r ? `${units[h]} Hundred ${toWords(r)}` : `${units[h]} Hundred`;
      }
      if (n < 100000) {
        const th = Math.floor(n / 1000);
        const r = n % 1000;
        return r ? `${toWords(th)} Thousand ${toWords(r)}` : `${toWords(th)} Thousand`;
      }
      return `${toWords(Math.floor(n / 100000))} Lakh ${toWords(n % 100000)}`;
    };

    return `${toWords(Math.floor(amount))} Rupees Only`;
  }
}
