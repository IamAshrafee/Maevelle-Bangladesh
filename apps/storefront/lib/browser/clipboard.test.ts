import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyTextToClipboard, safeOpenExternalUrl } from './clipboard';

function createFakeDom(execCommandImpl: (cmd: string) => boolean) {
  const appended: Array<Record<string, unknown>> = [];
  const textarea = {
    value: '',
    style: {} as Record<string, string>,
    attributes: {} as Record<string, string>,
    setAttribute(name: string, val: string) {
      this.attributes[name] = val;
    },
    focus: vi.fn(),
    select: vi.fn(),
    setSelectionRange: vi.fn(),
    remove: vi.fn(() => {
      const idx = appended.indexOf(textarea);
      if (idx >= 0) appended.splice(idx, 1);
    }),
  };

  const doc = {
    activeElement: null,
    body: {
      appendChild: vi.fn((node: Record<string, unknown>) => {
        appended.push(node);
        return node;
      }),
    },
    createElement: vi.fn(() => textarea),
    execCommand: vi.fn(execCommandImpl),
  };

  const win = {
    scrollX: 12,
    scrollY: 340,
    scrollTo: vi.fn(),
    open: vi.fn(),
    location: { assign: vi.fn() },
  };

  return { doc, win, textarea, appended };
}

describe('copyTextToClipboard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses navigator.clipboard.writeText when available and permitted', async () => {
    const { win, doc } = createFakeDom(() => true);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await expect(copyTextToClipboard('MV-10042')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('MV-10042');
    expect(doc.execCommand).not.toHaveBeenCalled();
  });

  it('falls back to execCommand copy with 16px textarea when clipboard.writeText rejects', async () => {
    const { win, doc, textarea, appended } = createFakeDom(() => true);
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await expect(copyTextToClipboard('01712345678')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(textarea.style.fontSize).toBe('16px');
    expect(textarea.value).toBe('01712345678');
    expect(doc.execCommand).toHaveBeenCalledWith('copy');
    expect(textarea.remove).toHaveBeenCalledTimes(1);
    expect(appended).toHaveLength(0);
  });

  it('falls back to execCommand copy when navigator.clipboard is missing', async () => {
    const { win, doc, textarea } = createFakeDom(() => true);
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('navigator', {});

    await expect(copyTextToClipboard('NO-API')).resolves.toBe(true);
    expect(textarea.style.fontSize).toBe('16px');
    expect(doc.execCommand).toHaveBeenCalledWith('copy');
  });

  it('returns false without throwing when both clipboard API and execCommand fail', async () => {
    const { win, doc } = createFakeDom(() => false);
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('navigator', {});

    await expect(copyTextToClipboard('FALLBACK-TEST')).resolves.toBe(false);
  });
});

describe('safeOpenExternalUrl', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns true and clears opener when window.open succeeds', () => {
    const { win } = createFakeDom(() => true);
    const popup = { opener: win };
    win.open.mockReturnValue(popup);
    vi.stubGlobal('window', win);

    expect(safeOpenExternalUrl('https://maevelle.bd/policies/shipping')).toBe(true);
    expect(win.open).toHaveBeenCalledWith(
      'https://maevelle.bd/policies/shipping',
      '_blank',
      'noopener,noreferrer',
    );
    expect(popup.opener).toBeNull();
  });

  it('falls back to same-window navigation when popup is blocked and requested', () => {
    const { win } = createFakeDom(() => true);
    win.open.mockReturnValue(null);
    vi.stubGlobal('window', win);

    expect(safeOpenExternalUrl('https://maevelle.bd/policies/returns')).toBe(false);
    expect(win.location.assign).not.toHaveBeenCalled();

    expect(
      safeOpenExternalUrl('https://maevelle.bd/policies/returns', { fallbackSameWindow: true }),
    ).toBe(true);
    expect(win.location.assign).toHaveBeenCalledWith('https://maevelle.bd/policies/returns');
  });
});
