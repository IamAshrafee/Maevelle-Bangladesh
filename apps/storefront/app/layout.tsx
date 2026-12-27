import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Noto_Sans_Bengali, Playfair_Display, Plus_Jakarta_Sans } from 'next/font/google';

import './globals.css';
import { StorefrontMotionProvider } from '@/components/motion/storefront-motion';
import { NavigationProgress } from '@/components/navigation/navigation-progress';
import { ScrollMemoryObserver } from '@/components/navigation/scroll-memory-observer';
import { KeyboardViewportObserver } from '@/components/ui/keyboard-viewport-observer';
import { StorefrontToastViewport } from '@/components/ui/storefront-toast-viewport';
import { SkipLink } from '@/components/ui/skip-link';
import { TouchPressObserver } from '@/components/ui/touch-press-observer';
import { GlobalCartFeedback } from '@/features/cart/components/cart-feedback';
import { StorefrontChat } from '@/features/chat/chat-root';
import { StorefrontQueryProvider } from '@/lib/query/provider';
import { storefrontPublicBaseUrl } from '@/lib/env/storefront';

// Fastify is a runtime service in the standalone deployment, so routes must not
// attempt to prerender against an API that does not exist in the build stage.
export const dynamic = 'force-dynamic';

const uiFont = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-plus-jakarta',
  display: 'swap',
  adjustFontFallback: false,
  // Keep generic system families OUT of this fallback array so Chrome continues
  // to `--font-taka` (U+09F3, ৳) and `--font-noto-bengali` before hitting system-ui.
  fallback: ['Plus Jakarta Sans Metric', 'Plus Jakarta Sans Metric Android'],
});
const editorialFont = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-playfair',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['Playfair Display Metric', 'Playfair Display Metric Georgia'],
});
// Single-glyph (U+09F3, ৳) variable subset of Noto Sans Bengali (~4 KB) with vertical
// metrics locked to Plus Jakarta Sans (asc 103.8% / desc 22.2%) so prices never inflate
// line-height or trigger the full ~105 KB Bengali webfont on English storefront routes.
const takaFont = localFont({
  src: './fonts/noto-sans-bengali-taka.woff2',
  weight: '100 900',
  style: 'normal',
  variable: '--font-taka',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  fallback: ['Maevelle Taka Metric'],
  declarations: [
    { prop: 'unicode-range', value: 'U+09F3' },
    { prop: 'ascent-override', value: '103.8%' },
    { prop: 'descent-override', value: '22.2%' },
    { prop: 'line-gap-override', value: '0%' },
  ],
});
// Full Bengali face loads lazily (preload: false) only when Bangla text renders (e.g.
// lang="bn" checkout mode, chat messages, or address search), keeping LCP clear.
const bengaliFont = Noto_Sans_Bengali({
  subsets: ['bengali'],
  variable: '--font-noto-bengali',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(storefrontPublicBaseUrl),
  title: {
    default: 'Maevelle Storefront',
    template: '%s | Maevelle',
  },
  description:
    'Shop Maevelle fashion with clear sizing, secure checkout, and dependable order tracking.',
};

// Deliberately keep default `resizes-visual` (do not set `interactiveWidget: 'resizes-content'`):
// shrinking `window.innerHeight` on Android Chrome/WebView would collapse the
// `layoutHeight - visualHeight` delta used by `KeyboardViewportObserver` and trap fixed bottom
// chrome above the keyboard. Pinch-zoom remains unlocked for WCAG accessibility.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  colorScheme: 'light',
  themeColor: '#fffaf7',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      className="scroll-pb-[var(--storefront-bottom-clearance,0px)]"
      lang="en"
      suppressHydrationWarning
    >
      <body
        className={`${uiFont.variable} ${editorialFont.variable} ${takaFont.variable} ${bengaliFont.variable} flex flex-col pb-[var(--storefront-bottom-clearance,0px)] print:block`}
        suppressHydrationWarning
      >
        <SkipLink>Skip to content</SkipLink>
        <TouchPressObserver />
        <KeyboardViewportObserver />
        <ScrollMemoryObserver />
        <NavigationProgress />
        <StorefrontMotionProvider>
          <StorefrontQueryProvider>
            <GlobalCartFeedback />
            <StorefrontChat>{children}</StorefrontChat>
            <StorefrontToastViewport />
          </StorefrontQueryProvider>
        </StorefrontMotionProvider>
      </body>
    </html>
  );
}
