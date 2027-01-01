import { StoreProvider } from '@/lib/store-context';
import { AppShell } from '@/components/AppShell';

export default function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <StoreProvider>
      <AppShell>{children}</AppShell>
    </StoreProvider>
  );
}
