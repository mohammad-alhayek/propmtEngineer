import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { uninstallMockApi } from './mockApi';

afterEach(() => {
  uninstallMockApi();
  localStorage.clear();
});
