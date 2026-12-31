"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "@/lib/auth/client";
import {
  Home,
  Inbox,
  Radio,
  ExternalLink,
  ChevronDown,
  LogOut,
  PanelLeftClose,
  PanelLeft,
  User,
  BookOpen,
  Building2,
  Pencil,
  Menu,
  X,
} from "lucide-react";
import { EditProfileModal } from "@/components/dashboard/EditProfileModal";
import {
  DashboardProvider,
  useDashboard,
} from "@/components/dashboard/DashboardContext";
import type {
  DashboardSession,
  DashboardWorkspace,
} from "@/app/dashboard/_lib/get-workspace";
import { ModeToggle } from "@/components/mode-toggle";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { orpc } from "@/lib/orpc";
import { toast } from "sonner";

export type NavTab = "home" | "inbox" | "knowledge";

interface DashboardShellProps {
  children?: React.ReactNode;
  initialSession?: DashboardSession | null;
  initialWorkspace?: DashboardWorkspace | null;
  initialWaitingCount?: number;
}

const SIDEBAR_STORAGE_KEY = "heyo_sidebar_collapsed";
const PROFILE_STORAGE_KEY = "heyo_operator_profile";
const MAX_LOCALSTORAGE_AVATAR_LEN = 100_000;

const EMPTY_WORKSPACE: DashboardWorkspace = {
  id: "",
  name: "My Workspace",
  widgetSettings: null,
};

interface NavItemConfig {
  id: NavTab;
  href: string;
  label: string;
  badge?: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: "home",
    href: "/dashboard",
    label: "Overview & Widget",
    badge: "Config",
    icon: Home,
  },
  {
    id: "inbox",
    href: "/dashboard/inbox",
    label: "Inbox",
    icon: Inbox,
  },
  {
    id: "knowledge",
    href: "/dashboard/knowledge",
    label: "Knowledge Base",
    badge: "Docs",
    icon: BookOpen,
  },
];

function resolveActiveTab(pathname: string | null): NavTab {
  if (!pathname) return "home";
  if (pathname.startsWith("/dashboard/inbox")) return "inbox";
  if (pathname.startsWith("/dashboard/knowledge")) return "knowledge";
  return "home";
}

function getHeaderTitle(activeTab: NavTab): string {
  switch (activeTab) {
    case "inbox":
      return "Live Conversation Inbox";
    case "knowledge":
      return "Knowledge Base & Document Ingestion";
    default:
      return "Overview & Widget Configuration";
  }
}

interface SidebarContentProps {
  collapsed: boolean;
  isMobileDrawer?: boolean;
  activeTab: NavTab;
  workspaceId: string;
  workspaceName: string;
  waitingCount: number;
  isSocketConnected: boolean;
  userName: string;
  userEmail: string;
  userAvatar: string | null;
  userInitials: string;
  isLoggingOut: boolean;
  onToggleCollapse?: (collapsed: boolean) => void;
  onCloseMobileDrawer?: () => void;
  closeButtonRef?: React.RefObject<HTMLButtonElement | null>;
  onOpenRenameWorkspace: () => void;
  onOpenEditProfile: () => void;
  onSignOut: () => void;
}

