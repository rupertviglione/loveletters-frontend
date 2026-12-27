export default Success;
import React, { useEffect, useState, useRef, useCallback } from "react";
import {
  useNavigate,
  useSearchParams,
  useParams,
  useLocation,
} from "react-router-dom";
import {
  getCheckoutStatus,
  getOrderBySession,
  getOrderWithToken,
  uploadTransferProof,
  logApiError,
  formatApiError,
} from "@/services/api";
import { useLanguage } from "@/contexts/LanguageContext";
import { useCart } from "@/contexts/CartContext";
import {
  CheckCircle,
  Loader,
  AlertCircle,
  Clock,
  Mail,
  Upload,
  FileCheck,
  Landmark,
} from "lucide-react";
import { motion } from "framer-motion";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const CONTACT_EMAIL = "hello@weloveloveletters.com";
const MAX_ATTEMPTS = 15;
const POLL_INTERVAL_MS = 2000;

const formatAddress = (address = {}) =>
  [
    address.name,
    address.line1 || address.address_line1,
    address.line2 || address.address_line2,
    [address.postal_code, address.city].filter(Boolean).join(" "),
    address.country,
  ]
    .filter(Boolean)
    .join(", ");

const formatOptionLabel = (key) => {
  if (key === "size") return "Tamanho/Medida";
  if (key === "color") return "Cor";
  if (key === "custom_text") return "Personalização";
  if (key === "notes") return "Observações";
  return key;
};

