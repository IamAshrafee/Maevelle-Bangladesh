import type { Metadata, Viewport } from 'next';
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
import { StorefrontQueryProvider } from '@/lib/query/provider';
import { storefrontPublicBaseUrl } from '@/lib/env/storefront';

// Fastify is a runtime service in the standalone deployment, so routes must not
// attempt to prerender against an API that does not exist in the build stage.
export const dynamic = 'force-dynamic';

const uiFont = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});
const editorialFont = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-playfair',
  display: 'swap',
});
const bengaliFont = Noto_Sans_Bengali({
  subsets: ['bengali'],
  variable: '--font-noto-bengali',
  display: 'swap',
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
        className={`${uiFont.variable} ${editorialFont.variable} ${bengaliFont.variable} pb-[var(--storefront-bottom-clearance,0px)]`}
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
            {children}
            <StorefrontToastViewport />
          </StorefrontQueryProvider>
        </StorefrontMotionProvider>
      </body>
    </html>
  );
}
