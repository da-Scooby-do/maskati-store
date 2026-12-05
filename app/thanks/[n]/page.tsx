"use client";

import { motion } from "motion/react";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import SlideTextButton from "@/components/kokonutui/slide-text-button";
import { LineLeaves } from "@/components/home";
import { EASE, Reveal, WordsReveal } from "@/components/motion";
import { usePageTitle, useShop } from "@/components/shop-provider";

export default function ThanksPage() {
  const { n } = useParams<{ n: string }>();
  const { t, lang, num, money, data, store, waLink } = useShop();
  usePageTitle(t("thanks_title"));
  type Last = {
    order_number?: number; total?: number; subtotal?: number; discount?: number; shipping_fee?: number; deposit?: number; payment_method?: string;
    customer_name?: string; phone?: string; whatsapp?: string; governorate?: string; district?: string; address?: string; landmark?: string; notes?: string;
    items?: { name: string; qty: number; total: number }[];
  };
  const last = store.get<Last>("mk_last_order", {});
  const mine = String(last.order_number) === String(n);
  const deposit = mine ? Number(last.deposit || 0) : 0;
  const prepaid = mine && last.payment_method === "instapay";
  // InstaPay pays everything now; a cash order with a deposit pays the delivery fee now and the rest on delivery
  const payFirst = prepaid || deposit > 0;
  const payNow = prepaid ? Number(last.total || 0) : deposit;
  const instapay = data.settings.contact?.instapay;
  const payLink = instapay && /^https?:\/\//i.test(instapay) ? instapay : "";
  // the InstaPay account to transfer to (Dashboard → Contact)
  const ipNumber: string = data.settings.contact?.instapay_number || "";
  const ipName: string = data.settings.contact?.instapay_name || "";
  const ipLines = [ipNumber ? `${lang === "ar" ? "رقم إنستا باي" : "InstaPay number"}: ${ipNumber}` : "", ipName ? `${lang === "ar" ? "باسم" : "Name"}: ${ipName}` : ""].filter(Boolean).join("\n");

  // the full order in the WhatsApp message: number, customer, address, products and amounts
  const ar = lang === "ar";
  const details = mine ? [
    `${ar ? "رقم الطلب" : "Order number"}: #${n}`,
    last.customer_name ? `${ar ? "الاسم" : "Name"}: ${last.customer_name}` : "",
    last.phone ? `${ar ? "الموبايل" : "Mobile"}: ${last.phone}` : "",
    last.whatsapp && last.whatsapp !== last.phone ? `${ar ? "واتساب" : "WhatsApp"}: ${last.whatsapp}` : "",
    last.governorate || last.address ? `${ar ? "العنوان" : "Address"}: ${[last.governorate, last.district, last.address].filter(Boolean).join(" - ")}` : "",
    last.landmark ? `${ar ? "علامة مميزة" : "Landmark"}: ${last.landmark}` : "",
    last.items?.length ? `${ar ? "المنتجات" : "Products"}:\n${last.items.map((i) => `• ${i.name} × ${i.qty} = ${money(i.total)}`).join("\n")}` : "",
    Number(last.discount) ? `${ar ? "الخصم" : "Discount"}: − ${money(last.discount)}` : "",
    last.shipping_fee != null ? `${ar ? "التوصيل" : "Delivery"}: ${money(last.shipping_fee)}` : "",
    `${ar ? "الإجمالي" : "Total"}: ${money(last.total)}`,
    payFirst ? `${ar ? "المطلوب تحويله الآن بإنستاباي" : "To pay now by InstaPay"}: ${money(payNow)}` : "",
    deposit > 0 ? `${ar ? "الباقي كاش عند الاستلام" : "Rest in cash on delivery"}: ${money(Number(last.total || 0) - deposit)}` : "",
    payFirst ? "" : `${ar ? "الدفع" : "Payment"}: ${ar ? "كاش عند الاستلام" : "cash on delivery"}`,
    last.notes ? `${ar ? "ملاحظات" : "Notes"}: ${last.notes}` : "",
  ].filter(Boolean).join("\n") : "";
  const text = !mine
    ? ar ? `أهلًا ماسكاتي، بخصوص طلب رقم ${n}.` : `Hello Maskati, about order ${n}.`
    : payFirst
      ? `${ar ? "لتأكيد الطلب، يُرجى تحويل المبلغ الموضّح عبر إنستا باي، ثم إرسال صورة إشعار التحويل." : "To confirm the order, please transfer the amount shown by InstaPay, then send a photo of the transfer notification."}\n\n${details}${ipLines ? `\n\n${ipLines}` : ""}${instapay ? `\n\n${ar ? "لينك الدفع" : "Payment link"}: ${instapay}` : ""}`
      : `${ar ? "أهلًا ماسكاتي، عملت طلب جديد:" : "Hello Maskati, I placed a new order:"}\n\n${details}`;
  const wa = waLink(text);

  // InstaPay or a deposit: take the customer to WhatsApp straight away, once. Same tab, so no pop-up blocker can stop it.
  useEffect(() => {
    if (!payFirst || !wa) return;
    try { if (sessionStorage.getItem("mk_wa_" + n)) return; sessionStorage.setItem("mk_wa_" + n, "1"); } catch {}
    const id = setTimeout(() => window.location.assign(wa), 600);
    return () => clearTimeout(id);
  }, [payFirst, wa, n]);

  return (
    <div className="wrap thanks relative">
      <motion.div animate={{ scale: 1, rotate: 0, opacity: 1 }} initial={{ scale: 0.4, rotate: -30, opacity: 0 }} transition={{ type: "spring", stiffness: 180, damping: 14 }}>
        <img alt="" height={69} src="/assets/maskati-mark.png" width={72} />
      </motion.div>
      <LineLeaves className="pointer-events-none absolute -z-10 w-64 text-olive opacity-30" delay={0.3} />
      <WordsReveal className="display-lg" delay={0.2} text={t("thanks_title")} />
      <Reveal delay={0.5}><p className="lede">{t("thanks_text", "#" + num(n))}</p></Reveal>
      {mine ? (
        <Reveal delay={0.7}>
          {payFirst ? (
            <div className="ship-note">
              {prepaid ? t("instapay_next", money(last.total)) : t("deposit_next", money(deposit), money(Number(last.total || 0) - deposit))}
              {payLink ? <><br /><a className="btn btn-primary btn-sm" href={payLink} rel="noopener" style={{ marginTop: 10 }} target="_blank">{t("pay_now_instapay")}</a></>
                : instapay ? <><br /><strong dir="ltr">{instapay}</strong></> : null}
              {ipNumber ? <><br />{t("instapay_number")}: <strong dir="ltr">{ipNumber}</strong>{ipName ? <> · {t("instapay_name")}: <strong>{ipName}</strong></> : null}</> : null}
            </div>
          ) : <p className="title">{t("pay_on_delivery", money(last.total))}</p>}
        </Reveal>
      ) : null}
      <motion.div animate={{ opacity: 1, y: 0 }} className="hero-actions" initial={{ opacity: 0, y: 16 }} style={{ justifyContent: "center" }} transition={{ delay: 0.9, duration: 0.7, ease: EASE }}>
        {wa ? <SlideTextButton className="h-12 rounded-full bg-action px-8 text-on-action hover:bg-action-hover" href={wa} hoverText={t("whatsapp")} rel="noopener" target="_blank" text={payFirst ? t("send_on_whatsapp") : t("thanks_wa")} /> : null}
        <SlideTextButton className="h-12 rounded-full border-line-strong px-8 text-ink hover:bg-tint" href="/account" hoverText={t("follow_order")} text={t("my_orders")} variant="ghost" />
      </motion.div>
      <Reveal delay={1}><a className="body-sm muted" href={`/track?n=${n}`}>{t("track_order")}</a></Reveal>
    </div>
  );
}
