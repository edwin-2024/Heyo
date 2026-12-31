"use client";

import React, { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, useSession } from "@/lib/auth/client";
import { startGoogleOAuth } from "@/lib/auth/social";
import {
  formatAuthError,
  toAuthErrorLike,
  type AuthErrorLike,
} from "@/lib/auth/errors";
import { AuthShowcasePanel } from "@/components/landing/AuthShowcasePanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ArrowLeft, Loader2, AlertCircle, KeyRound } from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session, isPending: isSessionLoading } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isUnverified, setIsUnverified] = useState(false);
  const [isShaking, setIsShaking] = useState(false);

  const triggerShake = useCallback(() => {
    setIsShaking(false);
    requestAnimationFrame(() => {
      setIsShaking(true);
    });
  }, []);

  useEffect(() => {
    const isEmailVerified = Boolean(
      (session?.user as { emailVerified?: boolean } | undefined)?.emailVerified
    );
    if (session?.user && isEmailVerified && !isSessionLoading) {
      router.replace("/dashboard");
    }
  }, [session, isSessionLoading, router]);

  useEffect(() => {
    const error = searchParams.get("error");
    if (error === "account_not_linked") {
      setErrorMessage(
        "An account with this email already exists using email & password. Please log in using your password below."
      );
    } else if (error) {
      setErrorMessage(`Authentication notice: ${error}`);
    } else if (searchParams.get("verified") === "true") {
      setErrorMessage(null);
    }
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;

    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      triggerShake();
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setIsUnverified(false);

    const resolveLoginError = (
      error: AuthErrorLike | null | undefined,
      fallback: string
    ) => {
      const code = error?.code?.toUpperCase() || "";
      const lowerMessage = error?.message?.toLowerCase() || "";
      if (
        code === "EMAIL_NOT_VERIFIED" ||
        code === "EMAIL_NOT_CONFIRMED" ||
        lowerMessage.includes("email not verified") ||
        lowerMessage.includes("email not confirmed")
      ) {
        setIsUnverified(true);
        setErrorMessage(
          "Your email address has not been verified yet. Please enter the 6-digit OTP code sent to your email."
        );
      } else if (
        code === "INVALID_EMAIL_OR_PASSWORD" ||
        code === "INVALID_CREDENTIALS" ||
        lowerMessage.includes("invalid email or password") ||
        lowerMessage.includes("invalid login credentials")
      ) {
        setErrorMessage(
          "Invalid email or password. If you originally signed up with Google, please click 'Continue with Google' above."
        );
      } else {
        setErrorMessage(formatAuthError(error, fallback));
      }
      triggerShake();
    };

    try {
      const res = await signIn.email({
        email,
        password,
      });

      if (res.error) {
        resolveLoginError(res.error, "Invalid credentials. Please try again.");
      } else {
        router.push("/dashboard");
      }
    } catch (err: unknown) {
      resolveLoginError(toAuthErrorLike(err), "An unexpected error occurred.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsGoogleLoading(true);
    setErrorMessage(null);
    setIsUnverified(false);
    const result = await startGoogleOAuth(
      "/dashboard",
      "Failed to initiate Google sign in."
    );
    if (!result.ok) {
      setErrorMessage(result.error);
      triggerShake();
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="relative min-h-dvh w-full flex flex-col lg:flex-row bg-background text-foreground transition-colors duration-150 selection:bg-primary/20 selection:text-foreground overflow-x-hidden">
      {/* Background grain texture */}
      <div className="grain dark:opacity-[0.035] opacity-[0.015]" aria-hidden="true" />

      {/* LEFT COLUMN: Auth Form Area */}
      <div className="w-full lg:w-1/2 min-h-dvh flex flex-col justify-between px-4 sm:px-10 lg:px-14 py-6 sm:py-8 z-20">
        {/* Top Bar: Brand + Back Link (never overlaps on 375px mobile or 720p desktop) */}
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="inline-flex items-center gap-2.5 group">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <svg
                className="w-4 h-4 shrink-0 fill-current"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <g transform="rotate(-30 12 12)">
                  <circle cx="7.3" cy="3.2" r="1.45" />
                  <rect x="5.5" y="4.7" width="3.6" height="14.6" rx="1.8" />
                  <rect x="14.9" y="4.7" width="3.6" height="14.6" rx="1.8" />
                  <circle cx="16.7" cy="20.8" r="1.45" />
                </g>
              </svg>
            </div>
            <span className="font-bold text-lg tracking-tight text-foreground">
              Heyo<span className="font-normal text-muted-foreground">.ai</span>
            </span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors duration-150 ease-[var(--ease-out)] bg-card/70 backdrop-blur-md border border-border px-3 py-1.5 rounded-full shadow-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Heyo</span>
          </Link>
        </div>

        {/* Center Card */}
        <div className="w-full max-w-md mx-auto my-6 lg:my-auto py-2">
          <Card
            onAnimationEnd={() => setIsShaking(false)}
            className={cn(
              "border-border bg-card/90 backdrop-blur-xl shadow-2xl relative overflow-hidden",
              isShaking && "auth-shake"
            )}
          >
            {/* Subtle top edge liquid shine reflection */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-foreground/25 to-transparent" />

            <CardHeader className="space-y-1.5 pb-4">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-pixel text-muted-foreground uppercase tracking-wider">
                  AUTH // OPERATOR GATE
                </span>
                <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
              </div>
              <CardTitle className="text-2xl font-medium tracking-tight">
                Welcome back
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground">
                Sign in to your Operator Workspace to manage your AI Agent and live Visitor Conversations.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {!errorMessage && searchParams.get("verified") === "true" && (
                <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-400">
                  <span>Email verified! Sign in below to access your Workspace.</span>
                </div>
              )}

              {errorMessage && (
                <div className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 shrink-0 text-destructive mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                  {isUnverified && (
                    <Link
                      href={`/signup?verify=true&email=${encodeURIComponent(email)}`}
                      className="inline-flex items-center gap-1.5 font-medium text-xs text-destructive underline hover:opacity-80 pl-6"
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Enter 6-digit OTP verification code &rarr;
                    </Link>
                  )}
                </div>
              )}

              <Button
                type="button"
                variant="outline"
                className="w-full h-10 border-input bg-background/80 hover:bg-accent text-foreground flex items-center justify-center gap-2.5 text-xs font-medium shadow-sm"
                onClick={handleGoogleSignIn}
                disabled={isGoogleLoading || isLoading}
              >
                {isGoogleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="currentColor"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="currentColor"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="currentColor"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                )}
                <span>Continue with Google</span>
              </Button>

              <div className="relative my-4">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border" />
                </div>
                <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
                  <span className="bg-card px-2.5 text-muted-foreground font-mono">
                    or with Operator credentials
                  </span>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs">
                    Email Address
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="operator@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    disabled={isLoading}
                    className="h-10 text-xs bg-background/60"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password" className="text-xs">
                      Password
                    </Label>
                  </div>
                  <Input
                    id="password"
                    type="password"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={8}
                    disabled={isLoading}
                    className="h-10 text-xs bg-background/60"
                  />
                </div>

                <Button
                  type="submit"
                  variant="default"
                  size="btn"
                  className="w-full mt-2 font-medium shadow-md"
                  disabled={isLoading || isGoogleLoading}
                >
                  {isLoading ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" /> Signing in...
                    </span>
                  ) : (
                    "Sign In"
                  )}
                </Button>
              </form>
            </CardContent>

            <CardFooter className="flex flex-col space-y-2 border-t border-border pt-4 text-center">
              <p className="text-xs text-muted-foreground">
                Don&apos;t have a Workspace yet?{" "}
                <Link
                  href="/signup"
                  className="text-foreground hover:underline font-semibold"
                >
                  Create Workspace
                </Link>
              </p>
            </CardFooter>
          </Card>
        </div>

        {/* Footer info */}
        <div className="text-center sm:text-left text-[11px] text-muted-foreground flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-border/50 pt-4">
          <span>&copy; {new Date().getFullYear()} Heyo Technologies Inc.</span>
          <div className="flex items-center gap-4">
            <Link href="/" className="hover:text-foreground transition-colors duration-150">
              Privacy
            </Link>
            <Link href="/" className="hover:text-foreground transition-colors duration-150">
              Terms
            </Link>
            <Link href="/" className="hover:text-foreground transition-colors duration-150">
              Security
            </Link>
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: Unified Monochrome Architectural Preview */}
      <AuthShowcasePanel contextLabel="OPERATOR CONSOLE" />
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh w-full flex items-center justify-center bg-background">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
