import type { Metadata, Viewport } from 'next';
import { inter, geist, hindSiliguri, jetbrainsMono } from '@/fonts';
import { I18nProvider } from '@/lib/i18n';
import { getServerLocale } from '@/lib/i18n/server';
import './globals.css';

export const viewport: Viewport = {
  themeColor: '#0f766e',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'AI Career Mentor',
  description:
    'Bangla-first career roadmap, daily study plan, and AI practice mentor.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
  },
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  const locale = await getServerLocale();

  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${inter.variable} ${geist.variable} ${hindSiliguri.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col">
        <I18nProvider initialLocale={locale}>
          <div className="flex flex-1 flex-col">{children}</div>
        </I18nProvider>
      </body>
    </html>
  );
}
