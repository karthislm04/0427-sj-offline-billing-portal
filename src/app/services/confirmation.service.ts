import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface ConfirmationOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  type?: 'danger' | 'warning' | 'info';
}

export interface ConfirmationState extends ConfirmationOptions {
  open: boolean;
}

@Injectable({ providedIn: 'root' })
export class ConfirmationService {
  private stateSubject = new BehaviorSubject<ConfirmationState | null>(null);
  state$ = this.stateSubject.asObservable();

  private currentResolver: ((value: boolean) => void) | null = null;

  confirm(options: ConfirmationOptions): Promise<boolean> {
    return new Promise((resolve) => {
      this.currentResolver = resolve;
      this.stateSubject.next({
        ...options,
        open: true,
        confirmText: options.confirmText ?? 'Confirm',
        cancelText: options.cancelText ?? 'Cancel',
        type: options.type ?? 'warning'
      });
    });
  }

  close(result: boolean): void {
    if (this.currentResolver) {
      this.currentResolver(result);
      this.currentResolver = null;
    }
    this.stateSubject.next(null);
  }
}
