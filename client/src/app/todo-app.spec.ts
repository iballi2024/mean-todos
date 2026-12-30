// Tests for the Angular app. Run (from the app folder):  npm run test:client
//
// No API is needed: HttpTestingController plays the API, answering with the
// same shapes the real one sends (checked with curl).
import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { App } from './app';
import { routes } from './app.routes';
import { Todo, User, describeError } from './core/api';
import { apiInterceptor, sessionExpiredInterceptor } from './core/interceptors';
import { Session } from './core/session';

const ADA: User = { id: 'u1', username: 'ada', role: 'user', createdAt: '2026-01-01T00:00:00.000Z' };
const BOSS: User = { ...ADA, id: 'u2', username: 'boss', role: 'admin' };
const XSS_TITLE = '<img src=x onerror="document.body.classList.add(\'pwned\')"> buy milk';

function todo(id: string, title: string, completed = false): Todo {
  return { id, title, completed, createdAt: '2026-01-02T10:30:00.000Z', updatedAt: '2026-01-02T10:30:00.000Z' };
}
const page = (data: Todo[], count = data.length) => ({ count, page: 1, limit: 10, pages: Math.ceil(count / 10), data });
const apiError = (status: number, message: string) => ({ body: { error: { status, message } }, opts: { status, statusText: 'x' } });

let http: HttpTestingController | undefined;

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes, withComponentInputBinding()),
      provideHttpClient(withInterceptors([apiInterceptor, sessionExpiredInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(App);
  const el = fixture.nativeElement as HTMLElement;
  return {
    http,
    fixture,
    el,
    router: TestBed.inject(Router),
    session: TestBed.inject(Session),
    $: (selector: string) => el.querySelector(selector) as HTMLElement | null,
    $$: (selector: string) => [...el.querySelectorAll(selector)] as HTMLElement[],
  };
}

// Let signals, the router and pending promises run, without waiting for HTTP
// (fixture.whenStable() would wait for requests we haven't answered yet).
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
  }
  TestBed.tick();
}

async function logIn(t: ReturnType<typeof setup>, user: User = ADA): Promise<void> {
  const done = t.session.login(user.username, 'correct horse 9');
  t.http.expectOne('/api/auth/login').flush({ user, token: 'header.payload.signature' });
  await done;
}

function type(input: HTMLElement | null, value: string): void {
  const field = input as HTMLInputElement;
  field.value = value;
  field.dispatchEvent(new Event('input'));
  field.dispatchEvent(new Event('blur'));
}

afterEach(() => {
  const controller = http;
  http = undefined;
  TestBed.resetTestingModule(); // first, so one failing test can't break the next ones
  controller?.verify(); // fails the test if a request was made that it didn't answer
  localStorage.clear();
  sessionStorage.clear();
});

