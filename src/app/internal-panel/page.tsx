import type { Metadata } from 'next';
import AdminPanel from '@/components/AdminPanel';

export const metadata: Metadata = {
  title: 'Moderación',
  robots: {
    index: false,
    follow: false,
  },
};

export default function InternalPanelPage() {
  return <AdminPanel />;
}
