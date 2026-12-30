// /admin (lazy loaded): every user, and deleting one.
// The adminOnly guard keeps ordinary users from landing here. The API's
// requireRole("admin") is what actually stops them: try GET /api/admin/users
// with an ordinary user's cookie, and the API answers 403.
import { Component, inject, signal } from '@angular/core';
import { HttpClient, httpResource } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { API_URL, AdminUser, describeError } from '../core/api';
import { Session } from '../core/session';

@Component({
  selector: 'app-admin-page',
  imports: [DatePipe],
  template: `
    <h1>Admin: users</h1>
    @if (message(); as m) {
      <p class="banner" role="alert" data-testid="message">{{ m }}</p>
    }
    @if (users.error(); as error) {
      <p class="banner" role="alert">{{ describe(error) }}</p>
    } @else if (users.hasValue()) {
      <table>
        <thead><tr><th>User</th><th>Role</th><th>Todos</th><th>Joined</th><th></th></tr></thead>
        <tbody>
          @for (user of users.value().data; track user.id) {
            <tr data-testid="user">
              <td>{{ user.username }}</td>
              <td>{{ user.role }}</td>
              <td>{{ user.todoCount }}</td>
              <td>{{ user.createdAt | date: 'd MMM yyyy' }}</td>
              <td>
                @if (user.id !== session.user()?.id) {
                  <button type="button" (click)="remove(user)" [disabled]="busy()">Delete</button>
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
      <p class="summary">{{ users.value().count }} users</p>
    } @else {
      <p>Loading…</p>
    }
  `,
  styles: `
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.4rem 0.5rem; border-bottom: 1px solid #eee; }
    .summary { color: #666; font-size: 0.85rem; }
  `,
})
export class AdminPage {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);
  protected readonly session = inject(Session);

  protected readonly users = httpResource<{ count: number; data: AdminUser[] }>(() => `${this.api}/admin/users`);
  protected readonly busy = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly describe = describeError;

  protected async remove(user: AdminUser): Promise<void> {
    // Deleting a user deletes their todos too, and can't be undone: ask first
    if (!confirm(`Delete "${user.username}" and their ${user.todoCount} todos? This can't be undone.`)) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      await firstValueFrom(this.http.delete(`${this.api}/admin/users/${encodeURIComponent(user.id)}`));
    } catch (error) {
      this.message.set(describeError(error));
    } finally {
      this.busy.set(false);
      this.users.reload();
    }
  }
}
