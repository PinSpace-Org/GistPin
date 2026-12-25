import '@fontsource-variable/manrope';
import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'GistPin · Around you',
  description: 'Local updates with checkable timestamps on Stellar Testnet.',
  icons: { icon: '/pin.svg' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
