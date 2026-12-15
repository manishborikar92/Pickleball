import { Header, Footer } from "@/components/layout";

/**
 * Shared header, footer, and centered layout for booking status and receipts.
 */
export default function BookingStatusLayout({ children }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="flex flex-1 items-center justify-center">
        {children}
      </main>
      <Footer />
    </div>
  );
}
