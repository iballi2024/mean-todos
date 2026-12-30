// ?returnUrl= comes from the URL, so ANYONE can set it, including an attacker
// who sends a victim a link like:
//
//   http://localhost:4300/login?returnUrl=https://evil.example/fake-login
//
// If we sent the user wherever returnUrl says after they log in, the link
// would look like OUR site, and end on theirs: an "open redirect".
// So: only paths inside this app are allowed. Anything else goes home.
export function safeReturnUrl(value: string | null | undefined): string {
  if (!value) return '/';
  if (!value.startsWith('/')) return '/'; // "https://…", "javascript:…", "evil.example"
  if (value.startsWith('//') || value.startsWith('/\\')) return '/'; // "//evil.example" is ANOTHER site
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/'; // control characters (tabs, newlines) have no business here
  return value;
}
