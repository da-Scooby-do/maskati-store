"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { AuthScreen } from "@/components/auth-form";
import { ContinuousTabs } from "@/components/continuous-tabs";
import SlideTextButton from "@/components/kokonutui/slide-text-button";
import { Loading } from "@/components/loading";
import { EASE, Reveal, Stagger, StaggerItem, WordsReveal } from "@/components/motion";
import { EgyptPhoneInput, SearchSelect, WhatsAppInput } from "@/components/pickers";
import { usePageTitle, useShop } from "@/components/shop-provider";
import { egyptNational, isEgyptMobile, joinInternational, splitInternational } from "@/lib/countries";
import { OrderTimeline as Timeline } from "@/components/order-timeline";
import { trackUrl } from "@/lib/shop";
import { db } from "@/lib/supabase";

interface OrderRow {
  id: string; order_number: number; created_at: string; status: string; total: number; payment_method: string; bosta_tracking_number: string | null;
  order_items: { name: string; quantity: number; product_id: string | null; bundle_id: string | null }[];
  order_status_history: { status: string; created_at: string }[];
}

function Orders() {
  const { t, lang, money, num, stockOf, addToCart, openDrawer, toast } = useShop();
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  useEffect(() => {
    db.from("orders")
      .select("id,order_number,created_at,status,total,payment_method,bosta_tracking_number,order_items(name,quantity,product_id,bundle_id),order_status_history(status,created_at)")
      .order("created_at", { ascending: false })
      .then(({ data }) => setOrders((data as OrderRow[]) || []));
  }, []);
  if (!orders) return <p className="muted">{t("loading")}</p>;
  if (!orders.length) return <p className="empty">{t("no_orders")} <Link href="/shop">{t("shop_now")}</Link></p>;
  const again = (o: OrderRow) => {
    let added = 0;
    for (const i of o.order_items) {
      const type = i.bundle_id ? "bundle" : "product";
      const id = i.bundle_id || i.product_id;
      if (id && stockOf(type, id) > 0) { addToCart(type, id, i.quantity); added++; }
    }
    if (added) openDrawer(); else toast(t("out_of_stock"));
  };
  return (
    <Stagger className="grid gap-4">
      {orders.map((o) => (
        <StaggerItem key={o.id}>
          <div className="review">
            <div className="sum-row"><strong>#{num(o.order_number)}</strong><span className="body-sm muted">{new Date(o.created_at).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "long", year: "numeric" })}</span></div>
            <Timeline o={o} />
            <div className="body-sm">{o.order_items.map((i) => `${lang === "ar" ? i.name.split(" / ")[0] : i.name.split(" / ").pop()} × ${num(i.quantity)}`).join("، ")}</div>
            {o.bosta_tracking_number ? <div className="body-sm">{t("tracking")}: <a dir="ltr" href={trackUrl(o.bosta_tracking_number)} rel="noopener" target="_blank">{o.bosta_tracking_number}</a></div> : null}
            <div className="sum-row"><span>{t("total")}</span><strong>{money(o.total)}</strong></div>
            <div><motion.button className="btn btn-secondary" onClick={() => again(o)} type="button" whileTap={{ scale: 0.97 }}>{t("order_again")}</motion.button></div>
          </div>
        </StaggerItem>
      ))}
    </Stagger>
  );
}

const ADDRESS_PARTS = ["street", "area", "building", "apartment", "landmark"] as const;

