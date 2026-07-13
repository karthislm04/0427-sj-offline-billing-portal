import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-confirmation',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="modal-backdrop fade show" *ngIf="open"></div>
    <div class="modal d-block" tabindex="-1" role="dialog" *ngIf="open">
      <div class="modal-dialog modal-dialog-centered" role="document">
        <div class="modal-content">
          <div class="modal-header" [ngClass]="headerClass">
            <h5 class="modal-title">{{ title }}</h5>
          </div>
          <div class="modal-body">
            <p class="mb-0">{{ message }}</p>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-outline-secondary" (click)="cancel()">{{ cancelText }}</button>
            <button type="button" class="btn" [ngClass]="confirmButtonClass" (click)="confirm()">{{ confirmText }}</button>
          </div>
        </div>
      </div>
    </div>
  `
})
export class ConfirmationComponent {
  @Input() open = false;
  @Input() title = 'Confirm action';
  @Input() message = 'Are you sure?';
  @Input() confirmText = 'Confirm';
  @Input() cancelText = 'Cancel';
  @Input() type: 'danger' | 'warning' | 'info' = 'warning';
  @Output() confirmed = new EventEmitter<boolean>();

  get headerClass(): string {
    return this.type === 'danger' ? 'text-danger' : this.type === 'info' ? 'text-info' : 'text-warning';
  }

  get confirmButtonClass(): string {
    return this.type === 'danger' ? 'btn-danger' : this.type === 'info' ? 'btn-info text-white' : 'btn-warning';
  }

  confirm(): void {
    this.confirmed.emit(true);
  }

  cancel(): void {
    this.confirmed.emit(false);
  }
}
