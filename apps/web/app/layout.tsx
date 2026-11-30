import './globals.css';
import type { ReactNode } from 'react';

export const metadata = { title: 'WhiteBank Lending' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <div className="bg-amber-100 px-4 py-1 text-center text-xs font-semibold text-amber-900">
          Demo environment — bureau, KYC/AML, core banking and disbursement are SIMULATED. Synthetic data only.
        </div>
        {children}
      </body>
    </html>
  );
}
