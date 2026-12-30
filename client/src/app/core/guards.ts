// Route guards (lesson 05). They make the app pleasant: nobody lands on a page
// they can't use. They protect NOTHING: the API checks the login and the role
// on every request (requireLogin, requireRole), whatever the app does.
import { inject } from '@angular/core';
import { CanMatchFn, Router, UrlSegment } from '@angular/router';
import { Session } from './session';

const pathOf = (segments: UrlSegment[]) => '/' + segments.map((s) => s.path).join('/');

// Logged in? Otherwise to /login, and back here afterwards
export const loggedIn: CanMatchFn = (_route, segments) => {
  if (inject(Session).user()) return true;
  return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: pathOf(segments) } });
};

// An admin? Otherwise: not logged in → login; logged in → their todos
export const adminOnly: CanMatchFn = (_route, segments) => {
  const session = inject(Session);
  if (session.isAdmin()) return true;
  const router = inject(Router);
  if (!session.user()) return router.createUrlTree(['/login'], { queryParams: { returnUrl: pathOf(segments) } });
  return router.createUrlTree(['/todos']);
};

// Already logged in? Then the login and sign-up pages send you to your todos
export const loggedOut: CanMatchFn = () => (inject(Session).user() ? inject(Router).createUrlTree(['/todos']) : true);