describe('Session: the login lives in an httpOnly cookie, not in JavaScript', () => {
  it('restore(): GET /api/auth/me decides who is logged in after a reload', async () => {
    const t = setup();
    const done = t.session.restore();
    t.http.expectOne('/api/auth/me').flush({ user: ADA });
    await done;
    expect(t.session.user()).toEqual(ADA);
  });

  it('restore(): a 401 just means "nobody", and starts no redirect', async () => {
    const t = setup();
    const done = t.session.restore();
    const req = t.http.expectOne('/api/auth/me');
    req.flush(...Object.values(apiError(401, 'Not logged in')) as [object, object]);
    await done;
    expect(t.session.user()).toBeNull();
    expect(t.session.notice()).toBeNull();
  });

  it('login(): keeps the user, and throws the token away: nothing in storage', async () => {
    const t = setup();
    await logIn(t);
    expect(t.session.user()).toEqual(ADA);
    expect(t.session.user()).not.toHaveProperty('token'); // only the public details
    expect(JSON.stringify(t.session.user())).not.toContain('header.payload.signature');
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('logout(): POST /api/auth/logout, and forgets the user even if that fails', async () => {
    const t = setup();
    await logIn(t);
    const done = t.session.logout();
    t.http.expectOne({ method: 'POST', url: '/api/auth/logout' }).flush(null, { status: 503, statusText: 'x' });
    await expect(done).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(t.session.user()).toBeNull();
  });
});

describe('Interceptors', () => {
  function sent(t: ReturnType<typeof setup>, url: string): TestRequest {
    void firstValueFrom(TestBed.inject(HttpClient).get(url)).catch(() => undefined);
    return t.http.expectOne(url);
  }

  it('the cookie goes with OUR API calls (withCredentials), and only those', () => {
    const t = setup();
    for (const [url, ours] of [
      ['/api/todos', true],
      ['/api', true],
      ['/apis/todos', false],
      ['/api-evil/x', false],
      ['https://other.example/api/todos', false],
    ] as const) {
      const req = sent(t, url);
      expect(req.request.withCredentials, url).toBe(ours);
      req.flush({});
    }
  });

  it('a 401 from the API ends the session: back to /login, then back here', async () => {
    const t = setup();
    await logIn(t);
    await t.router.navigateByUrl('/account');
    const req = sent(t, '/api/todos');
    req.flush(...Object.values(apiError(401, 'Invalid or expired token')) as [object, object]);
    await settle();
    expect(t.session.user()).toBeNull();
    expect(t.session.notice()).toContain('session has ended');
    expect(t.router.url).toBe('/login?returnUrl=%2Faccount');
  });

  it('a 401 for a wrong CURRENT password is an answer: you stay logged in', async () => {
    const t = setup();
    await logIn(t);
    await t.router.navigateByUrl('/account');
    await settle();
    type(t.$('#current'), 'not my password');
    type(t.$('#new'), 'a brand new one 9');
    type(t.$('#confirm'), 'a brand new one 9');
    t.$('form')!.dispatchEvent(new Event('submit'));
    await settle();
    const req = t.http.expectOne('/api/auth/change-password');
    expect(req.request.body).toEqual({ currentPassword: 'not my password', newPassword: 'a brand new one 9' });
    req.flush(...Object.values(apiError(401, 'Current password is wrong')) as [object, object]);
    await settle();
    expect(t.session.user()).toEqual(ADA);
    expect(t.router.url).toBe('/account');
    expect(t.$('[data-testid="result"]')?.textContent).toBe('Current password is wrong');
  });
});

describe('Guards: pleasant, not protection', () => {
  it('logged out: /todos → /login?returnUrl=/todos', async () => {
    const t = setup();
    await t.router.navigateByUrl('/todos');
    expect(t.router.url).toBe('/login?returnUrl=%2Ftodos');
  });

  it('an ordinary user: /admin → /todos (the lazy admin code is never even loaded)', async () => {
    const t = setup();
    await logIn(t);
    await t.router.navigateByUrl('/admin');
    expect(t.router.url).toBe('/todos');
    await settle();
    t.http.expectOne((r) => r.url === '/api/todos').flush(page([]));
    t.http.expectNone('/api/admin/users');
  });

  it('logged in: /login → /todos', async () => {
    const t = setup();
    await logIn(t);
    await t.router.navigateByUrl('/login');
    expect(t.router.url).toBe('/todos');
    await settle();
    t.http.expectOne((r) => r.url === '/api/todos').flush(page([]));
  });

  it('the menu shows Admin to admins only', async () => {
    const t = setup();
    await logIn(t, ADA);
    await settle();
    expect(t.$$('header a').map((a) => a.textContent?.trim())).toEqual(['Todos', 'My todos', 'Account']);
    await logIn(t, BOSS);
    await settle();
    expect(t.$$('header a').map((a) => a.textContent?.trim())).toContain('Admin');
  });
});

describe('Login page', () => {
  async function submitLogin(t: ReturnType<typeof setup>, url: string) {
    await t.router.navigateByUrl(url);
    await settle();
    type(t.$('#username'), ' ada ');
    type(t.$('#password'), 'correct horse 9');
    t.$('form')!.dispatchEvent(new Event('submit'));
    await settle();
    return t.http.expectOne('/api/auth/login');
  }

  it('sends only username (trimmed) and password, and goes back to returnUrl', async () => {
    const t = setup();
    const req = await submitLogin(t, '/login?returnUrl=%2Faccount');
    expect(req.request.body).toEqual({ username: 'ada', password: 'correct horse 9' });
    req.flush({ user: ADA, token: 'x' });
    await settle();
    expect(t.router.url).toBe('/account');
  });

  it('an outside returnUrl is ignored: no open redirect', async () => {
    const t = setup();
    const req = await submitLogin(t, '/login?returnUrl=https%3A%2F%2Fevil.example%2Ffake-login');
    req.flush({ user: ADA, token: 'x' });
    await settle();
    expect(t.router.url).toBe('/todos');
    t.http.expectOne((r) => r.url === '/api/todos').flush(page([]));
  });

  it("shows the API's message, and clears the wrong password", async () => {
    const t = setup();
    const req = await submitLogin(t, '/login');
    req.flush(...Object.values(apiError(401, 'Invalid username or password')) as [object, object]);
    await settle();
    expect(t.$('[data-testid="error"]')?.textContent).toBe('Invalid username or password');
    expect((t.$('#password') as HTMLInputElement).value).toBe('');
  });
});

describe('Sign-up page', () => {
  it('a taken name (409) shows on the username field', async () => {
    const t = setup();
    await t.router.navigateByUrl('/register');
    await settle();
    type(t.$('#username'), 'ada');
    type(t.$('#password'), 'correct horse 9');
    type(t.$('#confirm'), 'correct horse 9');
    t.$('form')!.dispatchEvent(new Event('submit'));
    await settle();
    const req = t.http.expectOne('/api/auth/register');
    expect(req.request.body).toEqual({ username: 'ada', password: 'correct horse 9' }); // not "confirm"
    req.flush(...Object.values(apiError(409, 'That username is taken')) as [object, object]);
    await settle();
    expect(t.$('[data-testid="username-errors"]')?.textContent).toContain('That username is taken');
  });
});

describe('Todos page', () => {
  async function openTodos(todos: Todo[]) {
    const t = setup();
    await logIn(t);
    await t.router.navigateByUrl('/todos');
    await settle();
    const req = t.http.expectOne((r) => r.url === '/api/todos');
    req.flush(page(todos));
    await settle();
    return { t, firstRequest: req };
  }

  it('loads page 1, 10 at a time, and shows a title as TEXT', async () => {
    const { t, firstRequest } = await openTodos([todo('a', XSS_TITLE), todo('b', 'call mum', true)]);
    expect(firstRequest.request.urlWithParams).toBe('/api/todos?page=1&limit=10');
    const items = t.$$('[data-testid="todo"]');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('<img src=x');
    expect(items[0].querySelector('img')).toBeNull();
    expect(items[1].classList).toContain('done');
    expect(t.$('[data-testid="summary"]')?.textContent).toContain('2 todos');
  });

  it('add: POST { title } (trimmed, nothing else), then reload', async () => {
    const { t } = await openTodos([]);
    type(t.$('.add input'), '  water plants  ');
    t.$('.add')!.dispatchEvent(new Event('submit'));
    await settle();
    const post = t.http.expectOne({ method: 'POST', url: '/api/todos' });
    expect(post.request.body).toEqual({ title: 'water plants' });
    post.flush(todo('c', 'water plants'), { status: 201, statusText: 'Created' });
    await settle();
    t.http.expectOne((r) => r.method === 'GET' && r.url === '/api/todos').flush(page([todo('c', 'water plants')]));
    await settle();
    expect(t.$$('[data-testid="todo"]')).toHaveLength(1);
  });

  it('toggle: PATCH /api/todos/:id with { completed }, the id encoded', async () => {
    const { t } = await openTodos([todo('a/../b', 'odd id')]);
    (t.$('[data-testid="todo"] input[type="checkbox"]') as HTMLInputElement).dispatchEvent(new Event('change'));
    await settle();
    const patch = t.http.expectOne({ method: 'PATCH', url: '/api/todos/a%2F..%2Fb' });
    expect(patch.request.body).toEqual({ completed: true });
    patch.flush(todo('a/../b', 'odd id', true));
    await settle();
    t.http.expectOne((r) => r.method === 'GET' && r.url === '/api/todos').flush(page([]));
  });

  it("the API's refusal is shown (the 100-todo limit is the server's)", async () => {
    const { t } = await openTodos([]);
    type(t.$('.add input'), 'one too many');
    t.$('.add')!.dispatchEvent(new Event('submit'));
    await settle();
    t.http
      .expectOne({ method: 'POST', url: '/api/todos' })
      .flush(...Object.values(apiError(403, 'You can have at most 100 todos')) as [object, object]);
    await settle();
    t.http.expectOne((r) => r.method === 'GET' && r.url === '/api/todos').flush(page([]));
    await settle();
    expect(t.$('[data-testid="message"]')?.textContent).toBe('You can have at most 100 todos');
  });

  it('the "done" filter asks the API for completed=true, from page 1', async () => {
    const { t } = await openTodos([]);
    t.$$('.filters button').find((b) => b.textContent?.trim() === 'done')!.click();
    await settle();
    const req = t.http.expectOne((r) => r.url === '/api/todos');
    expect(req.request.urlWithParams).toBe('/api/todos?page=1&limit=10&completed=true');
    req.flush(page([]));
  });
});

describe('describeError: one sentence, no server internals', () => {
  const err = (status: number, error: unknown = null) => new HttpErrorResponse({ status, error });

  it('4xx: the API wrote it for users, so show it', () => {
    expect(describeError(err(409, { error: { status: 409, message: 'That username is taken' } }))).toBe('That username is taken');
  });
  it('5xx: never show what the server said', () => {
    expect(describeError(err(500, { error: { message: 'MongoServerError: E11000 at db.users' } }))).not.toContain('Mongo');
  });
  it('status 0, or 502 from the dev proxy: the API is not running', () => {
    expect(describeError(err(0))).toContain("Can't reach the server");
    expect(describeError(err(502, 'Bad Gateway'))).toContain("Can't reach the server");
  });
});
