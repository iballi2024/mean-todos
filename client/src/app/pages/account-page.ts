// /account: who you are, and changing your password.
import { Component, inject, signal } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { describeError } from '../core/api';
import { FieldErrors } from '../core/field-errors';
import { Session } from '../core/session';
import { PASSWORD_RULES, maxBytes } from '../core/validators';

// The API refuses a new password equal to the current one (joi: invalid(ref("currentPassword")))
function differentFromCurrent(group: AbstractControl): ValidationErrors | null {
  const { currentPassword, newPassword } = group.value as Record<string, string>;
  return currentPassword && newPassword && currentPassword === newPassword ? { same: true } : null;
}
function confirmMatches(group: AbstractControl): ValidationErrors | null {
  const { newPassword, confirm } = group.value as Record<string, string>;
  return newPassword && confirm && newPassword !== confirm ? { mismatch: true } : null;
}

@Component({
  selector: 'app-account-page',
  imports: [DatePipe, FieldErrors, ReactiveFormsModule],
  template: `
    <h1>My account</h1>
    @if (session.user(); as user) {
      <p>
        <strong>{{ user.username }}</strong> · {{ user.role }} · joined {{ user.createdAt | date: 'd MMM yyyy' }}
      </p>
    }

    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="card">
      <h2>Change password</h2>
      @if (result(); as r) {
        <p [class.banner]="r.isError" [class.ok]="!r.isError" role="status" data-testid="result">{{ r.text }}</p>
      }
      <label for="current">Current password</label>
      <input id="current" type="password" formControlName="currentPassword" autocomplete="current-password" />
      <app-field-errors [errors]="form.controls.currentPassword.errors" [show]="form.controls.currentPassword.touched" />

      <label for="new">New password</label>
      <input id="new" type="password" formControlName="newPassword" autocomplete="new-password" />
      <app-field-errors
        [errors]="form.controls.newPassword.errors ?? (form.errors?.['same'] ? { same: true } : null)"
        [show]="form.controls.newPassword.touched"
        [custom]="{ same: 'Choose a password different from your current one.' }"
      />

      <label for="confirm">Type it again</label>
      <input id="confirm" type="password" formControlName="confirm" autocomplete="new-password" />
      <app-field-errors
        [errors]="form.controls.confirm.errors ?? (form.errors?.['mismatch'] ? { mismatch: true } : null)"
        [show]="form.controls.confirm.touched"
      />

      <button type="submit" class="primary" [disabled]="sending()">{{ sending() ? 'Saving…' : 'Change password' }}</button>
    </form>
  `,
  styles: `.ok { color: #2e7d32; }`,
})
export class AccountPage {
  protected readonly session = inject(Session);
  protected readonly form = inject(NonNullableFormBuilder).group(
    {
      currentPassword: ['', Validators.required],
      newPassword: ['', [Validators.required, Validators.minLength(PASSWORD_RULES.min), maxBytes(PASSWORD_RULES.maxBytes)]],
      confirm: ['', Validators.required],
    },
    { validators: [differentFromCurrent, confirmMatches] },
  );
  protected readonly sending = signal(false);
  protected readonly result = signal<{ text: string; isError: boolean } | null>(null);

  protected async submit(): Promise<void> {
    this.result.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { currentPassword, newPassword } = this.form.getRawValue();
    this.sending.set(true);
    try {
      // "Password changed. Other sessions have been logged out." The API also sets a
      // fresh cookie for THIS browser, so we stay logged in here.
      this.result.set({ text: await this.session.changePassword(currentPassword, newPassword), isError: false });
      this.form.reset();
    } catch (error) {
      this.result.set({ text: describeError(error), isError: true }); // 401: "Current password is wrong"
    } finally {
      this.sending.set(false);
    }
  }
}
