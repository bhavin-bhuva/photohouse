import { ThemeToggle } from "@/components/ui/ThemeToggle";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-screen bg-surface-page sm:flex sm:items-center sm:justify-center">
      <div className="absolute inset-x-0 top-0 z-50 flex h-16 items-center justify-between px-6">
        <span className="text-base font-medium tracking-tight text-content-primary">PhotoHouse</span>
        <ThemeToggle />
      </div>

      <div className="relative w-full pt-16 sm:max-w-sm sm:px-0 sm:pt-0">{children}</div>
    </div>
  );
}
