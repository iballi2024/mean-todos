// The todo API (../../../server): where it is, what it sends,
// and how to read its errors.
import { HttpErrorResponse } from '@angular/common/http';
import { InjectionToken } from '@angular/core';

// '/api' on THIS origin. In development, Angular's dev server forwards it to the API
// on http://localhost:5100 (proxy.conf.json); in production, the same server serves both.
// Either way the login cookie is a same-site cookie, and no CORS is needed.
export const API_URL = new InjectionToken<string>('API_URL', { providedIn: 'root', factory: () => '/api' });

// The API's presentUser() and presentTodo()
export interface User {
  id: string;
  username: string;
  role: 'user' | 'admin';
  createdAt: string;
}

export interface Todo {
  id: string;
  title: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TodoPage {
  count: number;
  page: number;
  limit: number;
  pages: number;
  data: Todo[];
}

export interface AdminUser extends User {
  todoCount: number;
}

export const MAX_TODOS = 100; // the API's limit (config.maxTodosPerUser). It enforces it; we only show it.

interface ApiErrorBody {
  error?: { status?: number; message?: unknown };
}

// Any failed request → one sentence for the user, shown with {{ }}
export function describeError(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) return 'Something went wrong.';
  // 0: the browser couldn't connect. 502 / 504: the dev server's proxy couldn't (the API is down)
  if (error.status === 0 || error.status === 502 || error.status === 504) {
    return "Can't reach the server. Is the API running? (npm run dev:api)";
  }
  if (error.status === 503) return 'The database is unavailable. Please try again in a moment.';
  const message = (error.error as ApiErrorBody | null)?.error?.message;
  if (error.status < 500 && typeof message === 'string' && message.length <= 200) return message;
  return `Something went wrong on the server (HTTP ${error.status}). Please try again.`;
}
