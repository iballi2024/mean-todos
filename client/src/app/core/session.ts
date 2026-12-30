// Who is logged in. Lesson 05's pretend Auth service, done for real.
//
// What this service DOESN'T hold matters as much as what it does: no token.
// The API puts the token in an httpOnly cookie, which no script can read, and
// the browser sends it by itself. The app only keeps the user's PUBLIC details,
// in memory. On a reload, it asks the API who's logged in (GET /api/auth/me).
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_URL, User } from './api';

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);

  private readonly current = signal<User | null>(null);
  readonly user = this.current.asReadonly();
  readonly isAdmin = computed(() => this.current()?.role === 'admin');
  // A message for the login page ("Your session has ended…")
  readonly notice = signal<string | null>(null);

  // At start-up: is there a valid login cookie? 401 just means "no".
  async restore(): Promise<void> {
    try {
      const { user } = await firstValueFrom(this.http.get<{ user: User }>(`${this.api}/auth/me`));
      this.current.set(user);
    } catch (error) {
      this.current.set(null);
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        console.warn('Could not check the login:', (error as Error).message); // e.g. the API is down
      }
    }
  }

  async login(username: string, password: string): Promise<User> {
    // The API also returns { token } in the body, for clients that can't use cookies.
    // We deliberately IGNORE it: keeping a copy in JavaScript is exactly what XSS steals (lesson 08).
    const { user } = await firstValueFrom(
      this.http.post<{ user: User; token: string }>(`${this.api}/auth/login`, { username, password }),
    );
    this.current.set(user);
    this.notice.set(null);
    return user;
  }

  async register(username: string, password: string): Promise<void> {
    await firstValueFrom(this.http.post(`${this.api}/auth/register`, { username, password }));
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<string> {
    const { message } = await firstValueFrom(
      this.http.post<{ message: string }>(`${this.api}/auth/change-password`, { currentPassword, newPassword }),
    );
    return message;
  }

  // Log out ON THE SERVER: it bumps tokenVersion, so the old cookie stops working
  // everywhere, even if someone copied it. Then forget the user here, whatever happened.
  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post(`${this.api}/auth/logout`, {}));
    } finally {
      this.current.set(null);
    }
  }

  // Called by the interceptor when the API says 401
  expired(): void {
    this.current.set(null);
    this.notice.set('Your session has ended. Please log in again.');
  }
}
