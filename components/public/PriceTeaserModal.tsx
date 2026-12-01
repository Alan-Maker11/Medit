"use client";

import { useEffect, useState } from "react";
import { waLink } from "@/lib/whatsapp";

interface PriceTeaserModalProps {
  /** e.g. "from $100" */
  priceLine: string;
  title: string;
  body: string;
  ctaMessage: string;
  /** Delay in ms before the popup auto-opens. */
  delayMs?: number;
}

/**
 * Small auto-opening popup that surfaces the headline price for a service
 * page and offers a one-tap WhatsApp message pre-filled with that price, so
 * ad traffic sees the number immediately instead of scrolling to the table.
 */
export default function PriceTeaserModal({ priceLine, title, body, ctaMessage, delayMs = 1200 }: PriceTeaserModalProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setOpen(true), delayMs);
    return () => clearTimeout(t);
  }, [delayMs]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-4 sm:items-center"
      onClick={() => setOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#0d1421]"
      >
        <button
          onClick={() => setOpen(false)}
          aria-label="Close"
          className="absolute right-3 top-3 rounded-full p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
        >
          ✕
        </button>

        <span className="font-body inline-block rounded-full bg-medit-teal/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-medit-teal-2 dark:text-medit-teal">
          {title}
        </span>
        <p className="font-display mt-3 text-3xl font-bold text-medit-fg dark:text-white">{priceLine}</p>
        <p className="font-body mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{body}</p>

        <a
          href={waLink(ctaMessage)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setOpen(false)}
          className="mt-5 block w-full rounded-full bg-medit-teal px-6 py-3 text-center text-base font-bold text-medit-navy no-underline transition-transform duration-150 hover:scale-[1.02] hover:bg-medit-teal-2"
        >
          💬 Book on WhatsApp
        </a>
        <button
          onClick={() => setOpen(false)}
          className="font-body mt-3 w-full text-center text-xs font-semibold text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
        >
          Maybe later
        </button>
      </div>
    </div>
  );
}
