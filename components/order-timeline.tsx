"use client";

import { Check } from "lucide-react";
import { motion } from "motion/react";
import { EASE } from "@/components/motion";
import { useShop } from "@/components/shop-provider";
import { STATUS_STEPS } from "@/lib/shop";

export function OrderTimeline({ o }: { o: { status: string; order_status_history: { status: string; created_at: string }[] } }) {
  const { t, lang } = useShop();
  const terminal = ["cancelled", "returned"].includes(o.status);
  const idx = (s: string) => STATUS_STEPS.indexOf(s as (typeof STATUS_STEPS)[number]);
  const reached = (s: string) => o.order_status_history.some((h) => h.status === s) || idx(o.status) >= idx(s);
  const when = (s: string) => {
    const h = o.order_status_history.filter((x) => x.status === s).pop();
    return h ? new Date(h.created_at).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short" }) : "";
  };
  const steps: string[] = terminal ? [...STATUS_STEPS.filter(reached), o.status] : [...STATUS_STEPS];
  return (
    <ol className="timeline">
      {steps.map((s, i) => {
        const done = reached(s) || s === o.status;
        const stop = s === "cancelled" || s === "returned";
        return (
          <motion.li animate={{ opacity: 1, x: 0 }} className={`${done ? "done" : ""} ${stop ? "stop" : ""}`} initial={{ opacity: 0, x: 10 }} key={s} transition={{ delay: 0.15 * i, duration: 0.5, ease: EASE }}>
            <motion.span animate={{ scale: 1 }} className="dot" initial={{ scale: done ? 0.4 : 1 }} transition={{ delay: 0.15 * i + 0.2, type: "spring", stiffness: 400, damping: 15 }}>
              {done ? <Check className="size-3.5" strokeWidth={2} /> : null}
            </motion.span>
            <span>{t("status_" + s)}</span><span className="body-sm muted">{when(s)}</span>
          </motion.li>
        );
      })}
    </ol>
  );
}