function SidebarContent({
  collapsed,
  isMobileDrawer = false,
  activeTab,
  workspaceId,
  workspaceName,
  waitingCount,
  isSocketConnected,
  userName,
  userEmail,
  userAvatar,
  userInitials,
  isLoggingOut,
  onToggleCollapse,
  onCloseMobileDrawer,
  closeButtonRef,
  onOpenRenameWorkspace,
  onOpenEditProfile,
  onSignOut,
}: SidebarContentProps) {
  const activeIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((item) => item.id === activeTab)
  );

  return (
    <>
      {/* Workspace Brand / Header */}
      <div
        className={cn(
          "h-16 flex items-center border-b border-border shrink-0",
          collapsed ? "justify-center px-2" : "justify-between px-4"
        )}
      >
        <Link
          href="/"
          className={cn(
            "flex items-center gap-2.5 group overflow-hidden",
            collapsed && "justify-center"
          )}
          title="Heyo.ai"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-transform duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:scale-105">
            <svg
              className="w-4.5 h-4.5 shrink-0 fill-current"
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

          {!collapsed && (
            <div className="flex flex-col min-w-0">
              <span className="font-bold text-sm tracking-tight text-foreground group-hover:text-foreground/80 transition-colors truncate">
                Heyo<span className="font-normal text-muted-foreground">.ai</span>
              </span>
              <span className="text-[10px] text-muted-foreground tracking-wider uppercase font-mono truncate">
                Workspace
              </span>
            </div>
          )}
        </Link>

        {isMobileDrawer ? (
          <Button
            ref={closeButtonRef}
            variant="ghost"
            size="icon"
            onClick={onCloseMobileDrawer}
            className="h-8 w-8 text-muted-foreground hover:text-foreground cursor-pointer focus-visible:ring-2"
            aria-label="Close navigation drawer"
          >
            <X className="h-4 w-4" />
          </Button>
        ) : (
          !collapsed &&
          onToggleCollapse && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onToggleCollapse(true)}
              className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )
        )}
      </div>

      {/* Collapsed expand trigger */}
      {!isMobileDrawer && collapsed && onToggleCollapse && (
        <div className="pt-2 px-2 flex justify-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onToggleCollapse(false)}
            className="h-8 w-8 text-muted-foreground hover:text-foreground cursor-pointer"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Workspace Name Pill */}
      {!collapsed && (
        <div className="p-3 border-b border-border/60">
          <div className="group flex items-center justify-between p-2 rounded-xl bg-muted/40 hover:bg-muted/70 transition-colors duration-150 border border-border/50">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 text-primary">
                <Building2 className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex flex-col">
                <span className="text-xs font-semibold text-foreground truncate">
                  {workspaceName}
                </span>
                <span className="text-[10px] text-muted-foreground font-mono truncate">
                  {workspaceId ? `${workspaceId.slice(0, 10)}...` : "Active"}
                </span>
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={onOpenRenameWorkspace}
              className="h-6 w-6 text-muted-foreground hover:text-foreground cursor-pointer opacity-70 group-hover:opacity-100 transition-opacity duration-150"
              title="Rename Workspace"
              aria-label="Rename Workspace"
            >
              <Pencil className="h-3 w-3" />
            </Button>
          </div>
        </div>
      )}

      {/* Navigation Items with GPU sliding active-pill indicator */}
      <nav aria-label="Dashboard Navigation" className="flex-1 p-3 overflow-y-auto">
        <div className="relative flex flex-col gap-1">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-10 rounded-xl bg-primary shadow-sm transition-transform duration-[220ms] [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
            style={{ transform: `translateY(calc(${activeIndex} * 2.75rem))` }}
          />

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const isInbox = item.id === "inbox";

            if (collapsed) {
              return (
                <Tooltip key={item.id}>
                  <TooltipTrigger asChild>
                    <Link
                      href={item.href}
                      onClick={onCloseMobileDrawer}
                      aria-label={item.label}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "relative z-10 w-full h-10 rounded-xl flex items-center justify-center transition-[color,background-color,transform] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98]",
                        isActive
                          ? "text-primary-foreground font-semibold"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/70"
                      )}
                    >
                      <Icon className="h-5 w-5" />
                      {isInbox && waitingCount > 0 && (
                        <span
                          className="absolute top-2 right-2 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-card"
                          aria-label={`${waitingCount} Conversations waiting for Handoff`}
                        />
                      )}
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    {item.label}
                    {isInbox && waitingCount > 0 ? ` (${waitingCount} waiting)` : ""}
                  </TooltipContent>
                </Tooltip>
              );
            }

            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={onCloseMobileDrawer}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative z-10 w-full h-10 flex items-center justify-between px-3 rounded-xl text-xs font-medium active:scale-[0.98] transition-[color,background-color,transform] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)]",
                  isActive
                    ? "text-primary-foreground font-semibold"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/70"
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </div>

                {isInbox ? (
                  waitingCount > 0 ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-amber-950 font-mono tabular-nums shrink-0">
                      {waitingCount} waiting
                    </span>
                  ) : (
                    <span
                      className={cn(
                        "text-[10px] font-mono tabular-nums shrink-0",
                        isActive ? "text-primary-foreground/80" : "text-muted-foreground"
                      )}
                    >
                      0
                    </span>
                  )
                ) : item.badge ? (
                  <span
                    className={cn(
                      "text-[10px] font-mono shrink-0",
                      isActive ? "text-primary-foreground/80" : "text-muted-foreground"
                    )}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* PartyKit Edge Synced Indicator */}
      {!collapsed ? (
        <div className="mx-3 mb-3 p-3 rounded-xl bg-card border border-border/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
              <Radio
                className={cn(
                  "h-3 w-3",
                  isSocketConnected ? "text-emerald-500" : "text-amber-500"
                )}
              />
              PartyKit Edge
            </span>
            <span
              className={cn(
                "text-[10px] font-semibold font-mono",
                isSocketConnected
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-muted-foreground"
              )}
            >
              {isSocketConnected ? "Synced" : "Connecting"}
            </span>
          </div>
          <div className="text-[10px] text-muted-foreground font-mono truncate">
            {workspaceId ? "Edge WebSockets Active" : "Waiting for Workspace"}
          </div>
        </div>
      ) : (
        <div className="flex justify-center mb-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <div
                className={cn(
                  "h-2 w-2 rounded-full",
                  isSocketConnected ? "bg-emerald-500" : "bg-amber-500"
                )}
              />
            </TooltipTrigger>
            <TooltipContent side="right">
              {isSocketConnected ? "PartyKit Edge Synced" : "PartyKit Edge Connecting"}
            </TooltipContent>
          </Tooltip>
        </div>
      )}

      {/* Operator Profile Dropdown (Bottom pinned) */}
      <div className="p-3 border-t border-border/60">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                "w-full flex items-center gap-3 p-2 rounded-xl hover:bg-muted/60 transition-colors duration-150 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                collapsed && "justify-center p-1"
              )}
            >
              <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-primary-foreground font-bold text-xs shadow-xs overflow-hidden">
                {userAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={userAvatar}
                    alt={userName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{userInitials}</span>
                )}
                <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-emerald-500 border-2 border-background" />
              </div>

              {!collapsed && (
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="text-xs font-semibold text-foreground truncate">
                    {userName}
                  </span>
                  <span className="text-[10px] text-muted-foreground truncate">
                    {userEmail}
                  </span>
                </div>
              )}

              {!collapsed && (
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              )}
            </button>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-56" side="top">
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col space-y-1">
                <p className="text-xs font-medium leading-none text-foreground">
                  {userName}
                </p>
                <p className="text-[11px] leading-none text-muted-foreground truncate">
                  {userEmail}
                </p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onOpenEditProfile}
              className="cursor-pointer flex items-center gap-2 px-2 py-1.5 text-xs text-foreground hover:bg-muted focus:bg-muted rounded-lg"
            >
              <User className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Edit Profile</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onSignOut}
              disabled={isLoggingOut}
              className="cursor-pointer flex items-center gap-2 px-2 py-1.5 text-xs text-destructive hover:bg-destructive/10 focus:text-destructive rounded-lg"
            >
              <LogOut className="h-3.5 w-3.5 text-destructive" />
              <span>{isLoggingOut ? "Signing out..." : "Sign Out"}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}

