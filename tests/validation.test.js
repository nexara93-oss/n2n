const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateRegistration,
  validateLogin,
  messageText,
  positiveInt,
  parseSeq,
  sanitizeFileName,
  escapeLike,
  ApiError
} = require('../src/validation');

test('normalizes valid registration input', () => {
  assert.deepEqual(
    validateRegistration({
      username: '  Ahmad_1 ',
      displayName: '  Ahmad  ',
      password: '12345678'
    }),
    { username: 'ahmad_1', displayName: 'Ahmad', password: '12345678' }
  );
});

test('rejects invalid registration input', () => {
  assert.throws(
    () => validateRegistration({ username: 'a', displayName: 'Ahmad', password: '12345678' }),
    (error) => error instanceof ApiError && error.code === 'invalid_username'
  );
  assert.throws(
    () => validateRegistration({ username: 'ahmad', displayName: 'A', password: '12345678' }),
    (error) => error instanceof ApiError && error.code === 'invalid_display_name'
  );
  assert.throws(
    () => validateRegistration({ username: 'ahmad', displayName: 'Ahmad', password: 'short' }),
    (error) => error instanceof ApiError && error.code === 'invalid_password'
  );
});

test('validates login credentials', () => {
  assert.deepEqual(
    validateLogin({ username: 'AHMAD', password: '12345678' }),
    { username: 'ahmad', password: '12345678' }
  );
  assert.throws(
    () => validateLogin({ username: '', password: '' }),
    (error) => error instanceof ApiError && error.code === 'missing_credentials'
  );
});

test('trims message text and caps its length', () => {
  assert.equal(messageText('  hello  '), 'hello');
  assert.equal(messageText('x'.repeat(5000)).length, 4000);
  assert.equal(messageText(null), '');
});

test('parses numeric pagination values safely', () => {
  assert.equal(positiveInt('25', 50), 25);
  assert.equal(positiveInt('-1', 50), 50);
  assert.equal(positiveInt('999', 50, 100), 100);
  assert.equal(parseSeq('42'), 42);
  assert.equal(parseSeq('-2'), 0);
  assert.equal(parseSeq('abc'), 0);
});

test('sanitizes uploaded file names', () => {
  assert.equal(sanitizeFileName('../../../etc/passwd'), '.._.._.._etc_passwd');
  assert.equal(sanitizeFileName('  my report.pdf  '), 'my report.pdf');
  assert.equal(sanitizeFileName(''), 'file');
  assert.ok(sanitizeFileName('x'.repeat(400)).length <= 180);
});

test('escapes SQL LIKE wildcards', () => {
  assert.equal(escapeLike('100%_done\\'), '100\\%\\_done\\\\');
});