const Success = () => {
  const { t } = useLanguage();
  const { clearCart } = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const params = useParams();

  const sessionId = searchParams.get("session_id");
  const bankOrderId = searchParams.get("order_id");
  const proofToken = searchParams.get("token");
  const isBankTransferFlow = Boolean(bankOrderId && proofToken);
  const routeOrderNumber = params.orderNumber || "";

  const [status, setStatus] = useState(
    isBankTransferFlow
      ? "checking"
      : routeOrderNumber && !sessionId
        ? "success"
        : "checking",
  );
  const [order, setOrder] = useState(
    routeOrderNumber && !sessionId && !isBankTransferFlow
      ? { order_number: routeOrderNumber }
      : null,
  );
  const [bankInfo, setBankInfo] = useState(() => {
    if (location.state?.bankTransferData?.bank_transfer) {
      return location.state.bankTransferData.bank_transfer;
    }
    if (bankOrderId) {
      try {
        const cached = sessionStorage.getItem(`ll-bank-transfer-${bankOrderId}`);
        if (cached) return JSON.parse(cached)?.bank_transfer || null;
      } catch {
        /* ignore */
      }
    }
    return null;
  });
  const [customerEmail, setCustomerEmail] = useState("");
  const [pollKey, setPollKey] = useState(0);

  // Proof upload state
  const [proofFile, setProofFile] = useState(null);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofError, setProofError] = useState("");
  const [proofSubmittedUrl, setProofSubmittedUrl] = useState("");

  const clearedRef = useRef(false);
  const attemptsRef = useRef(0);
  const timerRef = useRef(null);
  const cancelledRef = useRef(false);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Bank transfer order loader
  useEffect(() => {
    if (!isBankTransferFlow) return undefined;
    let active = true;

    const loadBankOrder = async () => {
      try {
        const data = await getOrderWithToken(bankOrderId, proofToken);
        if (!active) return;
        setOrder(data);
        setCustomerEmail(data?.customer_email || data?.customer?.email || "");
        if (data?.transfer_proof_url) {
          setProofSubmittedUrl(data.transfer_proof_url);
        }
        setStatus("success");
        if (!clearedRef.current) {
          clearCart();
          clearedRef.current = true;
        }
      } catch (err) {
        if (!active) return;
        if (location.state?.bankTransferData) {
          const fallback = location.state.bankTransferData;
          setOrder(fallback);
          setBankInfo(fallback.bank_transfer || null);
          setStatus("success");
          if (!clearedRef.current) { clearCart(); clearedRef.current = true; }
        } else {
          setStatus("error");
        }
      }
    };

    loadBankOrder();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBankTransferFlow, bankOrderId, proofToken]);

  // Stripe checkout polling
  useEffect(() => {
    if (isBankTransferFlow) return undefined;

    if (!sessionId) {
      if (routeOrderNumber) return undefined;
      navigate("/cart");
      return undefined;
    }

    cancelledRef.current = false;
    attemptsRef.current = 0;
    setStatus("checking");

    const tryFallbackOrder = async () => {
      try {
        const fallback = await getOrderBySession(sessionId);
        if (fallback && (fallback.status === "paid" || fallback.paid)) {
          return fallback;
        }
      } catch (e) {
        // ignore fallback errors
      }
      return null;
    };

    const onPaid = (resp, fallbackOrder) => {
      const finalOrder = resp?.order || fallbackOrder || resp || null;
      setOrder(finalOrder);
      setCustomerEmail(
        resp?.order?.customer?.email ||
          resp?.order?.customer_email ||
          fallbackOrder?.customer_email ||
          fallbackOrder?.customer?.email ||
          "",
      );
      setStatus("success");
      if (!clearedRef.current) {
        clearCart();
        clearedRef.current = true;
      }
      const masked = finalOrder?.order_number || finalOrder?.id;
      if (masked && window.location.search.includes("session_id=")) {
        try {
          window.history.replaceState({}, "", `/success/${masked}`);
        } catch (e) {
          /* ignore */
        }
      }
    };

    const poll = async () => {
      if (cancelledRef.current) return;
      attemptsRef.current += 1;

      let statusResp = null;
      let statusError = null;
      try {
        statusResp = await getCheckoutStatus(sessionId);
      } catch (err) {
        statusError = err;
      }

      if (cancelledRef.current) return;

      const isPaid =
        statusResp?.paid === true ||
        statusResp?.payment_status === "paid" ||
        statusResp?.status === "paid";

      if (isPaid) {
        onPaid(statusResp, null);
        return;
      }

      if (statusError || !statusResp) {
        const fb = await tryFallbackOrder();
        if (cancelledRef.current) return;
        if (fb) {
          onPaid({ order: fb, paid: true }, fb);
          return;
        }
        if (statusError) {
          logApiError({
            method: "GET",
            url: `${API}/checkout/status/${sessionId}`,
            error: statusError,
          });
        }
      }

      if (attemptsRef.current < MAX_ATTEMPTS) {
        timerRef.current = setTimeout(poll, POLL_INTERVAL_MS);
      } else {
        const fb = await tryFallbackOrder();
        if (cancelledRef.current) return;
        if (fb) {
          onPaid({ order: fb, paid: true }, fb);
        } else {
          setStatus("timeout");
        }
      }
    };

    poll();

    return () => {
      cancelledRef.current = true;
      stopTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, pollKey, isBankTransferFlow]);

  const handleUploadProof = async (e) => {
    e.preventDefault();
    if (!proofFile || !bankOrderId || !proofToken) return;
    setProofError("");
    setUploadingProof(true);
    try {
      const res = await uploadTransferProof(bankOrderId, proofToken, proofFile);
      setProofSubmittedUrl(res.transfer_proof_url || "submitted");
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              status: "proof_submitted",
              transfer_proof_url: res.transfer_proof_url,
            }
          : prev,
      );
      setProofFile(null);
    } catch (err) {
      setProofError(
        formatApiError(
          err,
          t(
            "Erro ao enviar o comprovativo. Verifica se é PDF ou imagem até 5 MB.",
            "Error uploading proof. Check that it is a PDF or image up to 5 MB.",
          ),
        ),
      );
    } finally {
      setUploadingProof(false);
    }
  };

  const retryPolling = () => {
    setPollKey((k) => k + 1);
  };

  if (status === "checking") {
    return (
      <div
        className="min-h-screen pt-24 md:pt-32 flex flex-col items-center justify-center px-4"
        data-testid="success-checking"
      >
        <Loader className="animate-spin text-accent mb-6" size={48} />
        <p className="font-serif text-xl text-muted-foreground italic">
          {isBankTransferFlow
            ? t("A carregar encomenda...", "Loading order...")
            : t("A confirmar pagamento...", "Confirming payment...")}
        </p>
      </div>
    );
  }

  if (status === "timeout") {
    return (
      <div
        className="min-h-screen pt-24 md:pt-32 flex flex-col items-center justify-center px-4"
        data-testid="success-timeout"
      >
        <Clock className="text-muted-foreground mb-6" size={48} />
        <h1 className="font-syne font-extrabold text-3xl md:text-5xl tracking-tight uppercase mb-4">
          {t("Pagamento a processar", "Payment processing")}
        </h1>
        <p className="font-serif text-lg text-muted-foreground mb-8 text-center max-w-2xl">
          {t(
            "O teu pagamento está a ser processado. Vais receber um email de confirmação assim que estiver concluído.",
            "Your payment is being processed. You will receive a confirmation email as soon as it is complete.",
          )}
        </p>
        <div className="flex flex-wrap gap-4 justify-center">
          <button
            onClick={retryPolling}
            className="px-8 py-4 bg-accent text-accent-foreground hover:bg-foreground hover:text-background transition-all duration-300 uppercase tracking-widest text-xs font-bold"
            data-testid="success-retry-button"
          >
            {t("Tentar de novo", "Try again")}
          </button>
          <button
            onClick={() => {
              window.location.href = `mailto:${CONTACT_EMAIL}`;
            }}
            className="px-8 py-4 border border-border hover:border-accent hover:text-accent transition-all duration-300 uppercase tracking-widest text-xs font-bold"
          >
            {t("Contactar", "Contact us")}
          </button>
          <button
            onClick={() => navigate("/")}
            className="px-8 py-4 border border-border hover:border-accent hover:text-accent transition-all duration-300 uppercase tracking-widest text-xs font-bold"
          >
            {t("Início", "Home")}
          </button>
        </div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div
        className="min-h-screen pt-24 md:pt-32 flex flex-col items-center justify-center px-4"
        data-testid="success-error"
      >
        <AlertCircle className="text-destructive mb-6" size={48} />
        <h1 className="font-syne font-extrabold text-3xl md:text-5xl tracking-tight uppercase mb-4 text-destructive">
          {t("Erro", "Error")}
        </h1>
        <p className="font-serif text-lg text-muted-foreground mb-8 text-center max-w-2xl">
          {t(
            "Não foi possível carregar os dados desta encomenda. Se precisares de ajuda, contacta-nos por email.",
            "Could not load this order. If you need help, please contact us by email.",
          )}
        </p>
        <button
          onClick={() => navigate("/shop")}
          className="px-8 py-4 bg-accent text-accent-foreground hover:bg-foreground hover:text-background transition-all duration-300 uppercase tracking-widest text-xs font-bold"
        >
          {t("Voltar à loja", "Back to shop")}
        </button>
      </div>
    );
  }

  const items = order?.items || [];
  const total = Number(
    order?.total ?? order?.amount_total ?? order?.total_amount ?? 0,
  );
  const orderNumber = order?.order_number || order?.id || "";
  const shippingAddress =
    order?.shipping_address || order?.customer?.shipping_address || {};
  const hasProof = Boolean(proofSubmittedUrl || order?.transfer_proof_url);

  return (
    <div className="min-h-screen pt-24 md:pt-32 pb-16" data-testid="success-page">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8 }}
        className="max-w-3xl mx-auto px-4 py-12 md:py-16"
      >
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.2, type: "spring", stiffness: 200 }}
          className="mb-8 text-center"
        >
          <CheckCircle className="mx-auto text-accent" size={72} />
        </motion.div>

        <h1 className="font-syne font-extrabold text-3xl md:text-5xl tracking-tight uppercase mb-4 text-center">
          {isBankTransferFlow
            ? t("Encomenda registada!", "Order registered!")
            : t("Obrigado!", "Thank you!")}
        </h1>

        {orderNumber && (
          <p
            className="text-center font-mono text-sm md:text-base text-muted-foreground mb-6"
            data-testid="success-order-number"
          >
            {t("Encomenda", "Order")}{" "}
            <span className="font-bold text-foreground">#{orderNumber}</span>
          </p>
        )}

        <div className="border border-border p-3 md:p-4 mb-8 mx-auto max-w-xl flex items-start gap-3">
          <Mail className="text-accent shrink-0 mt-0.5" size={20} />
          <p
            className="font-serif text-sm md:text-base leading-relaxed"
            data-testid="success-email-message"
          >
            {isBankTransferFlow
              ? customerEmail
                ? t(
                    `Enviámos os dados de transferência para ${customerEmail}. Assim que recebermos o comprovativo, iniciamos a produção (5–10 dias úteis).`,
                    `We sent the bank transfer details to ${customerEmail}. Once we receive your proof of payment, we will begin production (5–10 business days).`,
                  )
                : t(
                    "Enviámos os dados de transferência por email. Assim que recebermos o comprovativo, iniciamos a produção.",
                    "We sent the bank transfer details by email. Once we receive your proof of payment, we will begin production.",
                  )
              : customerEmail
                ? t(
                    `O teu pedido foi confirmado. Enviámos a confirmação para ${customerEmail}.`,
                    `Your order is confirmed. We sent the confirmation to ${customerEmail}.`,
                  )
                : t(
                    "O teu pedido foi confirmado. Enviámos a confirmação por email.",
                    "Your order is confirmed. We sent the confirmation by email.",
                  )}
          </p>
        </div>

        {/* Bloco Transferência Bancária + Submissão de Comprovativo */}
        {isBankTransferFlow && (
          <div
            className="border border-accent/50 bg-accent/5 p-6 md:p-8 mb-8 space-y-6"
            data-testid="bank-transfer-box"
          >
            <div className="flex items-center gap-2">
              <Landmark className="text-accent" size={20} />
              <h2 className="font-courier font-bold text-base uppercase tracking-tight">
                {t("Dados para transferência bancária", "Bank transfer details")}
              </h2>
            </div>

            {bankInfo?.iban ? (
              <div className="font-mono text-sm space-y-1.5 bg-background border border-border p-4">
                <p>
                  <span className="text-muted-foreground">{t("Titular", "Account holder")}:</span>{" "}
                  <strong>{bankInfo.holder || "Love Letters"}</strong>
                </p>
                <p>
                  <span className="text-muted-foreground">IBAN:</span>{" "}
                  <strong className="select-all">{bankInfo.iban}</strong>
                </p>
                <p>
                  <span className="text-muted-foreground">{t("Valor", "Amount")}:</span>{" "}
                  <strong>{total.toFixed(2)}€</strong>
                </p>
                <p>
                  <span className="text-muted-foreground">{t("Referência", "Reference")}:</span>{" "}
                  <strong className="select-all">{orderNumber}</strong>
                </p>
              </div>
            ) : (
              <p className="font-serif text-sm text-muted-foreground">
                {t(
                  "Consulta o IBAN no email de confirmação que enviámos para o teu endereço.",
                  "Please check the IBAN in the confirmation email we sent to your address.",
                )}
              </p>
            )}

            <div className="pt-4 border-t border-border/60">
              {hasProof ? (
                <div
                  className="flex items-start gap-3 p-4 border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                  data-testid="transfer-proof-confirmed"
                >
                  <FileCheck size={20} className="shrink-0 mt-0.5" />
                  <div className="text-sm font-serif space-y-1">
                    <p className="font-bold">
                      {t(
                        "Comprovativo enviado com sucesso!",
                        "Proof of transfer uploaded successfully!",
                      )}
                    </p>
                    <p>
                      {t(
                        "Já recebemos o teu comprovativo no nosso sistema. Vamos validá-lo e avisar-te por email.",
                        "We have received your proof of transfer. We will validate it and notify you by email.",
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleUploadProof} className="space-y-4">
                  <div>
                    <label className="font-courier font-bold text-xs uppercase tracking-wider block mb-2">
                      {t(
                        "Enviar comprovativo de transferência (PDF, JPG ou PNG — máx. 5 MB)",
                        "Upload proof of transfer (PDF, JPG or PNG — max 5 MB)",
                      )}
                    </label>
                    <input
                      type="file"
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        setProofFile(e.target.files?.[0] || null);
                        setProofError("");
                      }}
                      className="w-full text-xs font-mono file:mr-4 file:py-2 file:px-4 file:border file:border-border file:bg-background file:text-xs file:font-bold file:uppercase hover:file:border-accent cursor-pointer"
                      data-testid="transfer-proof-file-input"
                    />
                  </div>

                  {proofError && (
                    <p className="text-xs font-mono text-destructive">
                      {proofError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={!proofFile || uploadingProof}
                    className="inline-flex items-center gap-2 px-6 py-3 bg-accent text-accent-foreground hover:bg-foreground hover:text-background transition-all uppercase tracking-widest text-xs font-bold disabled:opacity-50"
                    data-testid="transfer-proof-submit"
                  >
                    {uploadingProof ? (
                      <Loader size={14} className="animate-spin" />
                    ) : (
                      <Upload size={14} />
                    )}
                    {uploadingProof
                      ? t("A enviar...", "Uploading...")
                      : t("Enviar comprovativo", "Submit proof")}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {items.length > 0 && (
          <div
            className="border border-border p-6 md:p-8 mb-6"
            data-testid="success-order-items"
          >
            <h2 className="font-courier font-bold text-base uppercase tracking-tight mb-4">
              {t("Resumo da encomenda", "Order summary")}
            </h2>
            <div className="divide-y divide-border">
              {items.map((item, idx) => {
                const title =
                  item.title_pt ||
                  item.title ||
                  item.title_en ||
                  item.name ||
                  item.product_title ||
                  "Produto";
                const qty = item.quantity || 1;
                const lineTotal =
                  Number(
                    item.line_total ?? item.total ?? Number(item.unit_price || 0) * qty,
                  ) || 0;
                const lineKey =
                  item.id ||
                  item.product_id ||
                  item.itemId ||
                  `${item.product_id || item.name || title}-${idx}`;
                return (
                  <div
                    key={lineKey}
                    className="flex justify-between items-start py-3 font-mono text-sm gap-4"
                  >
                    <div>
                      <p className="font-bold">
                        {qty}× {title}
                      </p>
                      {item.selected_options && (
                        <p className="text-xs text-muted-foreground mt-1">
                          {Object.entries(item.selected_options)
                            .filter(([, v]) => v)
                            .map(([k, v]) => `${formatOptionLabel(k)}: ${v}`)
                            .join(" · ")}
                        </p>
                      )}
                    </div>
                    <span className="font-bold whitespace-nowrap">
                      €{lineTotal.toFixed(2)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-border mt-4 pt-4 flex justify-between font-mono text-base">
              <span className="font-bold uppercase tracking-wide">
                {t("Total", "Total")}
              </span>
              <span
                className="font-bold text-accent"
                data-testid="success-order-total"
              >
                €{total.toFixed(2)}
              </span>
            </div>
          </div>
        )}

        {formatAddress(shippingAddress) && (
          <div className="border border-border p-6 md:p-8 mb-8">
            <h2 className="font-courier font-bold text-base uppercase tracking-tight mb-3">
              {t("Morada de envio", "Shipping address")}
            </h2>
            <p className="font-mono text-sm leading-relaxed whitespace-pre-line">
              {formatAddress(shippingAddress)}
            </p>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <button
            onClick={() => navigate("/shop")}
            className="px-8 py-4 bg-accent text-accent-foreground hover:bg-foreground hover:text-background transition-all duration-300 uppercase tracking-widest text-xs font-bold"
            data-testid="continue-shopping-button"
          >
            {t("Continuar a comprar", "Continue shopping")}
          </button>
          <button
            onClick={() => navigate("/")}
            className="px-8 py-4 border border-border hover:border-accent hover:text-accent transition-all duration-300 uppercase tracking-widest text-xs font-bold"
          >
            {t("Voltar ao início", "Back to home")}
          </button>
        </div>
      </motion.div>
    </div>
  );
};