interface DashboardShellInnerProps {
  children?: React.ReactNode;
  initialSession?: DashboardSession | null;
}

function DashboardShellInner({
  children,
  initialSession,
}: DashboardShellInnerProps) {
  const pathname = usePathname();
  const { data: clientSession, isPending } = useSession();
  const session = clientSession || initialSession;

  const {
    workspace,
    workspaceId,
    workspaceName,
    setWorkspace,
    updateWorkspaceName,
    waitingCount,
    isSocketConnected,
  } = useDashboard();

  const activeTab = resolveActiveTab(pathname);

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isRenameWorkspaceOpen, setIsRenameWorkspaceOpen] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState(workspaceName);
  const [isRenaming, setIsRenaming] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [profileOverride, setProfileOverride] = useState<{
    name?: string;
    avatarUrl?: string | null;
  }>({});

  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileDrawerCloseRef = useRef<HTMLButtonElement>(null);
  const prevMobileMenuOpenRef = useRef(false);
  const skipMobileFocusRestoreRef = useRef(false);

  // Move focus into mobile drawer when opened and restore to trigger when closed
  useEffect(() => {
    const wasOpen = prevMobileMenuOpenRef.current;
    prevMobileMenuOpenRef.current = isMobileMenuOpen;

    if (isMobileMenuOpen) {
      skipMobileFocusRestoreRef.current = false;
      const raf = requestAnimationFrame(() => {
        mobileDrawerCloseRef.current?.focus();
      });
      return () => cancelAnimationFrame(raf);
    }

    if (wasOpen) {
      const shouldSkip = skipMobileFocusRestoreRef.current;
      skipMobileFocusRestoreRef.current = false;
      if (!shouldSkip && typeof window !== "undefined" && window.innerWidth < 768) {
        const raf = requestAnimationFrame(() => {
          mobileMenuButtonRef.current?.focus();
        });
        return () => cancelAnimationFrame(raf);
      }
    }
  }, [isMobileMenuOpen]);

  // Auto-close mobile drawer on route navigation
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  // Close mobile drawer on Escape key
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobileMenuOpen]);

  // Close mobile drawer if viewport expands past md breakpoint
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 768) {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Hydrate desktop collapse preference and lightweight operator profile override
  useEffect(() => {
    try {
      const storedCollapsed = localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (storedCollapsed !== null) {
        setIsCollapsed(storedCollapsed === "true");
      }

      const storedProfile = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (storedProfile) {
        const parsed = JSON.parse(storedProfile) as {
          name?: string;
          avatarUrl?: string | null;
        };
        if (parsed && typeof parsed === "object") {
          setProfileOverride(parsed);
        }
      }
    } catch {
      // Ignore storage access failures in restricted environments
    }
  }, []);

  const handleToggleCollapse = useCallback((collapsed: boolean) => {
    setIsCollapsed(collapsed);
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
    } catch {
      // Ignore
    }
  }, []);

  const handleSaveProfile = useCallback(
    (updated: { name: string; avatarUrl?: string | null }) => {
      setProfileOverride(updated);
      try {
        const avatarToStore =
          updated.avatarUrl &&
          updated.avatarUrl.startsWith("data:") &&
          updated.avatarUrl.length > MAX_LOCALSTORAGE_AVATAR_LEN
            ? undefined
            : updated.avatarUrl;

        const payload =
          avatarToStore === undefined
            ? { name: updated.name }
            : { name: updated.name, avatarUrl: avatarToStore };

        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(payload));
        toast.success("Operator profile updated");
      } catch {
        toast.success("Profile updated for this session");
      }
    },
    []
  );

  // Redirect to login if session is lost
  useEffect(() => {
    if (!isPending && !clientSession && !initialSession) {
      window.location.href = "/login";
    }
  }, [clientSession, isPending, initialSession]);

  const handleSignOut = async () => {
    setIsLoggingOut(true);
    try {
      localStorage.removeItem(PROFILE_STORAGE_KEY);
      await signOut();
    } catch (err) {
      console.error("Sign out error:", err);
    } finally {
      setIsLoggingOut(false);
      window.location.href = "/login";
    }
  };

  const handleSaveWorkspaceName = async () => {
    const trimmed = newWorkspaceName.trim();
    if (!trimmed) return;
    setIsRenaming(true);
    try {
      const updated = await orpc.workspace.createOrUpdateWorkspace({
        name: trimmed,
        workspaceId: workspaceId || undefined,
      });
      if (updated?.name) {
        updateWorkspaceName(updated.name);
        if (updated.widgetSettings?.brandTitle && workspace.widgetSettings) {
          setWorkspace((prev) => ({
            ...prev,
            name: updated.name,
            widgetSettings: prev.widgetSettings
              ? {
                  ...prev.widgetSettings,
                  brandTitle: updated.widgetSettings?.brandTitle ?? prev.widgetSettings.brandTitle,
                }
              : null,
          }));
        }
      }
      toast.success("Workspace updated");
      setIsRenameWorkspaceOpen(false);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to save Workspace";
      console.error("Failed to rename Workspace:", err);
      toast.error(message);
    } finally {
      setIsRenaming(false);
    }
  };

  const user = session?.user;
  const userName = profileOverride.name || user?.name || "Operator";
  const userAvatar = profileOverride.avatarUrl ?? user?.image ?? null;
  const userEmail = user?.email || "operator@heyo.ai";
  const userInitials = userName
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={250}>
      <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground font-sans antialiased selection:bg-primary/20 selection:text-foreground">
        {/* Background subtle grain */}
        <div
          className="grain dark:opacity-[0.035] opacity-[0.015]"
          aria-hidden="true"
        />

        {/* Mobile Drawer Backdrop */}
        <div
          onClick={() => setIsMobileMenuOpen(false)}
          className={cn(
            "fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] md:hidden transition-opacity duration-200 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
            isMobileMenuOpen
              ? "opacity-100 pointer-events-auto"
              : "opacity-0 pointer-events-none"
          )}
          aria-hidden="true"
        />

        {/* Mobile Slide-Over Sidebar Drawer (< md) */}
        <aside
          id="mobile-dashboard-drawer"
          aria-label="Mobile Navigation Drawer"
          aria-hidden={!isMobileMenuOpen}
          inert={!isMobileMenuOpen}
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-border bg-card/95 backdrop-blur-xl shadow-2xl select-none md:hidden transition-transform duration-[260ms] [transition-timing-function:cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
            isMobileMenuOpen
              ? "translate-x-0"
              : "-translate-x-full pointer-events-none"
          )}
        >
          <SidebarContent
            collapsed={false}
            isMobileDrawer
            activeTab={activeTab}
            workspaceId={workspaceId}
            workspaceName={workspaceName}
            waitingCount={waitingCount}
            isSocketConnected={isSocketConnected}
            userName={userName}
            userEmail={userEmail}
            userAvatar={userAvatar}
            userInitials={userInitials || "OP"}
            isLoggingOut={isLoggingOut}
            closeButtonRef={mobileDrawerCloseRef}
            onCloseMobileDrawer={() => setIsMobileMenuOpen(false)}
            onOpenRenameWorkspace={() => {
              skipMobileFocusRestoreRef.current = true;
              setIsMobileMenuOpen(false);
              setNewWorkspaceName(workspaceName);
              setIsRenameWorkspaceOpen(true);
            }}
            onOpenEditProfile={() => {
              skipMobileFocusRestoreRef.current = true;
              setIsMobileMenuOpen(false);
              setIsEditProfileOpen(true);
            }}
            onSignOut={handleSignOut}
          />
        </aside>

        {/* Desktop Left Sidebar Navigation (md+) */}
        <aside
          aria-label="Sidebar Navigation"
          inert={isMobileMenuOpen}
          className={cn(
            "hidden md:flex flex-col shrink-0 border-r border-border bg-card/85 backdrop-blur-xl z-20 select-none transition-[width] duration-200 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
            isCollapsed ? "w-[68px]" : "w-64"
          )}
        >
          <SidebarContent
            collapsed={isCollapsed}
            activeTab={activeTab}
            workspaceId={workspaceId}
            workspaceName={workspaceName}
            waitingCount={waitingCount}
            isSocketConnected={isSocketConnected}
            userName={userName}
            userEmail={userEmail}
            userAvatar={userAvatar}
            userInitials={userInitials || "OP"}
            isLoggingOut={isLoggingOut}
            onToggleCollapse={handleToggleCollapse}
            onOpenRenameWorkspace={() => {
              setNewWorkspaceName(workspaceName);
              setIsRenameWorkspaceOpen(true);
            }}
            onOpenEditProfile={() => setIsEditProfileOpen(true)}
            onSignOut={handleSignOut}
          />
        </aside>

        {/* Main Work Area */}
        <div
          inert={isMobileMenuOpen}
          className="flex-1 min-w-0 flex flex-col overflow-hidden bg-background z-10"
        >
          {/* Top App Bar */}
          <header className="h-16 flex items-center justify-between gap-3 px-4 sm:px-6 border-b border-border bg-background/80 backdrop-blur-md shrink-0">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <Button
                ref={mobileMenuButtonRef}
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setIsMobileMenuOpen(true)}
                className="md:hidden h-8 w-8 shrink-0 cursor-pointer focus-visible:ring-2"
                aria-label="Open navigation menu"
                aria-controls="mobile-dashboard-drawer"
                aria-expanded={isMobileMenuOpen}
              >
                <Menu className="h-4 w-4" />
              </Button>

              <h1 className="text-sm font-bold text-foreground truncate min-w-0">
                {getHeaderTitle(activeTab)}
              </h1>

              <span className="hidden sm:inline-flex shrink-0 rounded-full bg-muted border border-border px-2.5 py-0.5 text-[11px] text-muted-foreground font-mono">
                v1.0-live
              </span>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <ModeToggle />
              <Link
                href="/"
                target="_blank"
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors bg-muted/60 border border-border px-2.5 sm:px-3 py-1.5 rounded-lg"
                title="View Landing"
              >
                <span className="hidden sm:inline">View Landing</span>
                <ExternalLink className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
              </Link>
            </div>
          </header>

          {/* App Router Route Content */}
          <main className="flex-1 overflow-hidden relative">{children}</main>
        </div>
      </div>

      <Dialog open={isRenameWorkspaceOpen} onOpenChange={setIsRenameWorkspaceOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-primary" />
              <span>Rename Workspace</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Update the name of your Workspace.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="rename-ws" className="text-xs">
                Workspace Name
              </Label>
              <Input
                id="rename-ws"
                value={newWorkspaceName}
                onChange={(e) => setNewWorkspaceName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newWorkspaceName.trim() && !isRenaming) {
                    e.preventDefault();
                    void handleSaveWorkspaceName();
                  }
                }}
                placeholder="e.g. Acme Corp, Apex Cloud"
                className="h-9 text-xs"
                autoFocus
              />
            </div>
          </div>
          <DialogFooter className="flex sm:justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsRenameWorkspaceOpen(false)}
              className="text-xs cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isRenaming || !newWorkspaceName.trim()}
              onClick={handleSaveWorkspaceName}
              className="text-xs cursor-pointer"
            >
              {isRenaming ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <EditProfileModal
        open={isEditProfileOpen}
        onOpenChange={setIsEditProfileOpen}
        initialName={userName}
        initialEmail={userEmail}
        initialAvatar={userAvatar}
        onSave={handleSaveProfile}
      />
    </TooltipProvider>
  );
}

export function DashboardShell({
  children,
  initialSession,
  initialWorkspace,
  initialWaitingCount = 0,
}: DashboardShellProps) {
  return (
    <DashboardProvider
      initialWorkspace={initialWorkspace || EMPTY_WORKSPACE}
      initialWaitingCount={initialWaitingCount}
    >
      <DashboardShellInner initialSession={initialSession}>
        {children}
      </DashboardShellInner>
    </DashboardProvider>
  );
}
