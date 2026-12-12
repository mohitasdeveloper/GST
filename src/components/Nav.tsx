'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const tabs = [
  { href: '/invoices', label: 'Invoices', icon: '🧾', match: (p: string) => p.startsWith('/invoices') && p !== '/invoices/new' },
  { href: '/invoices/new', label: 'New bill', icon: '➕', match: (p: string) => p === '/invoices/new' },
  { href: '/purchases', label: 'Purchases', icon: '📥', match: (p: string) => p.startsWith('/purchases') },
  { href: '/customers', label: 'Customers', icon: '👤', match: (p: string) => p.startsWith('/customers') },
];

export default function Nav() {
  const path = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex h-14 border-t border-stone-200 bg-white">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} className={`flex flex-1 flex-col items-center justify-center text-xs ${t.match(path) ? 'font-bold text-amber-700' : 'text-stone-500'}`}>
          <span className="text-base leading-none">{t.icon}</span>{t.label}
        </Link>
      ))}
      <form action="/auth/signout" method="post" className="flex flex-1">
        <button className="flex flex-1 flex-col items-center justify-center text-xs text-stone-500"><span className="text-base leading-none">🚪</span>Logout</button>
      </form>
    </nav>
  );
}
