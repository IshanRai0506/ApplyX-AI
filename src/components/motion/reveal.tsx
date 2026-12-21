"use client";

import React, { useEffect, useRef } from "react";
import {
  MOTION_PRESETS,
  NO_PREFERENCE_QUERY,
  ensureScrollTriggerRegistered,
  gsap,
} from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

interface RevealProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Vertical offset in pixels before settling into place. */
  y?: number;
  /** Optional delay in seconds. */
  delay?: number;
  /** Duration in seconds. */
  duration?: number;
  /** Viewport trigger threshold for ScrollTrigger. */
  start?: string;
}

/**
 * Progressive-enhancement scroll reveal.
 * Renders fully visible in SSR/no-JS HTML and skips animation under prefers-reduced-motion.
 */
export function Reveal({
  children,
  className,
  y = MOTION_PRESETS.distance.md,
  delay = 0,
  duration = MOTION_PRESETS.duration.normal,
  start = "top 88%",
  ...props
}: RevealProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    ensureScrollTriggerRegistered();

    const mm = gsap.matchMedia();
    mm.add(NO_PREFERENCE_QUERY, () => {
      const ctx = gsap.context(() => {
        gsap.from(el, {
          opacity: 0,
          y,
          duration,
          delay,
          ease: MOTION_PRESETS.ease.out,
          clearProps: "transform,opacity",
          immediateRender: false,
          scrollTrigger: {
            trigger: el,
            start,
            once: true,
          },
        });
      }, el);

      return () => ctx.revert();
    });

    return () => mm.revert();
  }, [y, delay, duration, start]);

  return (
    <div ref={containerRef} className={cn(className)} {...props}>
      {children}
    </div>
  );
}

interface StaggerGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  /** CSS selector matching direct/descendant items to stagger inside the group. */
  itemSelector?: string;
  /** Vertical offset in pixels for each item. */
  y?: number;
  /** Stagger delay between items in seconds. */
  stagger?: number;
  /** Duration in seconds per item. */
  duration?: number;
  /** Viewport trigger threshold for ScrollTrigger. */
  start?: string;
}

/**
 * Progressive-enhancement staggered entrance for card grids and step lists.
 * Uses scoped gsap.context() + gsap.matchMedia() with automatic cleanup.
 */
export function StaggerGroup({
  children,
  className,
  itemSelector = "[data-motion-item]",
  y = MOTION_PRESETS.distance.sm,
  stagger = MOTION_PRESETS.stagger,
  duration = MOTION_PRESETS.duration.fast,
  start = "top 88%",
  ...props
}: StaggerGroupProps) {
  const groupRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = groupRef.current;
    if (!el) return;

    ensureScrollTriggerRegistered();

    const mm = gsap.matchMedia();
    mm.add(NO_PREFERENCE_QUERY, () => {
      const ctx = gsap.context(() => {
        const items = el.querySelectorAll(itemSelector);
        if (items.length === 0) return;

        gsap.from(items, {
          opacity: 0,
          y,
          duration,
          stagger,
          ease: MOTION_PRESETS.ease.out,
          clearProps: "transform,opacity",
          immediateRender: false,
          scrollTrigger: {
            trigger: el,
            start,
            once: true,
          },
        });
      }, el);

      return () => ctx.revert();
    });

    return () => mm.revert();
  }, [itemSelector, y, stagger, duration, start]);

  return (
    <div ref={groupRef} className={cn(className)} {...props}>
      {children}
    </div>
  );
}
