import assert from 'node:assert/strict';
import test from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import AuthApp from './AuthApp';

test('sign-in starts with an email form and does not ask for a password or a code', () => {
  const html = renderToStaticMarkup(<AuthApp />);
  assert.match(html, /<label\b[^>]*for="auth-email"/);
  assert.match(html, /<input\b(?=[^>]*id="auth-email")(?=[^>]*type="email")(?=[^>]*autoComplete="email")[^>]*>/);
  assert.match(html, /<button\b(?![^>]*\sdisabled(?:=|\s|>))[^>]*type="submit"[^>]*>GỬI MÃ OTP<\/button>/);
  assert.doesNotMatch(html, /type="password"|id="auth-code"/);
});
