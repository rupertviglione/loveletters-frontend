import React from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSiteConfig } from "@/contexts/SiteConfigContext";
import { motion } from "framer-motion";
import { normalizePageContent } from "@/utils/storeDefaults";

const splitLines = (text = "") =>
  String(text)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const ShippingReturns = () => {
  const { t } = useLanguage();
  const { config } = useSiteConfig();
  const content = normalizePageContent(config?.page_content);
  const contactEmail = config?.contact_email || "hello@weloveloveletters.com";

  const howToOrderLines = splitLines(content.shipping_how_to_order);
  const personalisationLines = splitLines(content.shipping_personalisation);
  const deliveryLines = splitLines(content.shipping_delivery);
  const exchangesLines = splitLines(content.shipping_exchanges);
  const returnsLines = splitLines(content.shipping_returns);

  return (
    <div
      className="min-h-screen pt-24 md:pt-32"
      data-testid="shipping-returns-page"
    >
      <div className="py-8 md:py-12 px-4 md:px-8 lg:px-12">
        <h1 className="font-courier font-bold text-3xl md:text-5xl uppercase tracking-tight leading-none">
          {content.shipping_title}
        </h1>
        {content.shipping_subtitle && (
          <p className="font-fraunces text-lg text-muted-foreground italic max-w-2xl mt-4">
            {content.shipping_subtitle}
          </p>
        )}
      </div>

      <div className="px-4 md:px-8 lg:px-12 pb-16 md:pb-24">
        <div className="max-w-4xl mx-auto space-y-12">
          {/* Como Adquirir */}
          {howToOrderLines.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="space-y-4 border-b border-border pb-10"
            >
              <h2 className="font-archivo font-bold text-2xl uppercase tracking-wider">
                {t("Como adquirir", "How to order")}
              </h2>
              <ul className="space-y-2 font-fraunces text-base md:text-lg leading-relaxed list-disc pl-5">
                {howToOrderLines.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            </motion.section>
          )}

          {/* Personalização */}
          {personalisationLines.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.05 }}
              className="space-y-4 border-b border-border pb-10"
            >
              <h2 className="font-archivo font-bold text-2xl uppercase tracking-wider">
                {t("Personalização", "Personalisation")}
              </h2>
              {personalisationLines.map((line, idx) => (
                <p
                  key={idx}
                  className="font-fraunces text-base md:text-lg leading-relaxed"
                >
                  {line}
                </p>
              ))}
            </motion.section>
          )}

          {/* Envio */}
          {deliveryLines.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.1 }}
              className="space-y-4 border-b border-border pb-10"
            >
              <h2 className="font-archivo font-bold text-2xl uppercase tracking-wider">
                {t("Envio", "Shipping")}
              </h2>
              {deliveryLines.map((line, idx) => (
                <p
                  key={idx}
                  className="font-fraunces text-base md:text-lg leading-relaxed"
                >
                  {line}
                </p>
              ))}
            </motion.section>
          )}

          {/* Troca */}
          {exchangesLines.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.15 }}
              className="space-y-4 border-b border-border pb-10"
            >
              <h2 className="font-archivo font-bold text-2xl uppercase tracking-wider">
                {t("Troca", "Exchanges")}
              </h2>
              {exchangesLines.map((line, idx) => (
                <p
                  key={idx}
                  className="font-fraunces text-base md:text-lg leading-relaxed"
                >
                  {line}
                </p>
              ))}
            </motion.section>
          )}

          {/* Devolução */}
          {returnsLines.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="space-y-4 border-b border-border pb-10"
            >
              <h2 className="font-archivo font-bold text-2xl uppercase tracking-wider">
                {t("Devolução", "Returns")}
              </h2>
              {returnsLines.map((line, idx) => (
                <p
                  key={idx}
                  className="font-fraunces text-base md:text-lg leading-relaxed"
                >
                  {line}
                </p>
              ))}
            </motion.section>
          )}

          <motion.section
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.25 }}
            className="space-y-4 text-muted-foreground"
          >
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "Compras fora da Europa ou qualquer dúvida, escreve para ",
                "For purchases outside Europe or any questions, email ",
              )}
              <a
                href={`mailto:${contactEmail}`}
                className="text-accent underline"
              >
                {contactEmail}
              </a>
              .
            </p>
          </motion.section>
        </div>
      </div>
    </div>
  );
};

export default ShippingReturns;
