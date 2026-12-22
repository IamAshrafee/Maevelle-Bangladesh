import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Bengali, Playfair_Display, Plus_Jakarta_Sans } from 'next/font/google';

import './globals.css';
import { StorefrontBottomControls } from '@/components/layout/storefront-bottom-controls';
import { StorefrontFooter } from '@/components/layout/storefront-footer';
import { StorefrontHeader } from '@/components/layout/storefront-header';
import { StorefrontToastViewport } from '@/components/ui/storefront-toast-viewport';
import { SkipLink } from '@/components/ui/skip-link';
import { CartFeedback } from '@/features/cart/components/cart-feedback';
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

export const viewport: Viewport = {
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
        <StorefrontQueryProvider>
          <StorefrontHeader />
          <CartFeedback />
          <div id="main-content" tabIndex={-1}>
            {children}
          </div>
          <StorefrontFooter />
          <StorefrontBottomControls />
          <StorefrontToastViewport />
        </StorefrontQueryProvider>
      </body>
    </html>
  );
}
