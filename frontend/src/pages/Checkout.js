import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  createCheckoutSession,
  createBankTransferOrder,
  logApiError,
  formatApiError,
} from "@/services/api";
import { useLanguage } from "@/contexts/LanguageContext";
import { useCart } from "@/contexts/CartContext";
import { motion } from "framer-motion";
import { Loader, CreditCard, Landmark } from "lucide-react";
import { useSiteConfig } from "@/contexts/SiteConfigContext";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const CONTACT_EMAIL = "hello@weloveloveletters.com";
const SHIPPING_NOTE =
  "Envio gratuito para a Europa em compras acima de 50€. Abaixo de 50€: Portugal 8€, resto da Europa 15€. Compras fora da Europa, contactar hello@weloveloveletters.com.";
const SHIPPING_NOTE_PREFIX =
  "Envio gratuito para a Europa em compras acima de 50€. Abaixo de 50€: Portugal 8€, resto da Europa 15€. Compras fora da Europa, contactar ";
const FREE_SHIPPING_THRESHOLD = 50;
const PORTUGAL_SHIPPING_COST = 8;
const EUROPE_SHIPPING_COST = 15;
const OUTSIDE_EUROPE_CODE = "OUTSIDE_EUROPE";

const SHIPPING_COUNTRIES = [
  { code: "PT", label: "Portugal" },
  { code: "AD", label: "Andorra" },
  { code: "AT", label: "Áustria" },
  { code: "BE", label: "Bélgica" },
  { code: "BG", label: "Bulgária" },
  { code: "CH", label: "Suíça" },
  { code: "CY", label: "Chipre" },
  { code: "CZ", label: "Chéquia" },
  { code: "DE", label: "Alemanha" },
  { code: "DK", label: "Dinamarca" },
  { code: "EE", label: "Estónia" },
  { code: "ES", label: "Espanha" },
  { code: "FI", label: "Finlândia" },
  { code: "FR", label: "França" },
  { code: "GB", label: "Reino Unido" },
  { code: "GR", label: "Grécia" },
  { code: "HR", label: "Croácia" },
  { code: "HU", label: "Hungria" },
  { code: "IE", label: "Irlanda" },
  { code: "IS", label: "Islândia" },
  { code: "IT", label: "Itália" },
  { code: "LI", label: "Liechtenstein" },
  { code: "LT", label: "Lituânia" },
  { code: "LU", label: "Luxemburgo" },
  { code: "LV", label: "Letónia" },
  { code: "MC", label: "Mónaco" },
  { code: "MT", label: "Malta" },
  { code: "NL", label: "Países Baixos" },
  { code: "NO", label: "Noruega" },
  { code: "PL", label: "Polónia" },
  { code: "RO", label: "Roménia" },
  { code: "SE", label: "Suécia" },
  { code: "SI", label: "Eslovénia" },
  { code: "SK", label: "Eslováquia" },
  { code: "SM", label: "São Marino" },
  { code: "VA", label: "Vaticano" },
];

const getShippingEstimate = (subtotal, countryCode) => {
  if (countryCode === OUTSIDE_EUROPE_CODE) {
    return { supported: false, cost: 0 };
  }

  if (subtotal >= FREE_SHIPPING_THRESHOLD) {
    return { supported: true, cost: 0 };
  }

  return {
    supported: true,
    cost: countryCode === "PT" ? PORTUGAL_SHIPPING_COST : EUROPE_SHIPPING_COST,
  };
};

const Checkout = () => {
  const { t } = useLanguage();
  const { config } = useSiteConfig();
  const freeThreshold = Number(config?.free_shipping_threshold ?? FREE_SHIPPING_THRESHOLD);
  const ptShipping = Number(config?.portugal_shipping_cost ?? PORTUGAL_SHIPPING_COST);
  const euShipping = Number(config?.europe_shipping_cost ?? EUROPE_SHIPPING_COST);
  const { items, getTotal } = useCart();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("stripe"); // stripe | bank_transfer
  const submittingRef = useRef(false);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    address_line1: "",
    address_line2: "",
    postal_code: "",
    city: "",
    shipping_country: "PT",
    phone: "",
  });

  const subtotal = getTotal();
  const selectedCountry = useMemo(
    () =>
      SHIPPING_COUNTRIES.find(
        (country) => country.code === formData.shipping_country,
      ) ||
      (formData.shipping_country === OUTSIDE_EUROPE_CODE
        ? {
            code: OUTSIDE_EUROPE_CODE,
            label: t("Fora da Europa", "Outside Europe"),
          }
        : SHIPPING_COUNTRIES[0]),
    [formData.shipping_country, t],
  );
