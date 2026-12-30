// Two interceptors (lesson 07), in the order they're listed in app.config.ts.
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { API_URL } from './api';
import { Session } from './session';

function isOurApi(url: string, api: string): boolean {
  return url === api || url.startsWith(api + '/'); // exact: not "/apis" or "/api-evil"
}

// 1. Send the login cookie with OUR API's requests, and only with them.
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  const api = inject(API_URL);
  if (!isOurApi(req.url, api)) return next(req);
  return next(req.clone({ setHeaders: { Accept: 'application/json' }, withCredentials: true }));
};

// Requests where a 401 is an ANSWER, not "your session ended":
// a wrong password at login, or "nobody is logged in" when the app starts.
const EXPECTED_401 = ['/auth/login', '/auth/me', '/auth/change-password'];

// 2. The login cookie lasts 15 minutes, and a logout elsewhere (or an admin deleting
//    the account) ends it too. When the API says 401, the session is over: forget the
//    user and go to the login page, coming back here afterwards.
export const sessionExpiredInterceptor: HttpInterceptorFn = (req, next) => {
  const api = inject(API_URL);
  const session = inject(Session);
  const router = inject(Router);
  return next(req).pipe(
    catchError((error: unknown) => {
      const expected = EXPECTED_401.some((path) => req.url === api + path);
      if (error instanceof HttpErrorResponse && error.status === 401 && isOurApi(req.url, api) && !expected) {
        if (session.user()) {
          session.expired();
          void router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
        }
      }
      return throwError(() => error); // the page still sees the error
    }),
  );
};
