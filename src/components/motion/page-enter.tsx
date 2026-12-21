"use client";

import React, { useEffect, useRef } from "react";
import { MOTION_PRESETS, NO_PREFERENCE_QUERY, gsap } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

interface PageEnterProps extends React.HTMLAttributes<HTMLDivElement> {
  y?: number;
  duration?: number;
  delay?: number;
}

/**
 * Lightweight above-the-fold entrance wrapper (no ScrollTrigger).
 * Never hides content in SSR HTML or under prefers-reduced-motion.
 */
export function PageEnter({
  children,
  className,
  y = MOTION_PRESETS.distance.sm,
  duration = MOTION_PRESETS.duration.fast,
  delay = 0,
  ...props
}: PageEnterProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const mm = gsap.matchMedia();
    mm.add(NO_PREFERENCE_QUERY, () => {
      const ctx = gsap.context(() => {
        gsap.fromTo(
          el,
          { opacity: 0.92, y },
          {
            opacity: 1,
            y: 0,
            duration,
            delay,
            ease: MOTION_PRESETS.ease.soft,
            clearProps: "transform,opacity",
          }
        );
      }, el);

      return () => ctx.revert();
    });

    return () => mm.revert();
  }, [y, duration, delay]);

  return (
    <div ref={ref} className={cn(className)} {...props}>
      {children}
    </div>
  );
}
