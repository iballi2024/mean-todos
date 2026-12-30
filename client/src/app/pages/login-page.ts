// /login?returnUrl=/todos
import { Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { describeError } from '../core/api';
import { FieldErrors } from '../core/field-errors';
import { safeReturnUrl } from '../core/safe-return-url';
import { Session } from '../core/session';

@Component({
  selector: 'app-login-page',
  imports: [FieldErrors, ReactiveFormsModule, RouterLink],
  template: `
    <h1>Log in</h1>
    @if (session.notice(); as notice) {
      <p class="notice" role="status" data-testid="notice">{{ notice }}</p>
    }
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="card">
      @if (error(); as error) {
        <p class="banner" role="alert" data-testid="error">{{ error }}</p>
      }
      <label for="username">Username</label>
      <!-- Login only checks "is something there?". The sign-up rules aren't repeated
           here: telling an attacker the password rules helps them (the API's loginBody). -->
      <input id="username" formControlName="username" autocomplete="username" autocapitalize="none" spellcheck="false" />
      <app-field-errors [errors]="form.controls.username.errors" [show]="form.controls.username.touched" />

      <label for="password">Password</label>
      <input id="password" type="password" formControlName="password" autocomplete="current-password" />
      <app-field-errors [errors]="form.controls.password.errors" [show]="form.controls.password.touched" />

      <button type="submit" class="primary" [disabled]="sending()">{{ sending() ? 'Logging in…' : 'Log in' }}</button>
    </form>
    <p>New here? <a routerLink="/register">Create an account</a></p>
  `,
})
export class LoginPage {
  readonly returnUrl = input<string>();

  protected readonly session = inject(Session);
  private readonly router = inject(Router);
  protected readonly form = inject(NonNullableFormBuilder).group({
    username: ['', Validators.required],
    password: ['', Validators.required],
  });
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { username, password } = this.form.getRawValue();
    this.sending.set(true);
    try {
      await this.session.login(username.trim(), password);
      const target = safeReturnUrl(this.returnUrl()); // lesson 05: paths inside this app only
      await this.router.navigateByUrl(target === '/' ? '/todos' : target);
    } catch (error) {
      // 401: "Invalid username or password", the same for both: the API doesn't say which was wrong
      // 429: "Too many login attempts. Try again later." (5 a minute)
      this.error.set(describeError(error));
      this.form.controls.password.reset(); // never leave a wrong password sitting in the form
    } finally {
      this.sending.set(false);
    }
  }
}
