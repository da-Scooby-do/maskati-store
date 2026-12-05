"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { Loading } from "@/components/loading";
import { EASE, Reveal, WordsReveal } from "@/components/motion";
import { OrderTimeline } from "@/components/order-timeline";
import { EgyptPhoneInput } from "@/components/pickers";
import { usePageTitle, useShop } from "@/components/shop-provider";
import { egyptNational } from "@/lib/countries";
import { trackUrl } from "@/lib/shop";
import { db } from "@/lib/supabase";

interface Tracked {
  order_number: number; created_at: string; status: string; total: number; deposit: number; payment_method: string;
  payment_status: string | null; bosta_tracking_number: string | null;
  items: { name: string; quantity: number }[]; history: { status: string; created_at: string }[];
}

// "Track your order": the order number and the phone on the order are enough; no account needed
function Track() {
  const { t, lang, num, money, store } = useShop();
  const params = useSearchParams();
  usePageTitle(t("track_title"));
  const [number, setNumber] = useState(params.get("n") || "");
  const [phone, setPhone] = useState(() => egyptNational(store.get<Record<string, string>>("mk_customer", {}).phone || ""));
  const [order, setOrder] = useState<Tracked | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const find = async (e: FormEvent) => {
    e.preventDefault();
    const n = Number(number.replace(/[^\d]/g, ""));
    if (!n || phone.replace(/\D/g, "").length < 10) { setMsg(t("track_fill")); return; }
    setBusy(true); setMsg("");
    const { data, error } = await db.rpc("track_order", { p_number: n, p_phone: "+20" + phone });
    setBusy(false);
    if (error) { setMsg(t("err_generic")); setOrder(null); return; }
    if (!data) { setMsg(t("track_not_found")); setOrder(null); return; }
    setOrder(data as Tracked);
  };

  const name = (s: string) => (lang === "ar" ? s.split(" / ")[0] : s.split(" / ").pop());
  return (
    <div className="wrap" style={{ maxWidth: 560, paddingBlock: 64 }}>
      <WordsReveal className="display-lg mb-2" text={t("track_title")} />
      <Reveal><p className="muted" style={{ margin: "0 0 24px" }}>{t("track_text")}</p></Reveal>
      <form className="form-grid" noValidate onSubmit={find}>
        <div className="field"><label htmlFor="t-number">{t("order_number")}</label>
          <input className="input" dir="ltr" id="t-number" inputMode="numeric" onChange={(e) => setNumber(e.target.value)} placeholder="1234" value={number} /></div>
        <div className="field"><label htmlFor="t-phone">{t("phone")}</label>
          <EgyptPhoneInput id="t-phone" label="Egypt +20" onChange={(v) => setPhone(egyptNational(v))} value={phone} /></div>
        <button className="btn btn-primary btn-block" disabled={busy} type="submit">{busy ? t("loading") : t("track_button")}</button>
        {msg ? <p aria-live="polite" className="body-sm" style={{ margin: 0, color: "var(--danger)" }}>{msg}</p> : null}
      </form>
      {order ? (
        <motion.div animate={{ opacity: 1, y: 0 }} className="review" initial={{ opacity: 0, y: 16 }} style={{ marginTop: 32 }} transition={{ duration: 0.5, ease: EASE }}>
          <div className="sum-row"><strong>#{num(order.order_number)}</strong><span className="body-sm muted">{new Date(order.created_at).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "long", year: "numeric" })}</span></div>
          <OrderTimeline o={{ status: order.status, order_status_history: order.history }} />
          <div className="body-sm">{order.items.map((i) => `${name(i.name)} × ${num(i.quantity)}`).join("، ")}</div>
          {order.bosta_tracking_number ? <div className="body-sm">{t("tracking")}: <a dir="ltr" href={trackUrl(order.bosta_tracking_number)} rel="noopener" target="_blank">{order.bosta_tracking_number}</a></div> : null}
          <div className="sum-row"><span>{t("total")}</span><strong>{money(order.total)}</strong></div>
        </motion.div>
      ) : null}
      <p className="body-sm muted" style={{ marginTop: 32 }}>{t("track_have_account")} <Link href="/account">{t("sign_in")}</Link></p>
    </div>
  );
}

export default function TrackPage() {
  return <Suspense fallback={<Loading />}><Track /></Suspense>;
}