function Details() {
  const { t, L, lang, data, profile, session, refreshProfile } = useShop();
  const [msg, setMsg] = useState("");
  const p = profile;
  // the same fields as checkout: Egyptian mobile behind a fixed +20, WhatsApp from any country, a searchable governorate
  const [phone, setPhone] = useState(egyptNational(p?.phone || ""));
  const startWa = splitInternational(p?.whatsapp);
  const [waIso, setWaIso] = useState(startWa.iso);
  const [wa, setWa] = useState(startWa.number);
  const [zone, setZone] = useState(String(p?.shipping_zone_id || ""));
  const [bad, setBad] = useState<Record<string, boolean>>({});
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value.trim() || null;
    const waFull = joinInternational(waIso, wa);
    // the address: all five parts, or none at all
    const parts = Object.fromEntries(ADDRESS_PARTS.map((k) => [k, v(`p-${k}`) || ""])) as Record<(typeof ADDRESS_PARTS)[number], string>;
    const filled = ADDRESS_PARTS.filter((k) => parts[k]);
    const missing = filled.length ? ADDRESS_PARTS.find((k) => !parts[k]) : undefined;
    const errs: Record<string, boolean> = { phone: !!phone && !isEgyptMobile(phone), wa: !!wa && !waFull.valid, ...(missing ? { [missing]: true } : {}) };
    setBad(errs);
    if (errs.phone || errs.wa || missing) {
      setMsg(errs.phone ? t("err_phone") : errs.wa ? t("err_whatsapp") : t("err_invalid_" + missing));
      if (missing) (f.elements.namedItem(`p-${missing}`) as HTMLInputElement)?.focus();
      return;
    }
    const line = filled.length ? [[parts.street, `عمارة ${parts.building}`, `شقة ${parts.apartment}`, parts.area].join("، "), parts.landmark].join(" — ") : null;
    const { error } = await db.from("profiles").update({
      full_name: v("p-name"), phone: phone ? `+20${phone}` : null, whatsapp: wa ? waFull.e164 : null,
      shipping_zone_id: Number(zone) || null, address: line, address_parts: filled.length ? parts : null,
    }).eq("id", session!.user.id);
    setMsg(error ? t("err_generic") : t("details_saved"));
    if (!error) refreshProfile();
  };
  return (
    <form className="summary" noValidate onSubmit={onSubmit} style={{ maxWidth: 560 }}>
      <h2 className="title">{t("my_details")}</h2>
      <div className="field"><label htmlFor="p-name">{t("full_name")}</label><input autoComplete="name" className="input" defaultValue={p?.full_name || ""} id="p-name" name="p-name" /></div>
      <div className="field"><label htmlFor="p-phone">{t("phone")}</label>
        <EgyptPhoneInput id="p-phone" invalid={bad.phone} label="Egypt +20" onChange={(x) => setPhone(egyptNational(x))} value={phone} />
        <span className="body-sm muted">{t("phone_hint")}</span></div>
      <div className="field"><label htmlFor="p-whatsapp">{t("whatsapp_number")}</label>
        <WhatsAppInput
          id="p-whatsapp" invalid={bad.wa} iso={waIso} labels={{ country: t("country"), search: t("search_country"), empty: t("no_matches") }} lang={lang}
          number={wa} onIso={(iso) => { setWaIso(iso); if (iso === "EG") setWa((n) => egyptNational(n)); }}
          onNumber={(n) => setWa(waIso === "EG" ? egyptNational(n) : n.replace(/[^\d٠-٩ ]/g, ""))}
        />
        <span className="body-sm muted">{t("whatsapp_hint")}</span></div>
      <div className="field"><label htmlFor="p-zone">{t("governorate")}</label>
        <SearchSelect
          emptyText={t("no_matches")} id="p-zone" onChange={setZone}
          options={data.zones.map((z) => ({ value: String(z.id), label: L(z, "name"), keywords: `${z.name_ar} ${z.name_en}` }))}
          placeholder={t("choose")} searchPlaceholder={t("search_gov")} title={t("governorate")} value={zone}
        /></div>
      {ADDRESS_PARTS.map((k) => (
        <div className="field" key={k}><label htmlFor={`p-${k}`}>{t("addr_" + k)}</label>
          <input aria-invalid={bad[k] || undefined} className="input" defaultValue={p?.address_parts?.[k] || ""} id={`p-${k}`} name={`p-${k}`} placeholder={t(`addr_${k}_ph`)} /></div>
      ))}
      <button className="btn btn-primary" type="submit">{t("save")}</button>
      <AnimatePresence>{msg ? <motion.p animate={{ opacity: 1 }} className="body-sm muted" exit={{ opacity: 0 }} initial={{ opacity: 0 }} style={{ margin: 0 }}>{msg}</motion.p> : null}</AnimatePresence>
    </form>
  );
}

function Password() {
  const { t } = useShop();
  const [msg, setMsg] = useState("");
  return (
    <form className="summary" onSubmit={async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      const { error } = await db.auth.updateUser({ password: (f.elements.namedItem("pw") as HTMLInputElement).value });
      setMsg(error ? error.message : t("password_changed"));
      if (!error) f.reset();
    }} style={{ maxWidth: 480 }}>
      <h2 className="title">{t("change_password")}</h2>
      <div className="field"><label htmlFor="pw-new">{t("new_password")}</label><input autoComplete="new-password" className="input" dir="ltr" id="pw-new" minLength={8} name="pw" required type="password" /></div>
      <button className="btn btn-secondary" type="submit">{t("change_password")}</button>
      <p aria-live="polite" className="body-sm muted" style={{ margin: 0 }}>{msg}</p>
    </form>
  );
}

