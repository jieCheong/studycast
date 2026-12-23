import { lazy, Suspense } from "react";
import { MotionConfig } from "framer-motion";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  BrowserRouter,
  Route,
  Routes,
  Link,
  useLocation,
} from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, ProtectedRoute } from "@/lib/auth";
const Index = lazy(() => import("./pages/Index"));
const Auth = lazy(() => import("./pages/Auth"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const TermsOfService = lazy(() => import("./pages/TermsOfService"));
const NotFound = lazy(() => import("./pages/NotFound"));

const Demo = lazy(() => import("./demo/Workspace"));
const portfolio = import.meta.env.VITE_PORTFOLIO === "true";
function OfflineAccounts() {
  return (
    <main className="mx-auto max-w-lg p-8 py-24">
      <h1 className="text-3xl font-bold">Account services are offline</h1>
      <p className="my-6">
        Sign-in and uploads are paused. Explore StudyCast with a sample course,
        no account required.
      </p>
      <Link className="btn" to="/demo">
        Try Demo
      </Link>
    </main>
  );
}
function Session({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return portfolio || pathname === "/demo" || pathname === "/demo/" ? (
    <>{children}</>
  ) : (
    <AuthProvider>{children}</AuthProvider>
  );
}
const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Session>
          <MotionConfig reducedMotion="user">
            <Suspense
              fallback={
                <div className="skeleton" role="status" aria-label="Loading" />
              }
            >
              <Routes>
                <Route path="/" element={<Index />} />
                <Route path="/demo" element={<Demo />} />
                <Route
                  path="/auth"
                  element={portfolio ? <OfflineAccounts /> : <Auth />}
                />
                <Route
                  path="/reset-password"
                  element={portfolio ? <OfflineAccounts /> : <ResetPassword />}
                />
                <Route
                  path="/dashboard/*"
                  element={
                    portfolio ? (
                      <OfflineAccounts />
                    ) : (
                      <ProtectedRoute>
                        <Dashboard />
                      </ProtectedRoute>
                    )
                  }
                />
                <Route path="/privacy" element={<PrivacyPolicy />} />
                <Route path="/terms" element={<TermsOfService />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </MotionConfig>
        </Session>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
