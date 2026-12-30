// The shell: header, menu, who's logged in, and the router outlet.
import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Session } from './core/session';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <header>
      <a class="brand" routerLink="/todos">Todos</a>
      <nav>
        @if (session.user(); as user) {
          <a routerLink="/todos" routerLinkActive="active">My todos</a>
          <a routerLink="/account" routerLinkActive="active">Account</a>
          @if (session.isAdmin()) {
            <a routerLink="/admin" routerLinkActive="active">Admin</a>
          }
          <span class="who" data-testid="who">{{ user.username }}</span>
          <button type="button" (click)="logout()">Log out</button>
        } @else {
          <a routerLink="/login" routerLinkActive="active">Log in</a>
          <a routerLink="/register" routerLinkActive="active">Sign up</a>
        }
      </nav>
    </header>
    <main><router-outlet /></main>
  `,
  styles: `
    header { display: flex; justify-content: space-between; align-items: center; background: #c3002f; padding: 0.6rem 1.5rem; }
    header a, .who { color: #fff; text-decoration: none; margin-left: 1rem; }
    .brand { font-weight: 700; font-size: 1.2rem; margin-left: 0; }
    header a.active { text-decoration: underline; }
    .who { opacity: 0.85; }
    nav { display: flex; align-items: center; }
    nav button { margin-left: 1rem; }
    main { max-width: 40rem; margin: 1.5rem auto; padding: 0 1rem; }
  `,
})
export class App {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);

  protected async logout(): Promise<void> {
    try {
      await this.session.logout();
    } finally {
      await this.router.navigateByUrl('/login'); // the todos page (and its data) is destroyed
    }
  }
}
