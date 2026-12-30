import { Routes } from '@angular/router';
import { adminOnly, loggedIn, loggedOut } from './core/guards';
import { AccountPage } from './pages/account-page';
import { LoginPage } from './pages/login-page';
import { NotFoundPage } from './pages/not-found-page';
import { RegisterPage } from './pages/register-page';
import { TodosPage } from './pages/todos-page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'todos' },
  { path: 'login', component: LoginPage, canMatch: [loggedOut], title: 'Log in' },
  { path: 'register', component: RegisterPage, canMatch: [loggedOut], title: 'Sign up' },
  { path: 'todos', component: TodosPage, canMatch: [loggedIn], title: 'My todos' },
  { path: 'account', component: AccountPage, canMatch: [loggedIn], title: 'My account' },
  {
    path: 'admin',
    canMatch: [adminOnly],
    loadComponent: () => import('./admin/admin-page').then((m) => m.AdminPage), // lazy: most users never need it
    title: 'Admin',
  },
  // The guards above never return plain false (which would fall through to here):
  // they redirect instead. So only URLs the app doesn't have land on this page.
  { path: '**', component: NotFoundPage, title: 'Not found' },
];
