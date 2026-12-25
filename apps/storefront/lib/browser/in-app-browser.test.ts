import { describe, expect, it } from 'vitest';
import { detectInAppBrowser } from './in-app-browser';

describe('detectInAppBrowser', () => {
  it('detects Instagram iOS and Android in-app browsers', () => {
    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22C152 Instagram 360.0.0.0.0',
      ),
    ).toEqual({ isInAppBrowser: true, app: 'instagram', platform: 'ios' });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 360.0.0.0.0 Android',
      ),
    ).toEqual({ isInAppBrowser: true, app: 'instagram', platform: 'android' });
  });

  it('detects Facebook and Messenger in-app browsers', () => {
    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 [FBAN/FBIOS;FBAV/480.0.0]',
      ),
    ).toEqual({ isInAppBrowser: true, app: 'facebook', platform: 'ios' });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 [FB_IAB/FB4A;FBAV/480.0.0;]',
      ),
    ).toEqual({ isInAppBrowser: true, app: 'facebook', platform: 'android' });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 [FBAN/EMA;FB_IAB/MESSENGER;Orca-Android]',
      ),
    ).toEqual({ isInAppBrowser: true, app: 'messenger', platform: 'android' });
  });

  it('detects TikTok, WhatsApp, Line, and generic WebViews', () => {
    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 BytedanceWebview/d8a21c6',
      ),
    ).toEqual({ isInAppBrowser: true, app: 'tiktok', platform: 'ios' });

    expect(
      detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) WhatsApp/2.24.20'),
    ).toEqual({ isInAppBrowser: true, app: 'whatsapp', platform: 'ios' });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 13; SM-A536B Build/TP1A; wv) AppleWebKit/537.36 Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36',
      ),
    ).toEqual({ isInAppBrowser: true, app: 'other', platform: 'android' });
  });

  it('does not flag standard Safari, Chrome, or desktop browsers', () => {
    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
      ).isInAppBrowser,
    ).toBe(false);

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148',
      ).isInAppBrowser,
    ).toBe(false);

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ).isInAppBrowser,
    ).toBe(false);

    expect(detectInAppBrowser('')).toEqual({
      isInAppBrowser: false,
      app: null,
      platform: 'other',
    });
  });
});
