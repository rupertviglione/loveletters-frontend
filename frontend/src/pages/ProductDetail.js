import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getProduct } from "@/services/api";
import { useLanguage } from "@/contexts/LanguageContext";
import { useCart } from "@/contexts/CartContext";
import { motion } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import SEO from "@/components/SEO";

const APPAREL_SIZES = ["S", "M", "L", "XL", "XXL"];
const APPAREL_COLORS = [
  "white",
  "black",
  "red",
  "blue",
  "pink",
  "yellow",
  "ochre-brown",
];
const POSTER_SIZES = [
  "A4 – 21cm por 29,7cm",
  "A3 – 29,7 cm por 42,0cm",
  "A6 postal – 10x15cm",
];
const OTHER_COLOR = "outra";

const translateColor = (color, t) =>
  t(
    color === "white"
      ? "Branco"
      : color === "black"
        ? "Preto"
        : color === "red"
          ? "Vermelho"
          : color === "blue"
            ? "Azul"
            : color === "pink"
              ? "Rosa"
              : color === "yellow"
                ? "Amarelo"
                : color === "ochre-brown"
                  ? "Castanho ocre"
                  : color === OTHER_COLOR
                    ? "Outra cor"
                    : color,
    color === "ochre-brown"
      ? "Ochre Brown"
      : color === OTHER_COLOR
        ? "Other colour"
        : color.charAt(0).toUpperCase() + color.slice(1),
  );

const ProductDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const { addItem } = useCart();
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedSize, setSelectedSize] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [customColor, setCustomColor] = useState("");
  const [customText, setCustomText] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    const fetchProduct = async () => {
      try {
        setLoading(true);
        const productData = await getProduct(id);
        setProduct(productData);

        const cat = (productData.category || "").toLowerCase();
        const titleLower = `${productData.title_pt || ""} ${productData.title_en || ""}`.toLowerCase();
        const isNotebook = titleLower.includes("caderno") || titleLower.includes("notebook");
        const isPoster = cat === "posters";
        const isApparel = ["tshirts", "camisas", "totebags"].includes(cat);

        const availableSizes = productData.variants?.sizes?.length
          ? productData.variants.sizes
          : ["tshirts", "camisas"].includes(cat)
            ? APPAREL_SIZES
            : isPoster
              ? POSTER_SIZES
              : [];

        const availableColors = productData.variants?.colors?.length
          ? productData.variants.colors
          : isApparel || isNotebook
            ? APPAREL_COLORS
            : [];

        if (availableSizes.length) setSelectedSize(availableSizes[0]);
        if (availableColors.length) setSelectedColor(availableColors[0]);
      } catch (error) {
        if (process.env.NODE_ENV !== "production") {
          console.error("Error fetching product:", error);
        }
      } finally {
        setLoading(false);
      }
    };

    fetchProduct();
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen pt-24 md:pt-32 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-accent"></div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen pt-24 md:pt-32 flex flex-col items-center justify-center px-4">
        <p className="font-fraunces text-xl text-muted-foreground italic mb-6">
          {t("Produto não encontrado.", "Product not found.")}
        </p>
        <button
          onClick={() => navigate("/shop")}
          className="px-8 py-4 bg-primary text-primary-foreground border border-primary hover:bg-accent hover:border-accent hover:text-accent-foreground transition-all duration-300 uppercase tracking-widest text-sm font-bold"
        >
          {t("Voltar à loja", "Back to shop")}
        </button>
      </div>
    );
  }

  const title = language === "pt" ? product.title_pt : product.title_en;
  const description =
    language === "pt" ? product.description_pt : product.description_en;

  const cat = (product.category || "").toLowerCase();
  const titleLower = `${product.title_pt || ""} ${product.title_en || ""}`.toLowerCase();
  const isPoster = cat === "posters";
  const isNotebook = titleLower.includes("caderno") || titleLower.includes("notebook");
  const isApparel = ["tshirts", "camisas", "totebags"].includes(cat);

  const isCustomizable =
    Boolean(product.is_customizable) ||
    titleLower.includes("personalizar") ||
    titleLower.includes("personalise") ||
    titleLower.includes("personalize");
  const maxChars = Number(product.max_chars) || 120;

  const availableSizes = product.variants?.sizes?.length
    ? product.variants.sizes
    : ["tshirts", "camisas"].includes(cat)
      ? APPAREL_SIZES
      : isPoster
        ? POSTER_SIZES
        : [];

  const availableColors = product.variants?.colors?.length
    ? product.variants.colors
    : isApparel || isNotebook
      ? APPAREL_COLORS
      : [];

  const handleAddToCart = () => {
    setFormError("");

    if (selectedColor === OTHER_COLOR && !customColor.trim()) {
      setFormError(
        t(
          "Por favor indica a cor pretendida.",
          "Please specify your preferred colour.",
        ),
      );
      return;
    }

    if (isCustomizable && !customText.trim()) {
      setFormError(
        t(
          "Por favor escreve o texto para personalização.",
          "Please enter your personalisation text.",
        ),
      );
      return;
    }

    const variant = {};
    if (selectedSize) variant.size = selectedSize;
    if (selectedColor) {
      variant.color =
        selectedColor === OTHER_COLOR
          ? `Outra: ${customColor.trim()}`
          : translateColor(selectedColor, t);
    }
    if (isCustomizable && customText.trim()) {
      variant.custom_text = customText.trim();
    }
    if (notes.trim()) {
      variant.notes = notes.trim();
    }

    addItem(product, Object.keys(variant).length > 0 ? variant : null);
  };

  return (
    <div
      className="min-h-screen pt-24 md:pt-32"
      data-testid="product-detail-page"
    >
      <SEO
        title={title}
        description={description}
        image={product.images?.[0]}
        url={`/shop/${product.id}`}
        type="product"
      />
      <div className="px-4 md:px-8 lg:px-12 py-6">
        <button
          onClick={() => navigate("/shop")}
          className="flex items-center gap-2 text-sm uppercase tracking-widest font-bold hover:text-accent transition-colors mb-8"
          data-testid="back-button"
        >
          <ArrowLeft size={16} />
          {t("Voltar", "Back")}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 border-t border-border">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6 }}
          className="relative aspect-square md:h-[calc(100vh-10rem)] overflow-hidden bg-muted border-b md:border-b-0 md:border-r border-border"
        >
          <img
            src={product.images?.[0] || ""}
            alt={title}
            className="w-full h-full object-cover"
          />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
          className="flex flex-col justify-between p-6 md:p-12"
        >
          <div className="space-y-6">
            <div>
              <h1 className="font-archivo font-bold text-3xl md:text-4xl tracking-tight leading-tight mb-4">
                {title}
              </h1>

              <div className="flex items-center gap-3 mb-6">
                {product.original_price && (
                  <span className="font-mono text-xl line-through text-muted-foreground">
                    {product.original_price.toFixed(2)}€
                  </span>
                )}
                <span
                  className="font-mono text-3xl font-bold text-accent"
                  data-testid="product-price"
                >
                  {product.price.toFixed(2)}€
                </span>
              </div>

              {product.is_bundle && product.original_price && (
                <span className="inline-block px-3 py-1 bg-accent text-accent-foreground text-xs font-bold uppercase tracking-wider mb-6">
                  {t("Conjunto - Poupa", "Bundle - Save")}{" "}
                  {(product.original_price - product.price).toFixed(2)}€
                </span>
              )}
            </div>

            <p className="font-fraunces text-base md:text-lg leading-relaxed">
              {description}
            </p>

            {product.bundle_items && product.bundle_items.length > 0 && (
              <div className="border border-border p-4">
                <p className="font-archivo font-bold text-sm uppercase tracking-wider mb-3">
                  {t("Inclui:", "Includes:")}
                </p>
                <ul className="space-y-2">
                  {product.bundle_items.map((item, index) => (
                    <li
                      key={item.id || item.title_pt || item.title_en || `bundle-${index}`}
                      className="font-fraunces text-sm flex items-center gap-2"
                    >
                      <span className="w-1 h-1 bg-accent rounded-full"></span>
                      {language === "pt" ? item.title_pt : item.title_en}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {availableSizes.length > 0 && (
              <div>
                <label className="font-archivo font-bold text-sm uppercase tracking-wider block mb-3">
                  {isPoster
                    ? t("Medida:", "Size:")
                    : t("Tamanho:", "Size:")}
                </label>
                <div className="flex flex-wrap gap-2">
                  {availableSizes.map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setSelectedSize(size)}
                      className={`px-4 py-2 border uppercase tracking-widest text-xs font-bold transition-all duration-300 ${
                        selectedSize === size
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-transparent border-border hover:border-accent"
                      }`}
                      data-testid={`size-option-${size}`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
                {isPoster && (
                  <p className="text-xs font-mono text-muted-foreground mt-2">
                    {t("(*) Moldura não incluída.", "(*) Frame not included.")}
                  </p>
                )}
              </div>
            )}

            {availableColors.length > 0 && (
              <div>
                <label className="font-archivo font-bold text-sm uppercase tracking-wider block mb-3">
                  {t("Cor:", "Colour:")}
                </label>
                <div className="flex flex-wrap gap-2">
                  {[...availableColors, OTHER_COLOR].map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => {
                        setSelectedColor(color);
                        setFormError("");
                      }}
                      className={`px-4 py-2 border uppercase tracking-widest text-xs font-bold transition-all duration-300 ${
                        selectedColor === color
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-transparent border-border hover:border-accent"
                      }`}
                      data-testid={`color-option-${color}`}
                    >
                      {translateColor(color, t)}
                    </button>
                  ))}
                </div>

                {selectedColor === OTHER_COLOR && (
                  <div className="mt-3">
                    <input
                      type="text"
                      value={customColor}
                      onChange={(e) => {
                        setCustomColor(e.target.value);
                        setFormError("");
                      }}
                      maxLength={80}
                      placeholder={t(
                        "Indica a cor pretendida (ex: verde seco, cinza...)",
                        "Enter preferred colour (e.g. sage green, grey...)",
                      )}
                      className="w-full px-3 py-2 bg-transparent border border-border focus:border-accent focus:outline-none font-mono text-sm"
                      data-testid="custom-color-input"
                    />
                  </div>
                )}
              </div>
            )}

            {isCustomizable && (
              <div className="border border-accent/40 bg-accent/5 p-4 space-y-2">
                <div className="flex justify-between items-center">
                  <label className="font-archivo font-bold text-sm uppercase tracking-wider text-accent">
                    {t("Texto personalizado *", "Custom text *")}
                  </label>
                  <span className="font-mono text-xs text-muted-foreground">
                    {customText.length}/{maxChars}
                  </span>
                </div>
                <textarea
                  value={customText}
                  onChange={(e) => {
                    setCustomText(e.target.value);
                    setFormError("");
                  }}
                  maxLength={maxChars}
                  rows={3}
                  placeholder={t(
                    "Escreve aqui o texto que queres estampar na tua peça...",
                    "Write the text you would like printed on your piece...",
                  )}
                  className="w-full px-3 py-2 bg-background border border-border focus:border-accent focus:outline-none font-serif text-sm resize-none"
                  data-testid="custom-text-input"
                />
                <p className="text-xs text-muted-foreground font-serif">
                  {t(
                    "Nota: artigos personalizados não são elegíveis para devolução (excepto defeito de origem).",
                    "Note: personalised items are not eligible for return (except manufacturing defect).",
                  )}
                </p>
              </div>
            )}

            <div>
              <label className="font-archivo font-bold text-xs uppercase tracking-wider text-muted-foreground block mb-2">
                {t("Observações (opcional)", "Notes (optional)")}
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={500}
                rows={2}
                placeholder={t(
                  "Preferência de cor alternativa, indicações especiais...",
                  "Alternative colour preference, special instructions...",
                )}
                className="w-full px-3 py-2 bg-transparent border border-border focus:border-accent focus:outline-none font-mono text-xs resize-none"
                data-testid="product-notes-input"
              />
            </div>

            {formError && (
              <p className="text-xs font-mono text-destructive" data-testid="product-form-error">
                {formError}
              </p>
            )}
          </div>

          <button
            onClick={handleAddToCart}
            className="w-full mt-8 px-8 py-4 bg-accent text-accent-foreground border border-accent hover:bg-foreground hover:border-foreground hover:text-background active:scale-[0.98] transition-all duration-300 uppercase tracking-widest text-sm font-bold"
            data-testid="add-to-cart-button"
          >
            {t("Adicionar ao carrinho", "Add to cart")}
          </button>
        </motion.div>
      </div>
    </div>
  );
};

export default ProductDetail;
