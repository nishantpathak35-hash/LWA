import '../app/globals.css';
import { Inter, JetBrains_Mono } from 'next/font/google';
import { Toaster } from '../components/ui/Toast';
import { ConfirmProvider } from '../components/ui/ConfirmDialog';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const viewport = {
  themeColor: '#09090b',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export const metadata = {
  title: 'PTS · Luxeworx Atelier',
  description: 'PTS — Procurement, invoicing, payments, and workforce tracking',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'PTS'
  }
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`dark ${inter.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <body className="bg-background text-foreground min-h-screen font-sans overflow-x-hidden antialiased" suppressHydrationWarning>
        <ConfirmProvider>
          {children}
        </ConfirmProvider>
        <Toaster />
      </body>
    </html>
  );
}
