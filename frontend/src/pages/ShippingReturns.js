import React from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { motion } from "framer-motion";

const CONTACT_EMAIL = "hello@weloveloveletters.com";
const INSTAGRAM_URL = "https://www.instagram.com/we.love.loveletters/";

const ShippingReturns = () => {
  const { t } = useLanguage();

  return (
    <div
      className="min-h-screen pt-24 md:pt-32"
      data-testid="shipping-returns-page"
    >
      <div className="py-8 md:py-12 px-4 md:px-8 lg:px-12">
        <h1 className="font-courier font-bold text-3xl md:text-5xl uppercase tracking-tight leading-none">
          {t(
            "Como adquirir, personalização e envios",
            "How to order, personalisation & shipping",
          )}
        </h1>
        <p className="font-fraunces text-lg text-muted-foreground italic max-w-2xl mt-4">
          {t(
            "Informação essencial para encomendares, personalizares, receberes ou devolveres as tuas cartas de amor.",
            "Essential information to order, personalise, receive or return your love letters.",
          )}
        </p>
      </div>

      <div className="px-4 md:px-8 lg:px-12 pb-16 md:pb-24">
        <div className="max-w-4xl mx-auto space-y-12">
          {/* Como Adquirir */}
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
              <li>
                {t("No ", "On ")}
                <a
                  href={INSTAGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent underline"
                >
                  Instagram
                </a>
                {t(
                  " por mensagem privada, por email ou na nossa loja online.",
                  " via direct message, by email or in our online shop.",
                )}
              </li>
              <li>
                {t(
                  "Métodos de pagamento: Cartão / MBWay (via checkout online) ou transferência bancária (sendo necessário o envio de comprovativo).",
                  "Payment methods: Card / MBWay (via online checkout) or bank transfer (proof of transfer required).",
                )}
              </li>
              <li>
                {t(
                  "Tempo de produção estimado: 5–10 dias úteis.",
                  "Estimated production time: 5–10 business days.",
                )}
              </li>
            </ul>
          </motion.section>

          {/* Personalização */}
          <motion.section
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.05 }}
            className="space-y-4 border-b border-border pb-10"
          >
            <h2 className="font-archivo font-bold text-2xl uppercase tracking-wider">
              {t("Personalização", "Personalisation")}
            </h2>
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "A personalização, com texto próprio, é possível, tendo um acréscimo de 5,00€ ao valor da peça e poderá ser solicitada na loja online (através da opção Personalizar em cada colecção), via DM no Instagram, ou por email.",
                "Personalisation with your own text is available for an additional €5.00 and can be requested in the online shop (via the Personalise item in each collection), via Instagram DM, or by email.",
              )}
            </p>
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "É possível escolher cores não apresentadas dos diferentes modelos.",
                "It is possible to request colours not displayed for the different models.",
              )}
            </p>
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "Os pares poema–fotografia podem ser adquiridos separadamente, não sendo possível a troca de elementos entre pares, já que a selecção representa a identidade estética e artística do projecto.",
                "Poem–photograph pairs can be purchased separately, though swapping elements between pairs is not possible, as each selection represents the aesthetic and artistic identity of the project.",
              )}
            </p>
          </motion.section>

          {/* Envio */}
          <motion.section
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1 }}
            className="space-y-4 border-b border-border pb-10"
          >
            <h2 className="font-archivo font-bold text-2xl uppercase tracking-wider">
              {t("Envio", "Shipping")}
            </h2>
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "O envio é feito através das empresas CTT ou Inpost. Existe número de registo associado a cada encomenda e poderá acompanhar todo o processo no site respectivo.",
                "Shipping is carried out via CTT or Inpost. Each order includes a tracking number so you can follow the entire delivery process on the carrier's website.",
              )}
            </p>
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "Portes de envio: envio gratuito para a Europa em compras acima de 50€. Abaixo de 50€: Portugal 8€, resto da Europa 15€.",
                "Shipping rates: free shipping to Europe on orders over €50. Under €50: Portugal €8, rest of Europe €15.",
              )}
            </p>
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "Em caso de extravio a responsabilidade será da empresa contratada, mas a Love Letters fará o possível para garantir a entrega efectiva. Em caso de problema com o envio, troca de item, ou dano, comprovadamente, de origem, deverá contactar de imediato a Love Letters.",
                "In the event of loss in transit, responsibility lies with the courier company, though Love Letters will do everything possible to ensure effective delivery. In case of a shipping issue, wrong item, or proven manufacturing defect, please contact Love Letters immediately.",
              )}
            </p>
          </motion.section>

          {/* Troca */}
          <motion.section
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.15 }}
            className="space-y-4 border-b border-border pb-10"
          >
            <h2 className="font-archivo font-bold text-2xl uppercase tracking-wider">
              {t("Troca", "Exchanges")}
            </h2>
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "É possível solicitar a troca dos itens adquiridos, sem custos adicionais, até 7 dias após o recebimento, sendo admissíveis trocas de tamanho, cor, por dano, comprovadamente, de origem na peça, ou por item de valor igual ou superior.",
                "You may request an exchange of purchased items at no additional cost within 7 days of receipt, applicable to exchanges of size, colour, proven manufacturing defect, or for an item of equal or higher value.",
              )}
            </p>
          </motion.section>

          {/* Devolução */}
          <motion.section
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="space-y-4 border-b border-border pb-10"
          >
            <h2 className="font-archivo font-bold text-2xl uppercase tracking-wider">
              {t("Devolução", "Returns")}
            </h2>
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "Para espoletar o processo de devolução deverá contactar a Love Letters, via email, até 14 dias após receber a peça e aguardar as nossas indicações (exceptuam-se artigos personalizados, salvo defeito de fabrico).",
                "To initiate a return, please contact Love Letters by email within 14 days of receiving the piece and await our instructions (personalised items are excluded from returns, except in case of manufacturing defect).",
              )}
            </p>
            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {t(
                "O item deverá ser devolvido na embalagem original, com etiquetas, sem danos ou sinais de uso. A devolução é paga pelo Cliente, excepto em caso de eventual dano, comprovadamente, de origem na peça.",
                "The item must be returned in its original packaging, with tags attached, without damage or signs of use. Return shipping costs are borne by the Customer, except in the case of proven manufacturing damage.",
              )}
            </p>
          </motion.section>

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
                href={`mailto:${CONTACT_EMAIL}`}
                className="text-accent underline"
              >
                {CONTACT_EMAIL}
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
