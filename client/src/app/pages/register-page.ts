// /register: lesson 06's form, against the real API. No "is it taken?" check
// as you type: the API doesn't offer one (user enumeration), so a taken name is
// a 409 when you submit, shown on the username field.
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { describeError } from '../core/api';
import { FieldErrors } from '../core/field-errors';
import { Session } from '../core/session';
import { PASSWORD_RULES, USERNAME_RULES, fieldsMatch, maxBytes } from '../core/validators';

@Component({
  selector: 'app-register-page',
  imports: [FieldErrors, ReactiveFormsModule, RouterLink],
  template: `
    <h1>Create an account</h1>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="card">
      @if (error(); as error) {
        <p class="banner" role="alert" data-testid="error">{{ error }}</p>
      }
      <label for="username">Username</label>
      <input id="username" formControlName="username" autocomplete="username" autocapitalize="none" spellcheck="false"
             maxlength="20" aria-describedby="username-help" />
      <small id="username-help">3 to 20 letters, numbers or underscores.</small>
      <app-field-errors data-testid="username-errors" [errors]="username.errors" [show]="username.touched" />

      <div formGroupName="passwords">
        <label for="password">Password</label>
        <input id="password" type="password" formControlName="password" autocomplete="new-password" aria-describedby="password-help" />
        <small id="password-help">At least 8 characters (at most 72 bytes).</small>
        <app-field-errors [errors]="password.errors" [show]="password.touched" />

        <label for="confirm">Type it again</label>
        <input id="confirm" type="password" formControlName="confirm" autocomplete="new-password" />
        <app-field-errors [errors]="confirm.errors ?? passwords.errors" [show]="confirm.touched" />
      </div>

      <button type="submit" class="primary" [disabled]="sending()">{{ sending() ? 'Creating…' : 'Create account' }}</button>
    </form>
    <p>Already have an account? <a routerLink="/login">Log in</a></p>
  `,
})
export class RegisterPage {
  private readonly session = inject(Session);
  private readonly router = inject(Router);

  protected readonly form = inject(NonNullableFormBuilder).group({
    username: [
      '',
      [
        Validators.required,
        Validators.minLength(USERNAME_RULES.min),
        Validators.maxLength(USERNAME_RULES.max),
        Validators.pattern(USERNAME_RULES.pattern),
      ],
    ],
    passwords: inject(NonNullableFormBuilder).group(
      {
        password: ['', [Validators.required, Validators.minLength(PASSWORD_RULES.min), maxBytes(PASSWORD_RULES.maxBytes)]],
        confirm: ['', Validators.required],
      },
      { validators: fieldsMatch('password', 'confirm') },
    ),
  });
  protected readonly username = this.form.controls.username;
  protected readonly passwords = this.form.controls.passwords;
  protected readonly password = this.passwords.controls.password;
  protected readonly confirm = this.passwords.controls.confirm;

  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { username, passwords } = this.form.getRawValue();
    this.sending.set(true);
    try {
      await this.session.register(username.trim(), passwords.password); // only what the API expects
      await this.session.login(username.trim(), passwords.password); // straight in
      await this.router.navigateByUrl('/todos');
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 409) {
        this.username.setErrors({ server: describeError(error) }); // "That username is taken"
      } else {
        this.error.set(describeError(error));
      }
    } finally {
      this.sending.set(false);
    }
  }
}
