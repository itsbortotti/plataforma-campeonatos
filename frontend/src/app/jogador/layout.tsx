import { Header } from "@/components/layout/Header";

export default function PlayerPortalLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <Header />
      <main className="flex-1">{children}</main>
    </>
  );
}
