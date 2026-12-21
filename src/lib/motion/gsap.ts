"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

let scrollTriggerRegistered = false;

/**
 * Shared calm, high-craft SaaS motion presets.
 * Only GPU-composited properties (transform, opacity) should be animated.
 */
export const MOTION_PRESETS = {
  duration: {
    fast: 0.35,
    normal: 0.5,
    slow: 0.65,
  },
  ease: {
    out: "power3.out",
    soft: "power2.out",
  },
  distance: {
    sm: 12,
    md: 18,
  },
  stagger: 0.06,
} as const;

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
export const NO_PREFERENCE_QUERY = "(prefers-reduced-motion: no-preference)";

/**
 * Registers ScrollTrigger once on the client. Safe to call in SSR paths (no-op).
 */
export function ensureScrollTriggerRegistered(): typeof ScrollTrigger | null {
  if (typeof window === "undefined") return null;
  if (!scrollTriggerRegistered) {
    gsap.registerPlugin(ScrollTrigger);
    scrollTriggerRegistered = true;
  }
  return ScrollTrigger;
}

/**
 * Returns true if the user currently prefers reduced motion.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export { gsap, ScrollTrigger };
