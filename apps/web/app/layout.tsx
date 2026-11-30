import './globals.css';
import type { ReactNode } from 'react';
import { Bricolage_Grotesque, JetBrains_Mono, Manrope } from 'next/font/google';

const sans = Manrope({ subsets: ['latin'], variable: '--nf-sans', display: 'swap' });
const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--nf-display', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--nf-mono', display: 'swap' });

export const metadata = { title: 'WhiteBank Lending' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