// a guest (ordered without an account) adds an email and password, keeping her orders on the same account
function SaveAccount() {
  const { t } = useShop();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="summary" onSubmit={async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      const email = (f.elements.namedItem("se") as HTMLInputElement).value.trim();
      const password = (f.elements.namedItem("sp") as HTMLInputElement).value;
      setBusy(true);
      const { error } = await db.auth.updateUser({ email, password });
      setBusy(false);
      setMsg(error ? (/already|registered|exists/i.test(error.message) ? t("save_account_taken") : error.message) : t("save_account_done", email));
    }} style={{ maxWidth: 480 }}>
      <h2 className="title">{t("save_account")}</h2>
      <p className="body-sm muted" style={{ margin: 0 }}>{t("save_account_why")}</p>
      <div className="field"><label htmlFor="se">{t("email")}</label><input autoComplete="email" className="input" dir="ltr" id="se" name="se" required type="email" /></div>
      <div className="field"><label htmlFor="sp">{t("new_password")}</label><input autoComplete="new-password" className="input" dir="ltr" id="sp" minLength={8} name="sp" required type="password" /></div>
      <button className="btn btn-primary" disabled={busy} type="submit">{t("save_account")}</button>
      <p aria-live="polite" className="body-sm muted" style={{ margin: 0 }}>{msg}</p>
    </form>
  );
}

function Account() {
  const { t, loaded, session, profile, isOwner, recovering, setRecovering, toast } = useShop();
  const router = useRouter();
  const params = useSearchParams();
  const tab = params.get("tab") || "orders";
  usePageTitle(t("account"));
  if (!loaded) return <Loading />;

  if (recovering) {
    return (
      <div className="wrap" style={{ maxWidth: 480, paddingBlock: 64 }}>
        <WordsReveal className="display-lg mb-6" text={t("new_password")} />
        <form className="form-grid" onSubmit={async (e) => {
          e.preventDefault();
          const { error } = await db.auth.updateUser({ password: (e.currentTarget.elements.namedItem("np") as HTMLInputElement).value });
          if (error) { toast(error.message); return; }
          setRecovering(false); toast(t("password_changed"));
        }}>
          <div className="field"><label htmlFor="np">{t("new_password")}</label><input autoComplete="new-password" className="input" dir="ltr" id="np" minLength={8} name="np" required type="password" /></div>
          <button className="btn btn-primary btn-block" type="submit">{t("save")}</button>
        </form>
      </div>
    );
  }

  if (!session) {
    return <AuthScreen initial={params.get("mode") === "create" ? "create" : "signin"} />;
  }

  const first = profile?.full_name?.split(" ")[0];
  const guest = !!session.user.is_anonymous;
  return (
    <div className="wrap" style={{ paddingBlock: "48px 64px" }}>
      <div className="section-head">
        <div className="flex items-center gap-5">
          <motion.div animate={{ scale: 1, opacity: 1 }} className="size-20 overflow-hidden rounded-full bg-tint ring-2 ring-mint" initial={{ scale: 0.6, opacity: 0 }} transition={{ type: "spring", stiffness: 220, damping: 16 }}>
            <img alt="" className="size-full object-contain p-3" src="/assets/maskati-mark.png" />
          </motion.div>
          <div>
            <span className="eyebrow">{t("account")}</span>
            <WordsReveal as="h1" className="display-lg" text={`${t("hello")}${first ? " " + first : ""}`} />
            <p className="muted" style={{ margin: "8px 0 0" }}>{guest ? t("guest_label") : session.user.email}</p>
          </div>
        </div>
        <div className="hero-actions">
          {isOwner ? <SlideTextButton className="h-11 rounded-full bg-action px-6 text-on-action hover:bg-action-hover" href="/admin" hoverText={t("open_dashboard")} text={t("dashboard")} /> : null}
          <button className="btn btn-secondary" onClick={async () => {
            // a guest who signs out can't get back in: her orders stay findable only with "Track your order"
            if (guest && !window.confirm(t("guest_sign_out_warn"))) return;
            await db.auth.signOut(); router.push("/");
          }} type="button">{t("sign_out")}</button>
        </div>
      </div>
      {guest ? (
        <Reveal className="mb-6">
          <div className="ship-note" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
            <span>{t("guest_account_note")}</span>
            <button className="btn btn-secondary btn-sm" onClick={() => router.replace("/account?tab=save", { scroll: false })} type="button">{t("save_account")}</button>
          </div>
        </Reveal>
      ) : null}
      <Reveal className="mb-8">
        <ContinuousTabs
          activeId={tab} layoutId="account-tabs"
          onChange={(id) => router.replace(id === "orders" ? "/account" : `/account?tab=${id}`, { scroll: false })}
          tabs={[{ id: "orders", label: t("my_orders") }, { id: "details", label: t("my_details") }, guest ? { id: "save", label: t("save_account") } : { id: "password", label: t("change_password") }]}
        />
      </Reveal>
      <AnimatePresence mode="wait">
        <motion.div animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -12, filter: "blur(4px)" }} initial={{ opacity: 0, y: 16, filter: "blur(4px)" }} key={tab} transition={{ duration: 0.45, ease: EASE }}>
          {tab === "details" ? <Details /> : tab === "password" && !guest ? <Password /> : tab === "save" && guest ? <SaveAccount /> : <Orders />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export default function AccountPage() {
  return <Suspense fallback={<Loading />}><Account /></Suspense>;
}
