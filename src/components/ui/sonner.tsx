"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { Toaster as SonnerToaster, type ToasterProps } from "sonner";

export function Toaster({ ...props }: ToasterProps) {
  const { theme = "system" } = useTheme();
  const resolvedTheme: ToasterProps["theme"] =
    theme === "light" || theme === "dark" || theme === "system"
      ? theme
      : "system";

  return (
    <SonnerToaster
      theme={resolvedTheme}
      toastOptions={{
        className: "font-sans",
      }}
      {...props}
    />
  );
}
