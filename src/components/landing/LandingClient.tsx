"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useSession } from "@/lib/auth/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { GuardrailStrip } from "@/components/landing/GuardrailStrip";
import { cn } from "@/lib/utils";
import { ShieldCheck, Cpu, Layers, DollarSign, CheckCircle2, ArrowRight } from "lucide-react";

type ModalType = "benefits" | "guardrails" | "architecture" | "pricing" | null;

interface LandingClientProps {
  initialHasSession: boolean;
}

export function LandingClient({ initialHasSession }: LandingClientProps) {
  const { data: session, isPending } = useSession();
  const isEmailVerified = Boolean(
    (session?.user as { emailVerified?: boolean } | undefined)?.emailVerified
  );
  const hasSession = isPending
    ? initialHasSession
    : Boolean(session?.user && isEmailVerified);

  const [modalType, setModalType] = useState<ModalType>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const firstNavBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasMenuOpenRef = useRef(false);
  const skipFocusRestoreRef = useRef(false);

  // Respect prefers-reduced-motion cleanly for background ambient video
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");

    const updateMotion = () => {
      const reduced = mq.matches;
      setPrefersReducedMotion(reduced);
      if (reduced) {
        videoRef.current?.pause();
      } else {
        videoRef.current?.play().catch(() => {});
      }
    };

    updateMotion();
    mq.addEventListener("change", updateMotion);
    return () => mq.removeEventListener("change", updateMotion);
  }, []);

  // Catch cached video already ready before hydration
  useEffect(() => {
    if (videoRef.current && videoRef.current.readyState >= 2) {
      setVideoReady(true);
    }
  }, []);

  // Manage body class and focus containment for mobile drawer menu
  useEffect(() => {
    const prevOpen = wasMenuOpenRef.current;
    wasMenuOpenRef.current = menuOpen;

    if (menuOpen) {
      document.body.classList.add("menu-open");
      skipFocusRestoreRef.current = false;
      const rafId = requestAnimationFrame(() => {
        firstNavBtnRef.current?.focus();
      });
      return () => {
        cancelAnimationFrame(rafId);
        document.body.classList.remove("menu-open");
      };
    }

    document.body.classList.remove("menu-open");
    if (prevOpen && !skipFocusRestoreRef.current) {
      menuToggleBtnRef.current?.focus();
    }
    skipFocusRestoreRef.current = false;

    return () => {
      document.body.classList.remove("menu-open");
    };
  }, [menuOpen]);

  // Handle escape key to close menu
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && menuOpen) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen]);

  // Handle window resize: close menu if width >= 901px
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 901) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Clean up entrance animation on completion without stripping interactive transforms
  useEffect(() => {
    const appears = document.querySelectorAll(".appear");
    const onAnimEnd = (e: Event) => {
      const target = e.currentTarget as HTMLElement;
      if (target) {
        target.classList.add("is-in");
      }
    };

    appears.forEach((el) => {
      el.addEventListener("animationend", onAnimEnd, { once: true });
    });

    const rAfId = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        let hasRunning = false;
        appears.forEach((el) => {
          const anims = el.getAnimations?.();
          if (anims && anims.some((a) => a.playState === "running")) {
            hasRunning = true;
          }
        });
        if (!hasRunning) {
          appears.forEach((el) => el.classList.add("is-in"));
        }
      });
    });

    return () => {
      cancelAnimationFrame(rAfId);
      appears.forEach((el) => {
        el.removeEventListener("animationend", onAnimEnd);
      });
    };
  }, []);

  const openPill = useCallback((type: ModalType) => {
    skipFocusRestoreRef.current = true;
    setModalType(type);
    setMenuOpen(false);
  }, []);

  const ctaHref = hasSession ? "/dashboard" : "/login";

  return (
    <>
      {/* Obsidian fallback canvas so video never flashes blank black */}
      <div
        className="fixed inset-0 z-0 bg-[radial-gradient(ellipse_at_50%_28%,#181b22_0%,#0a0b0e_58%,#050506_100%)] pointer-events-none"
        aria-hidden="true"
      />

      {/* Video Background */}
      <video
        ref={videoRef}
        autoPlay={!prefersReducedMotion}
        loop
        muted
        playsInline
        preload="metadata"
        onCanPlay={() => setVideoReady(true)}
        onLoadedData={() => setVideoReady(true)}
        className={cn(
          "hero-video-bg transition-opacity duration-300 ease-[var(--ease-out)]",
          videoReady && !prefersReducedMotion ? "opacity-100" : "opacity-0"
        )}
        aria-hidden="true"
      >
        <source
          src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260818_072341_50851634-bbc3-4c33-9acc-7647d4db44aa.mp4"
          type="video/mp4"
        />
      </video>

      {/* Hero scrim */}
      <div className="hero-video-scrim" aria-hidden="true" />

      {/* Background grain texture (z-index: 2, below content & modals) */}
      <div className="grain" aria-hidden="true" />

      {/* Main Single-Viewport Page Grid */}
      <div className="landing-viewport page-container relative z-10 grid grid-rows-[auto_1fr_auto] min-h-screen">
        {/* Mobile menu backdrop */}
        <div
          className={cn(
            "menu-backdrop fixed inset-0 z-40 bg-black/55 backdrop-blur-xl transition-opacity duration-200 ease-[var(--ease-out)] min-[901px]:hidden",
            menuOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
          )}
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />

        {/* Header - 3 Column Balanced Grid */}
        <header
          className="header relative z-50 grid grid-cols-[1fr_auto_1fr] max-[900px]:grid-cols-[1fr_auto_auto] items-center"
          style={{
            padding: "var(--header-y) var(--header-x) 10px",
          }}
        >
          {/* Left: Brand Logo */}
          <Link
            href="/"
            inert={menuOpen}
            className="logo appear appear--scale inline-flex items-center gap-[9px] justify-self-start font-semibold text-white tracking-[-0.03em] select-none"
            style={
              {
                "--d": "0ms",
                fontSize: "var(--logo)",
              } as React.CSSProperties
            }
            aria-label="Heyo"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="w-[var(--logo-mark)] h-[var(--logo-mark)] text-white shrink-0"
              aria-hidden="true"
            >
              <g transform="rotate(-30 12 12)">
                <circle cx="7.3" cy="3.2" r="1.45" />
                <rect x="5.5" y="4.7" width="3.6" height="14.6" rx="1.8" />
                <rect x="14.9" y="4.7" width="3.6" height="14.6" rx="1.8" />
                <circle cx="16.7" cy="20.8" r="1.45" />
              </g>
            </svg>
            <span>
              Heyo<span className="font-normal text-neutral-400">.ai</span>
            </span>
          </Link>

          {/* Center: Desktop Nav / Smooth Mobile Drawer */}
          <nav
            id="site-nav"
            aria-label="Primary"
            className={cn(
              "items-center justify-self-center",
              "max-[900px]:fixed max-[900px]:inset-0 max-[900px]:z-45 max-[900px]:flex max-[900px]:flex-col max-[900px]:justify-start max-[900px]:gap-3",
              "max-[900px]:px-[22px] max-[900px]:pt-[max(96px,calc(env(safe-area-inset-top)+88px))] max-[900px]:pb-8",
              "max-[900px]:transition-[opacity,transform,visibility] max-[900px]:duration-[220ms] max-[900px]:ease-[var(--ease-out)]",
              menuOpen
                ? "max-[900px]:opacity-100 max-[900px]:translate-y-0 max-[900px]:pointer-events-auto max-[900px]:visible"
                : "max-[900px]:opacity-0 max-[900px]:-translate-y-2 max-[900px]:pointer-events-none max-[900px]:invisible",
              "min-[901px]:flex min-[901px]:gap-2"
            )}
          >
            <div
              className="appear appear--scale max-[900px]:w-full"
              style={{ "--d": "60ms" } as React.CSSProperties}
            >
              <Button
                ref={firstNavBtnRef}
                type="button"
                variant="liquidPill"
                size="nav"
                onClick={() => openPill("benefits")}
                className="nav-pill-shine max-[900px]:w-full max-[900px]:h-14 max-[900px]:text-[19px] max-[900px]:rounded-[10px]"
              >
                Benefits
              </Button>
            </div>

            <div
              className="appear appear--soft max-[900px]:w-full"
              style={{ "--d": "120ms" } as React.CSSProperties}
            >
              <Button
                type="button"
                variant="liquidPill"
                size="nav"
                onClick={() => openPill("guardrails")}
                className="nav-pill-shine max-[900px]:w-full max-[900px]:h-14 max-[900px]:text-[19px] max-[900px]:rounded-[10px]"
              >
                Guardrails & RAG
              </Button>
            </div>

            <div
              className="appear appear--scale max-[900px]:w-full"
              style={{ "--d": "180ms" } as React.CSSProperties}
            >
              <Button
                type="button"
                variant="liquidPill"
                size="nav"
                onClick={() => openPill("architecture")}
                className="nav-pill-shine max-[900px]:w-full max-[900px]:h-14 max-[900px]:text-[19px] max-[900px]:rounded-[10px]"
              >
                Architecture
              </Button>
            </div>

            <div
              className="appear appear--soft max-[900px]:w-full"
              style={{ "--d": "240ms" } as React.CSSProperties}
            >
              <Button
                type="button"
                variant="liquidPill"
                size="nav"
                onClick={() => openPill("pricing")}
                className="nav-pill-shine max-[900px]:w-full max-[900px]:h-14 max-[900px]:text-[19px] max-[900px]:rounded-[10px]"
              >
                Pricing
              </Button>
            </div>
          </nav>

          {/* Right: Auth Action & Mobile Burger */}
          <div className="flex items-center gap-3 justify-self-end z-50 min-h-[40px]">
            <span
              inert={menuOpen}
              className="appear appear--scale inline-block"
              style={{ "--d": "180ms" } as React.CSSProperties}
            >
              <Button asChild variant="solid" size="btn" className="btn-shine">
                <Link href={ctaHref}>{hasSession ? "Dashboard" : "Sign In"}</Link>
              </Button>
            </span>

            {/* Mobile Hamburger Button */}
            <button
              ref={menuToggleBtnRef}
              type="button"
              className="min-[901px]:hidden flex flex-col justify-center items-center w-[42px] h-[42px] rounded-[6px] border border-white/15 bg-[rgba(8,8,8,0.55)] hover:border-[rgba(255,255,255,0.32)] hover:bg-[rgba(255,255,255,0.05)] transition-colors duration-150 ease-[var(--ease-out)] active:scale-[0.97] cursor-pointer z-60"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-controls="site-nav"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
            >
              <span
                className={cn(
                  "block w-4 h-[1.5px] bg-white rounded-[1px] transition-transform duration-200 ease-[var(--ease-out)]",
                  menuOpen ? "translate-y-[6.5px] rotate-45" : ""
                )}
              />
              <span
                className={cn(
                  "block w-4 h-[1.5px] bg-white rounded-[1px] my-[5px] transition-opacity duration-150 ease-[var(--ease-out)]",
                  menuOpen ? "opacity-0" : "opacity-100"
                )}
              />
              <span
                className={cn(
                  "block w-4 h-[1.5px] bg-white rounded-[1px] transition-transform duration-200 ease-[var(--ease-out)]",
                  menuOpen ? "-translate-y-[6.5px] -rotate-45" : ""
                )}
              />
            </button>
          </div>
        </header>

        {/* Hero Section - Optically Centered in Mid Viewport */}
        <main
          id="top"
          inert={menuOpen}
          className="hero flex items-center justify-center min-h-0 px-6 max-[900px]:px-5 my-auto"
          style={{
            paddingTop: "16px",
            paddingBottom: "36px",
          }}
        >
          <div
            className="hero-copy relative z-10 flex flex-col items-center text-center w-full"
            style={{ maxWidth: "var(--copy-max)" }}
          >
            {/* Top Badge */}
            <div
              className="appear appear--pop inline-block"
              style={
                {
                  "--d": "60ms",
                  marginBottom: "20px",
                } as React.CSSProperties
              }
            >
              <Badge
                variant="liquidBadge"
                className="gap-2 px-[15px] py-[9px] text-[length:var(--badge)] cursor-default select-none shadow-[0_0_15px_rgba(0,0,0,0.5)]"
              >
                <svg
                  width="18"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="white"
                  className="badge-star w-[18px] h-[20px] shrink-0 drop-shadow-[0_0_3px_rgba(255,255,255,0.45)]"
                  aria-hidden="true"
                >
                  <path d="M12 2.6C12.55 2.6 12.88 3.15 13.08 4.7c.62 4.7 1.52 5.6 6.22 6.22 1.55.2 2.1.53 2.1 1.08s-.55.88-2.1 1.08c-4.7.62-5.6 1.52-6.22 6.22-.2 1.55-.53 2.1-1.08 2.1s-.88-.55-1.08-2.1c-.62-4.7-1.52-5.6-6.22-6.22C3.15 12.88 2.6 12.55 2.6 12s.55-.88 2.1-1.08c4.7-.62 5.6-1.52 6.22-6.22C11.12 3.15 11.45 2.6 12 2.6Z" />
                </svg>
                <span>Autonomous Guardrailed Support Architecture</span>
              </Badge>
            </div>

            {/* H1 Headline */}
            <h1
              className="font-medium tracking-[-0.045em] leading-[1.12] text-white flex flex-col items-center"
              style={{ fontSize: "var(--h1)" }}
            >
              <span className="headline-line block overflow-hidden px-[0.15em] py-[0.06em]">
                <span
                  className="appear appear--mask inline-block"
                  style={{ "--d": "120ms" } as React.CSSProperties}
                >
                  Deploy <em className="hero-serif-em">AI agents</em> grounded in
                </span>
              </span>
              <span className="headline-line block overflow-hidden px-[0.15em] py-[0.06em]">
                <span
                  className="appear appear--mask inline-block"
                  style={{ "--d": "180ms" } as React.CSSProperties}
                >
                  your docs with zero hallucinations.
                </span>
              </span>
            </h1>

            {/* Lede Subtitle */}
            <p
              className="lede appear appear--soft text-[#9a9a9a] leading-[1.55] tracking-[-0.015em] font-normal"
              style={
                {
                  "--d": "240ms",
                  maxWidth: "var(--lede-max)",
                  fontSize: "var(--lede)",
                  marginTop: "18px",
                } as React.CSSProperties
              }
            >
              Heyo couples Step 3 intent classification with real-time vector RAG
              and instantaneous PartyKit operator handoffs.
            </p>

            {/* Hero CTAs - Wrapped cleanly so button :active scale works post-entrance */}
            <div
              className="hero-actions flex flex-wrap max-[560px]:flex-col items-center justify-center gap-[12px] w-full min-h-[44px]"
              style={{ marginTop: "28px" }}
            >
              <div
                className="appear appear--btn max-[560px]:w-full"
                style={{ "--d": "300ms" } as React.CSSProperties}
              >
                <Button
                  asChild
                  variant="solid"
                  size="heroBtn"
                  className="btn-shine max-[560px]:w-full"
                >
                  <Link href={ctaHref}>
                    {hasSession ? "Go to Dashboard" : "Start for Free"}
                  </Link>
                </Button>
              </div>

              <div
                className="appear appear--side max-[560px]:w-full"
                style={{ "--d": "360ms" } as React.CSSProperties}
              >
                <Button
                  type="button"
                  variant="liquidGhost"
                  size="heroBtn"
                  onClick={() => setModalType("architecture")}
                  className="btn-shine max-[560px]:w-full"
                >
                  Explore Architecture
                </Button>
              </div>
            </div>
          </div>
        </main>

        {/* Stats Footer */}
        <footer
          inert={menuOpen}
          className="stats flex items-center justify-between gap-6 max-[900px]:flex-col max-[900px]:items-center text-[#d8d8d8]"
          style={{
            padding: "0 var(--stats-x) max(var(--stats-y), env(safe-area-inset-bottom))",
          }}
        >
          {/* Stat 1: Queries Answered */}
          <div
            className="stat appear appear--stat inline-flex items-center gap-[14px] text-[length:var(--stat-size)] tracking-[-0.015em] whitespace-nowrap max-[900px]:whitespace-normal select-none"
            style={{ "--d": "240ms" } as React.CSSProperties}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              className="w-5 h-5 shrink-0 text-[#e8e8e8]"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="rectGrad1" x1="3" y1="2" x2="14" y2="22">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#3a3a3a" stopOpacity="0.7" />
                </linearGradient>
                <linearGradient id="rectGrad2" x1="3" y1="2" x2="14" y2="22">
                  <stop offset="0%" stopColor="#3a3a3a" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.7" />
                </linearGradient>
              </defs>
              <rect
                x="3.4"
                y="2.6"
                width="7.2"
                height="18.8"
                rx="3.6"
                fill="url(#rectGrad1)"
              />
              <rect
                x="13.4"
                y="2.6"
                width="7.2"
                height="18.8"
                rx="3.6"
                fill="url(#rectGrad2)"
              />
              <rect
                x="9.2"
                y="10.9"
                width="5.6"
                height="2.2"
                rx="1.1"
                fill="#52525b"
              />
            </svg>
            <span>4.2M+ support queries answered</span>
          </div>

          {/* Stat 2: Reduction in Response Latency */}
          <div
            className="stat appear appear--stat inline-flex items-center gap-[14px] text-[length:var(--stat-size)] tracking-[-0.015em] whitespace-nowrap max-[900px]:whitespace-normal select-none"
            style={{ "--d": "300ms" } as React.CSSProperties}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              className="w-5 h-5 shrink-0 text-[#e8e8e8]"
              aria-hidden="true"
            >
              <rect
                x="2.4"
                y="2.4"
                width="19.2"
                height="19.2"
                rx="6.2"
                fill="#f4f4f5"
              />
              <path
                d="M12 7.1v7.4M8.15 12.35L12 16.2l3.85-3.85"
                stroke="#09090b"
                strokeWidth="1.85"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>92% reduction in first-response time</span>
          </div>

          {/* Stat 3: Cohesive Monochrome Team Medallion Stack */}
          <div
            className="stat appear appear--stat inline-flex items-center gap-[14px] text-[length:var(--stat-size)] tracking-[-0.015em] whitespace-nowrap max-[900px]:whitespace-normal select-none"
            style={{ "--d": "360ms" } as React.CSSProperties}
          >
            <svg
              width="38"
              height="21"
              viewBox="0 0 40 22"
              className="w-[38px] h-[21px] shrink-0"
              aria-hidden="true"
            >
              <circle
                cx="10.2"
                cy="11"
                r="8.8"
                fill="#18181b"
                stroke="#52525b"
                strokeWidth="1"
              />
              <circle cx="10.2" cy="9.2" r="2.2" fill="#a1a1aa" />
              <path
                d="M6.4 15.2c.8-1.9 2.3-2.7 3.8-2.7s3 .8 3.8 2.7"
                stroke="#a1a1aa"
                strokeWidth="1.4"
                strokeLinecap="round"
                fill="none"
              />

              <circle
                cx="20.2"
                cy="11"
                r="8.8"
                fill="#27272a"
                stroke="#09090b"
                strokeWidth="1.4"
              />
              <circle cx="20.2" cy="9.2" r="2.2" fill="#e4e4e7" />
              <path
                d="M16.4 15.2c.8-1.9 2.3-2.7 3.8-2.7s3 .8 3.8 2.7"
                stroke="#e4e4e7"
                strokeWidth="1.4"
                strokeLinecap="round"
                fill="none"
              />

              <circle
                cx="30.2"
                cy="11"
                r="8.8"
                fill="#f4f4f5"
                stroke="#09090b"
                strokeWidth="1.4"
              />
              <g transform="translate(24.2 5) scale(0.5) rotate(-30 12 12)" fill="#09090b">
                <circle cx="7.3" cy="3.2" r="1.45" />
                <rect x="5.5" y="4.7" width="3.6" height="14.6" rx="1.8" />
                <rect x="14.9" y="4.7" width="3.6" height="14.6" rx="1.8" />
                <circle cx="16.7" cy="20.8" r="1.45" />
              </g>
            </svg>
            <span>180+ support teams onboarded</span>
          </div>
        </footer>
      </div>

      {/* Interactive Feature & Architecture Modals — Scoped Dark Obsidian Liquid-Glass */}
      <Dialog open={modalType !== null} onOpenChange={(open) => !open && setModalType(null)}>
        <DialogContent className="dark max-w-xl bg-zinc-950/92 border-white/15 backdrop-blur-2xl p-6 sm:p-7 text-zinc-100 shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent"
            aria-hidden="true"
          />

          {modalType === "benefits" && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2 text-zinc-300 text-xs font-semibold uppercase tracking-wider mb-1">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>Deflection &amp; Conversion</span>
                </div>
                <DialogTitle className="text-xl sm:text-2xl font-medium tracking-tight text-white">
                  High-Impact Customer Support
                </DialogTitle>
                <DialogDescription className="text-xs sm:text-sm text-zinc-400 mt-1">
                  Automate tier-1 support with a grounded AI Agent and a seamless human Handoff path.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2.5 mt-4 text-xs sm:text-sm">
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white/[0.04] border border-white/10">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium text-zinc-100">&ge;55% AI Agent Deflection Rate:</span>
                    <p className="text-zinc-400 text-xs mt-0.5">
                      Grounds replies directly on your ingested Workspace Documents without hallucinations or token waste.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white/[0.04] border border-white/10">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium text-zinc-100">&lt;800ms First-Response Streaming:</span>
                    <p className="text-zinc-400 text-xs mt-0.5">
                      Sub-second time-to-first-token inference powered by Groq LPUs for a snappy Visitor experience.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white/[0.04] border border-white/10">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium text-zinc-100">Multi-Tab Conversation Sync:</span>
                    <p className="text-zinc-400 text-xs mt-0.5">
                      Visitors keep their Conversation synchronized across open tabs while Operators coordinate Handoffs in real time.
                    </p>
                  </div>
                </div>
              </div>
              <GuardrailStrip initialScenario="grounded" />
            </>
          )}

          {modalType === "guardrails" && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2 text-zinc-300 text-xs font-semibold uppercase tracking-wider mb-1">
                  <Cpu className="h-4 w-4 text-emerald-400" />
                  <span>Dual-Guardrail Pipeline</span>
                </div>
                <DialogTitle className="text-xl sm:text-2xl font-medium tracking-tight text-white">
                  Step 3 Intent Classifier Gate
                </DialogTitle>
                <DialogDescription className="text-xs sm:text-sm text-zinc-400 mt-1">
                  Stop prompt injection, off-topic queries, and jailbreaks before spending Document Chunk vector search tokens.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2.5 mt-4 text-xs sm:text-sm">
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/10">
                  <div className="flex items-center gap-2 font-medium text-zinc-100 mb-1">
                    <span className="h-2 w-2 rounded-full bg-zinc-200" />
                    <span>Turn 1&ndash;3 Intent Classifier</span>
                  </div>
                  <p className="text-zinc-400 text-xs leading-relaxed">
                    Evaluates the last 3 Conversation turns via Groq{" "}
                    <code className="text-zinc-200 font-mono">llama-3.1-8b-instant</code>. Declines irrelevant Visitor queries with &gt;98% precision before vector retrieval.
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/10">
                  <div className="flex items-center gap-2 font-medium text-zinc-100 mb-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    <span>Dual Confidence Handoff Trigger</span>
                  </div>
                  <p className="text-zinc-400 text-xs leading-relaxed">
                    Automatically transitions to{" "}
                    <code className="text-zinc-200 font-mono">WAITING_HUMAN</code> if top Document Chunk cosine similarity falls below 0.65 or if the AI Agent outputs{" "}
                    <code className="text-zinc-200 font-mono">[HANDOFF_REQUIRED]</code>.
                  </p>
                </div>
              </div>
              <GuardrailStrip initialScenario="handoff" />
            </>
          )}

          {modalType === "architecture" && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2 text-zinc-300 text-xs font-semibold uppercase tracking-wider mb-1">
                  <Layers className="h-4 w-4 text-emerald-400" />
                  <span>Engineering Stack</span>
                </div>
                <DialogTitle className="text-xl sm:text-2xl font-medium tracking-tight text-white">
                  Server-First Real-Time Pipeline
                </DialogTitle>
                <DialogDescription className="text-xs sm:text-sm text-zinc-400 mt-1">
                  Engineered with zero compromises on type-safety, latency, or Workspace isolation.
                </DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-4 text-xs">
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/10">
                  <span className="font-semibold text-zinc-100 block mb-0.5">
                    Next.js 15 + Turbopack
                  </span>
                  <span className="text-zinc-400">
                    App Router single authority for server-first persistence and typed oRPC procedures.
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/10">
                  <span className="font-semibold text-zinc-100 block mb-0.5">
                    Neon Postgres + pgvector 384d
                  </span>
                  <span className="text-zinc-400">
                    Serverless persistence with 384-dimensional Document Chunk embeddings via{" "}
                    <code className="text-zinc-200 font-mono">bge-small-en-v1.5</code>.
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/10">
                  <span className="font-semibold text-zinc-100 block mb-0.5">
                    Real-Time WebSockets (PartyKit)
                  </span>
                  <span className="text-zinc-400">
                    Edge WebSocket rooms for instant message broadcast, token streaming, and multi-tab sync.
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/10">
                  <span className="font-semibold text-zinc-100 block mb-0.5">
                    Groq LPU &amp; Neon Object Storage
                  </span>
                  <span className="text-zinc-400">
                    Groq LPU Intent Classifier + AI Agent synthesis paired with S3 presigned Document uploads.
                  </span>
                </div>
              </div>
              <GuardrailStrip initialScenario="grounded" />
            </>
          )}

          {modalType === "pricing" && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2 text-zinc-300 text-xs font-semibold uppercase tracking-wider mb-1">
                  <DollarSign className="h-4 w-4 text-emerald-400" />
                  <span>Transparent Model</span>
                </div>
                <DialogTitle className="text-xl sm:text-2xl font-medium tracking-tight text-white">
                  Built on Open Cloud Primitives
                </DialogTitle>
                <DialogDescription className="text-xs sm:text-sm text-zinc-400 mt-1">
                  No artificial paywalls or inflated token markups.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2.5 mt-4 text-xs sm:text-sm">
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/10 flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium text-zinc-100">Free-Tier 384d Embeddings:</span>
                    <p className="text-zinc-400 text-xs mt-0.5">
                      Document Chunk indexing and similarity search run on 384d models without recurring vector SaaS fees.
                    </p>
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-white/[0.04] border border-white/10 flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium text-zinc-100">Zero Off-Topic Token Burn:</span>
                    <p className="text-zinc-400 text-xs mt-0.5">
                      The Step 3 Intent Classifier cuts off spam and abusive Visitor inputs before running synthesis prompts.
                    </p>
                  </div>
                </div>
              </div>
              <GuardrailStrip initialScenario="declined" />
            </>
          )}

          <div className="mt-4 pt-3 border-t border-white/10 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setModalType(null)}
              className="text-xs border-white/15 bg-white/[0.04] text-zinc-200 hover:bg-white/10 hover:text-white"
            >
              Close
            </Button>
            <Button
              asChild
              variant="solid"
              size="sm"
              className="btn-shine text-xs gap-1.5"
              onClick={() => setModalType(null)}
            >
              <Link href={ctaHref}>
                <span>{hasSession ? "Open Dashboard" : "Get Started"}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
