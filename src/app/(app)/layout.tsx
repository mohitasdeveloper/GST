import type { ReactNode } from 'react';
import Nav from '@/components/Nav';

export default function AppLayout({ children }: { children: ReactNode }) {
  return (<><main className="mx-auto max-w-2xl px-3 pb-24 pt-4">{children}</main><Nav /></>);
}
