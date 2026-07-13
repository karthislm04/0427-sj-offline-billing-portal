import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class IpcService {
  private get api() {
    return (window as any).api;
  }

  async query(query: string, params: any[] = [], mode: 'all' | 'get' | 'run' = 'all'): Promise<any> {
    try {
      return await this.api.query({ query, params, mode });
    } catch (error) {
      console.error('SQLite Database Exception Error Handled: ', error);
      throw error;
    }
  }

  async triggerBackup(): Promise<any> {
    return await this.api.backup();
  }

  isElectronAvailable(): boolean {
    return !!(this.api && typeof this.api.generatePdf === 'function');
  }

  async generateInvoicePdf(): Promise<string> {
    return await this.api.generatePdf();
  }

  printInvoiceDocument(): void {
    this.api.printToPDF();
  }

  async logout(): Promise<void> {
    await this.api.logout();
  }

  async relaunch(): Promise<void> {
    await this.api.relaunch();
  }
}