import { Header } from "@/components/layout/Header";
import { SponsorsStrip } from "@/components/sponsors/SponsorsStrip";

export default function PlayerPortalLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <Header />
      <main className="flex-1">{children}</main>
      <div className="pb-24">
        <SponsorsStrip />
      </div>
    </>
  );
}
