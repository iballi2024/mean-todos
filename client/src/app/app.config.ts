import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { apiInterceptor, sessionExpiredInterceptor } from './core/interceptors';
import { Session } from './core/session';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withFetch(), withInterceptors([apiInterceptor, sessionExpiredInterceptor])),
    // Before the first page is shown: ask the API who's logged in (the cookie
    // survives a reload; our in-memory user doesn't). The guards need the answer.
    provideAppInitializer(() => inject(Session).restore()),
  ],
};
