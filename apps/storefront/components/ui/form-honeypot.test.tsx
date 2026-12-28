import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormHoneypot } from './form-honeypot';

it('renders a neutral, hidden field excluded from focus and accessibility traversal', () => {
  const html = renderToStaticMarkup(<FormHoneypot />);
  expect(html).toContain('aria-hidden="true"');
  expect(html).toContain('tabindex="-1"');
  expect(html).toContain('autoComplete="off"');
  expect(html).toContain('class="hidden"');
  expect(html).not.toMatch(/required|autoFocus|type="password"/iu);
});
