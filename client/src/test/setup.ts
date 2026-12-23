// Register the matchers on the SAME `expect` the tests use. Importing '@testing-library/jest-dom/vitest'
// is not safe here: that file is loaded natively by Node and resolves its own `vitest`, which on Windows
// is a second module instance when the run was started through a differently cased path
// (c:\users\… vs C:\Users\…). Matchers then land on the wrong copy: "Invalid Chai property".
// Type augmentation only (erased at runtime).
import type {} from '@testing-library/jest-dom/vitest';
import * as matchers from '@testing-library/jest-dom/matchers';
import { afterEach, expect } from 'vitest';
import { uninstallMockApi } from './mockApi';

expect.extend(matchers);

afterEach(() => {
  uninstallMockApi();
  localStorage.clear();
  // Preferences are applied to <html>; do not let one test's language or theme reach the next.
  document.documentElement.lang = 'en';
  document.documentElement.dir = 'ltr';
  document.documentElement.dataset['theme'] = 'dark';
});