const shippingEstimate = useMemo(() => {
    if (formData.shipping_country === OUTSIDE_EUROPE_CODE) {
      return { supported: false, cost: 0 };
    }
    if (subtotal >= freeThreshold) {
      return { supported: true, cost: 0 };
    }
    return {
      supported: true,
      cost: formData.shipping_country === "PT" ? ptShipping : euShipping,
    };
  }, [subtotal, formData.shipping_country, freeThreshold, ptShipping, euShipping]
);

  const shippingCost = shippingEstimate.cost;
  const totalWithShipping = subtotal + shippingCost;
  const isCheckoutBlocked = !shippingEstimate.supported;

const redirectingRef = useRef(false);

  useEffect(() => {
    const reset = () => {
      submittingRef.current = false;
      setLoading(false);
    };
    const onPageShow = (event) => {
      if (event.persisted) reset();
    };
    window.addEventListener("pageshow", onPageShow);
    reset();
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    if (items.length === 0 && !redirectingRef.current) {
      navigate("/cart");
    }
  }, [items.length, navigate]);

  if (items.length === 0) {
    return null;
  }
  
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (submittingRef.current || loading) return;
    submittingRef.current = true;
    setError("");

    if (isCheckoutBlocked) {
      setError(
        t(
          "Para compras fora da Europa, contacte-nos por email antes de finalizar.",
          "For purchases outside Europe, please contact us by email before checkout.",
        ),
      );
      submittingRef.current = false;
      return;
    }

    try {
      setLoading(true);

      const checkoutItems = items.map((item) => ({
        product_id: item.product_id,
        quantity: item.quantity,
        selected_options: item.variant || {},
      }));

      const commonPayload = {
        items: checkoutItems,
        customer_email: formData.email,
        customer_name: formData.name,
        phone: formData.phone,
        customer_phone: formData.phone,
        shipping_country: formData.shipping_country,
        shippingCountry: formData.shipping_country,
        shipping_address: {
          line1: formData.address_line1,
          line2: formData.address_line2,
          postal_code: formData.postal_code,
          city: formData.city,
          country: formData.shipping_country,
          phone: formData.phone,
        },
      };

     if (paymentMethod === "bank_transfer") {
        const res = await createBankTransferOrder(commonPayload);
        try {
          sessionStorage.setItem(
            `ll-bank-transfer-${res.order_id}`,
            JSON.stringify(res),
          );
        } catch {
          /* ignore storage errors */
        }
        redirectingRef.current = true;
        navigate(
          `/success?order_id=${encodeURIComponent(res.order_id)}&token=${encodeURIComponent(res.proof_token)}`,
          { state: { bankTransferData: res } },
        );
        return;
      }

      const originUrl = window.location.origin;
      const checkoutData = await createCheckoutSession({
        ...commonPayload,
        success_url: `${originUrl}/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${originUrl}/checkout`,
      });

      if (checkoutData?.email_error || checkoutData?.email_sent === false) {
        logApiError({
          method: "POST",
          url: `${API}/checkout/session`,
          data: checkoutData,
          error: new Error(
            "Checkout created, but backend reported an email delivery problem",
          ),
        });
      }

      const redirectUrl = checkoutData?.url || checkoutData?.checkout_url;
      if (redirectUrl) {
        window.location.href = redirectUrl;
        return;
      }

      throw new Error("Checkout response missing redirect URL");
    } catch (err) {
      if (process.env.NODE_ENV !== "production") {
        console.error("Error creating checkout session:", err);
      }
      setError(
        formatApiError(
          err,
          t(
            "Erro ao processar pagamento. Tente novamente.",
            "Error processing payment. Please try again.",
          ),
        ),
      );
      submittingRef.current = false;
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen pt-24 md:pt-32" data-testid="checkout-page">
      <div className="border-b border-border py-6 md:py-10 px-4 md:px-8 lg:px-12">
        <h1 className="font-syne font-extrabold text-3xl md:text-5xl tracking-tight uppercase">
          {t("Finalizar compra", "Checkout")}
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-px bg-border border-t border-border">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6 }}
          className="bg-background p-6 md:p-12"
        >
          <h2 className="font-courier font-bold text-xl uppercase tracking-tight mb-8">
            {t("Contacto e morada de envio", "Contact and shipping address")}
          </h2>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className="font-courier font-bold text-xs uppercase tracking-wider block mb-2">
                {t("Nome completo", "Full name")}
              </label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
                className="w-full px-0 py-3 bg-transparent border-0 border-b border-input focus:border-accent focus:outline-none font-mono transition-colors"
                disabled={loading}
                data-testid="checkout-name"
              />
            </div>

            <div>
              <label className="font-courier font-bold text-xs uppercase tracking-wider block mb-2">
                Email
              </label>
              <input
                type="email"
                required
                value={formData.email}
                onChange={(e) =>
                  setFormData({ ...formData, email: e.target.value })
                }
                className="w-full px-0 py-3 bg-transparent border-0 border-b border-input focus:border-accent focus:outline-none font-mono transition-colors"
                disabled={loading}
                data-testid="checkout-email"
              />
            </div>

            <div className="pt-4 border-t border-border">
              <h3 className="font-courier font-bold text-sm uppercase tracking-tight mb-4">
                {t("Morada de envio", "Shipping address")}
              </h3>
              <p className="text-sm text-muted-foreground mb-4 font-serif">
                {t(
                  SHIPPING_NOTE_PREFIX,
                  "Free shipping to Europe on purchases over €50. Under €50: Portugal €8, rest of Europe €15. Purchases outside Europe, contact ",
                )}
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="text-accent underline"
                >
                  {CONTACT_EMAIL}
                </a>
                .
              </p>
              <div className="space-y-6">
                <div>
                  <label className="font-courier font-bold text-xs uppercase tracking-wider block mb-2">
                    {t("Morada", "Address")}
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.address_line1}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        address_line1: e.target.value,
                      })
                    }
                    className="w-full px-0 py-3 bg-transparent border-0 border-b border-input focus:border-accent focus:outline-none font-mono transition-colors"
                    disabled={loading}
                    data-testid="checkout-address-line1"
                  />
                </div>

                <div>
                  <label className="font-courier font-bold text-xs uppercase tracking-wider block mb-2">
                    {t(
                      "Apartamento, porta, etc. (opcional)",
                      "Apartment, door, etc. (optional)",
                    )}
                  </label>
                  <input
                    type="text"
                    value={formData.address_line2}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        address_line2: e.target.value,
                      })
                    }
                    className="w-full px-0 py-3 bg-transparent border-0 border-b border-input focus:border-accent focus:outline-none font-mono transition-colors"
                    disabled={loading}
                    data-testid="checkout-address-line2"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="font-courier font-bold text-xs uppercase tracking-wider block mb-2">
                      {t("Código postal", "Postal code")}
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.postal_code}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          postal_code: e.target.value,
                        })
                      }
                      className="w-full px-0 py-3 bg-transparent border-0 border-b border-input focus:border-accent focus:outline-none font-mono transition-colors"
                      disabled={loading}
                      data-testid="checkout-postal-code"
                    />
                  </div>

                  <div>
                    <label className="font-courier font-bold text-xs uppercase tracking-wider block mb-2">
                      {t("Cidade", "City")}
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.city}
                      onChange={(e) =>
                        setFormData({ ...formData, city: e.target.value })
                      }
                      className="w-full px-0 py-3 bg-transparent border-0 border-b border-input focus:border-accent focus:outline-none font-mono transition-colors"
                      disabled={loading}
                      data-testid="checkout-city"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="font-courier font-bold text-xs uppercase tracking-wider block mb-2">
                      {t("País de envio", "Shipping country")}
                    </label>
                    <select
                      required
                      value={formData.shipping_country}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          shipping_country: e.target.value,
                        })
                      }
                      className="w-full px-0 py-3 bg-transparent border-0 border-b border-input focus:border-accent focus:outline-none font-mono transition-colors"
                      disabled={loading}
                      data-testid="checkout-shipping-country"
                    >
                      {SHIPPING_COUNTRIES.map((country) => (
                        <option key={country.code} value={country.code}>
                          {country.label}
                        </option>
                      ))}
                      <option value={OUTSIDE_EUROPE_CODE}>
                        {t(
                          "Outro país / fora da Europa",
                          "Other country / outside Europe",
                        )}
                      </option>
                    </select>
                    {isCheckoutBlocked && (
                      <p className="text-xs text-destructive mt-2 font-serif">
                        {t(
                          "Compras fora da Europa: contacte hello@weloveloveletters.com para combinarmos a encomenda.",
                          "Purchases outside Europe: contact hello@weloveloveletters.com so we can arrange your order.",
                        )}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="font-courier font-bold text-xs uppercase tracking-wider block mb-2">
                      {t("Telefone (opcional)", "Phone (optional)")}
                    </label>
                    <input
                      type="tel"
                      value={formData.phone}
                      onChange={(e) =>
                        setFormData({ ...formData, phone: e.target.value })
                      }
                      className="w-full px-0 py-3 bg-transparent border-0 border-b border-input focus:border-accent focus:outline-none font-mono transition-colors"
                      disabled={loading}
                      data-testid="checkout-phone"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Método de pagamento */}
            <div className="pt-4 border-t border-border space-y-3">
              <h3 className="font-courier font-bold text-sm uppercase tracking-tight">
                {t("Método de pagamento", "Payment method")}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentMethod("stripe")}
                  disabled={loading}
                  className={`p-4 border text-left transition-all flex items-start gap-3 ${
                    paymentMethod === "stripe"
                      ? "border-accent bg-accent/5"
                      : "border-border hover:border-foreground/40"
                  }`}
                  data-testid="payment-method-stripe"
                >
                  <CreditCard
                    size={18}
                    className={`mt-0.5 shrink-0 ${
                      paymentMethod === "stripe"
                        ? "text-accent"
                        : "text-muted-foreground"
                    }`}
                  />
                  <div>
                    <p className="font-courier font-bold text-xs uppercase tracking-wider">
                      {t("Cartão / MBWay", "Card / MBWay")}
                    </p>
                    <p className="font-serif text-xs text-muted-foreground mt-1">
                      {t("Pagamento imediato via Stripe.", "Instant payment via Stripe.")}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMethod("bank_transfer")}
                  disabled={loading}
                  className={`p-4 border text-left transition-all flex items-start gap-3 ${
                    paymentMethod === "bank_transfer"
                      ? "border-accent bg-accent/5"
                      : "border-border hover:border-foreground/40"
                  }`}
                  data-testid="payment-method-bank-transfer"
                >
                  <Landmark
                    size={18}
                    className={`mt-0.5 shrink-0 ${
                      paymentMethod === "bank_transfer"
                        ? "text-accent"
                        : "text-muted-foreground"
                    }`}
                  />
                  <div>
                    <p className="font-courier font-bold text-xs uppercase tracking-wider">
                      {t("Transferência Bancária", "Bank Transfer")}
                    </p>
                    <p className="font-serif text-xs text-muted-foreground mt-1">
                      {t(
                        "Envio sujeito a submissão de comprovativo.",
                        "Shipping subject to proof of transfer.",
                      )}
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {error && (
              <div
                className="p-4 border border-destructive/50 bg-destructive/5 text-destructive text-sm font-mono"
                data-testid="checkout-error"
              >
                {error}
              </div>
            )}

            <div className="pt-4">
              <p className="text-sm text-muted-foreground mb-4 font-serif">
                {paymentMethod === "bank_transfer"
                  ? t(
                      "Receberá os dados bancários imediatamente e por email. Poderá anexar o comprovativo na página seguinte.",
                      "You will receive the bank details immediately and by email. You can upload your proof of transfer on the next page.",
                    )
                  : t(
                      "Será redireccionado para o Stripe para finalizar o pagamento de forma segura.",
                      "You will be redirected to Stripe to securely complete your payment.",
                    )}
              </p>

              <button
                type="submit"
                disabled={loading || isCheckoutBlocked}
                className="w-full px-8 py-4 bg-accent text-accent-foreground border border-accent hover:bg-foreground hover:border-foreground hover:text-background transition-all duration-300 uppercase tracking-widest text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-accent disabled:hover:border-accent disabled:hover:text-accent-foreground flex items-center justify-center gap-3"
                data-testid="proceed-payment-button"
              >
                {loading && <Loader className="animate-spin" size={16} />}
                {loading
                  ? t("A processar...", "Processing...")
                  : paymentMethod === "bank_transfer"
                    ? t("Confirmar encomenda", "Confirm order")
                    : t("Prosseguir para pagamento", "Proceed to payment")}
              </button>
            </div>
          </form>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
          className="bg-background p-6 md:p-12 border-l border-border"
        >
          <h2 className="font-courier font-bold text-xl uppercase tracking-tight mb-8">
            {t("Resumo do pedido", "Order summary")}
          </h2>

          <div className="space-y-4 mb-8">
            {items.map((item) => (
              <div
                key={item.itemId}
                className="flex gap-4 pb-4 border-b border-border"
              >
                <div className="w-16 h-16 flex-shrink-0 bg-muted overflow-hidden">
                  <img
                    src={item.image}
                    alt={item.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1">
                  <p className="font-serif font-bold text-sm">{item.title}</p>
                  {item.variant && (
                    <div className="text-xs text-muted-foreground space-y-0.5 mt-0.5">
                      {(item.variant.size || item.variant.color) && (
                        <p>
                          {item.variant.size && item.variant.size}
                          {item.variant.size && item.variant.color && " | "}
                          {item.variant.color && item.variant.color}
                        </p>
                      )}
                      {item.variant.custom_text && (
                        <p className="italic">
                          {t("Texto", "Text")}: "{item.variant.custom_text}"
                        </p>
                      )}
                      {item.variant.notes && (
                        <p>
                          {t("Obs.", "Notes")}: {item.variant.notes}
                        </p>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("Qtd", "Qty")}: {item.quantity}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-bold text-sm">
                    {(item.price * item.quantity).toFixed(2)}€
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-3 pt-6 border-t border-border">
            <div className="flex justify-between">
              <span className="font-mono text-sm uppercase tracking-wider">
                {t("Subtotal", "Subtotal")}
              </span>
              <span className="font-mono font-bold">
                {subtotal.toFixed(2)}€
              </span>
            </div>

            <div className="flex justify-between text-muted-foreground">
              <span className="font-mono text-sm uppercase tracking-wider">
                {t("Envio", "Shipping")} ({selectedCountry.label})
              </span>
              <span className="font-mono font-bold">
                {isCheckoutBlocked
                  ? t("Contactar", "Contact us")
                  : shippingCost === 0
                    ? t("Grátis", "Free")
                    : `${shippingCost.toFixed(2)}€`}
              </span>
            </div>

            <p className="text-xs text-muted-foreground font-serif leading-relaxed">
              {t(
                SHIPPING_NOTE,
                "Free shipping to Europe on purchases over €50. Under €50: Portugal €8, rest of Europe €15. Purchases outside Europe, contact hello@weloveloveletters.com.",
              )}
            </p>

            <div className="flex justify-between items-center pt-3 border-t border-border">
              <span className="font-courier font-bold text-xl uppercase tracking-tight">
                Total
              </span>
              <span className="font-mono font-bold text-2xl text-accent">
                {totalWithShipping.toFixed(2)}€
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default Checkout;
