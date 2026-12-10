import { type ReactNode, useEffect, useRef } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { ClerkProvider, Show, SignIn, SignUp, useClerk } from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { Route, Switch, Redirect, useLocation, Router as WouterRouter } from "wouter";
import { ToastProvider } from "@workspace/gomrok-asaan/components/toast";
import NotFound from "@/pages/not-found";
import LandingPage from "@/pages/landing";
import DashboardPage from "@/pages/dashboard";
import CasesPage from "@/pages/cases";
import CaseDetailPage from "@/pages/case-detail";
import FinancePage from "@/pages/finance";
import ReportsPage from "@/pages/reports";
import PublicTrackingPage from "@/pages/public-tracking";
import StaffShell from "@/components/staff-shell";

const queryClient = new QueryClient();
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string) {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || "/" : path;
}

if (!clerkPubKey) throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env file");

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "hsl(var(--chart-2))",
    colorForeground: "hsl(var(--foreground))",
    colorMutedForeground: "hsl(var(--muted-foreground))",
    colorDanger: "hsl(var(--destructive))",
    colorBackground: "hsl(var(--card))",
    colorInput: "hsl(var(--background))",
    colorInputForeground: "hsl(var(--foreground))",
    colorNeutral: "hsl(var(--foreground))",
    fontFamily: "Vazirmatn, sans-serif",
    borderRadius: "var(--radius)",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-card rounded-xl w-96 max-w-full overflow-hidden",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-foreground",
    headerSubtitle: "text-muted-foreground",
    socialButtonsBlockButtonText: "text-foreground",
    formFieldLabel: "text-foreground",
    footerActionLink: "text-primary",
    footerActionText: "text-muted-foreground",
    dividerText: "text-muted-foreground",
    identityPreviewEditButton: "text-primary",
    formFieldSuccessText: "text-chart-2",
    alertText: "text-destructive",
    logoBox: "flex justify-center",
    logoImage: "object-contain",
    socialButtonsBlockButton: "border-border",
    formButtonPrimary: "bg-primary text-primary-foreground",
    formFieldInput: "bg-background text-foreground border-border",
    footerAction: "border-border",
    dividerLine: "bg-border",
    alert: "border-destructive",
    otpCodeFieldInput: "bg-background text-foreground",
    formFieldRow: "text-foreground",
    main: "text-foreground",
  },
};

function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-8" dir="rtl">
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-8" dir="rtl">
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
    </div>
  );
}

function HomeRedirect() {
  return (
    <>
      <Show when="signed-in"><Redirect to="/dashboard" /></Show>
      <Show when="signed-out"><LandingPage /></Show>
    </>
  );
}

function Protected({ children }: { children: ReactNode }) {
  return (
    <>
      <Show when="signed-in">{children}</Show>
      <Show when="signed-out"><Redirect to="/sign-in" /></Show>
    </>
  );
}

function StaffRoute({ children }: { children: ReactNode }) {
  return <Protected><StaffShell>{children}</StaffShell></Protected>;
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const userRef = useRef<string | null | undefined>(undefined);
  useEffect(() => addListener(({ user }) => {
    const id = user?.id ?? null;
    if (userRef.current !== undefined && userRef.current !== id) client.clear();
    userRef.current = id;
  }), [addListener, client]);
  return null;
}

function ClerkRoutes() {
  const [, setLocation] = useLocation();
  const dariLocalization = {
    signIn: {
      start: { title: "به حساب خود خوش آمدید", subtitle: "برای ادامه وارد حساب کاری خود شوید", actionText: "حساب ندارید؟", actionLink: "ثبت‌نام" },
      password: { title: "رمز عبور خود را وارد کنید", subtitle: "رمز عبور حساب کاری خود را وارد نمایید", actionLink: "رمز عبور را فراموش کرده‌اید؟" },
      emailCode: { title: "کد تأیید را بررسی کنید", subtitle: "کد تأیید به نشانی ایمیل شما فرستاده شد", resendButton: "ارسال دوباره کد" },
      alternativeMethods: { title: "روش دیگری را انتخاب کنید", actionLink: "استفاده از روش دیگر" },
    },
    signUp: {
      start: { title: "حساب کاری بسازید", subtitle: "برای آغاز پیگیری پرونده‌ها ثبت‌نام کنید", actionText: "از قبل حساب دارید؟", actionLink: "ورود" },
      continue: { title: "تأیید ایمیل", subtitle: "ایمیل خود را برای ادامه تأیید کنید" },
      emailCode: { title: "کد تأیید ایمیل", subtitle: "کد تأیید به ایمیل شما فرستاده شد", resendButton: "ارسال دوباره کد" },
    },
    formFieldLabel__emailAddress: "نشانی ایمیل",
    formFieldLabel__password: "رمز عبور",
    formFieldLabel__firstName: "نام",
    formFieldLabel__lastName: "نام خانوادگی",
    formButtonPrimary: "ادامه",
    dividerText: "یا",
    footerActionText: "حساب ندارید؟",
    footerActionLink: "ثبت‌نام",
    socialButtonsBlockButton: "ادامه با {{provider}}",
  };
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={dariLocalization as never}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <ToastProvider>
          <Switch>
            <Route path="/" component={HomeRedirect} />
            <Route path="/sign-in/*?" component={SignInPage} />
            <Route path="/sign-up/*?" component={SignUpPage} />
            <Route path="/track/:trackingCode" component={PublicTrackingPage} />
            <Route path="/dashboard"><StaffRoute><DashboardPage /></StaffRoute></Route>
            <Route path="/cases"><StaffRoute><CasesPage /></StaffRoute></Route>
            <Route path="/cases/:caseId"><StaffRoute><CaseDetailPage /></StaffRoute></Route>
            <Route path="/finance"><StaffRoute><FinancePage /></StaffRoute></Route>
            <Route path="/reports"><StaffRoute><ReportsPage /></StaffRoute></Route>
            <Route component={NotFound} />
          </Switch>
        </ToastProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

export default function App() {
  return <WouterRouter base={basePath}><ClerkRoutes /></WouterRouter>;
}
