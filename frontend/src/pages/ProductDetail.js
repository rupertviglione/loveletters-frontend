import React, { useState, useEffect, useMemo } from "react";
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
const SHIRT_COLORS = ["white", "beige", "fuchsia"];
const POSTER_SIZES = [
  "A6 postal – 10x15cm",
  "A4 – 21cm por 29,7cm",
  "A3 – 29,7 cm por 42,0cm",
];
const POSTER_DEFAULT_PRICES = {
  "A6 postal – 10x15cm": 10,
  "A4 – 21cm por 29,7cm": 25,
  "A3 – 29,7 cm por 42,0cm": 55,
};
const OTHER_COLOR = "outra";

const COLOR_LABELS = {
  white: "Branco",
  black: "Preto",
  red: "Vermelho",
  blue: "Azul",
  pink: "Rosa",
  yellow: "Amarelo",
  "ochre-brown": "Castanho ocre",
  beige: "Bege",
  fuchsia: "Fúcsia",
  [OTHER_COLOR]: "Outra cor",
};

const translateColor = (color) =>
  COLOR_LABELS[color] || (color ? color.charAt(0).toUpperCase() + color.slice(1) : "");

const resolveSizePrice = (product, size) => {
  const basePrice = Number(product?.price || 0);
  if (!product || !size) return basePrice;
  const map = product.size_prices || {};
  const direct = map[size] ?? map[size.replace(/\./g, "_")];
  if (direct !== undefined && direct !== null && Number(direct) > 0) {
    return Number(direct);
  }
  if ((product.category || "").toLowerCase() === "posters") {
    if (POSTER_DEFAULT_PRICES[size]) return POSTER_DEFAULT_PRICES[size];
    const lower = size.toLowerCase();
    if (lower.includes("a6")) return 10;
    if (lower.includes("a4")) return 25;
    if (lower.includes("a3")) return 55;
  }
  return basePrice;
};

const ProductDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { language } = useLanguage();
  const { addItem } = useCart();
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedSize, setSelectedSize] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [customColor, setCustomColor] = useState("");
  const [customText, setCustomText] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState("");
  const [activeImageIdx, setActiveImageIdx] = useState(0);

  useEffect(() => {
    const fetchProduct = async () => {
      try {
        setLoading(true);
        const productData = await getProduct(id);
        setProduct(productData);
        setActiveImageIdx(0);

        const cat = (productData.category || "").toLowerCase();
        const titleLower = `${productData.title_pt || ""} ${productData.title_en || ""}`.toLowerCase();
        const isNotebook = titleLower.includes("caderno") || titleLower.includes("notebook");
        const isPoster = cat === "posters";
        const isShirt = cat === "camisas";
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
          : isShirt
            ? SHIRT_COLORS
            : isApparel || isNotebook
              ? APPAREL_COLORS
              : [];

        setSelectedSize(availableSizes[0] || "");
        setSelectedColor(availableColors[0] || "");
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

  const activePrice = useMemo(
    () => resolveSizePrice(product, selectedSize),
    [product, selectedSize],
  );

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
          Produto não encontrado.
        </p>
        <button
          onClick={() => navigate("/shop")}
          className="px-8 py-4 bg-primary text-primary-foreground border border-primary hover:bg-accent hover:border-accent hover:text-accent-foreground transition-all duration-300 uppercase tracking-widest text-sm font-bold"
        >
          Voltar à loja
        </button>
      </div>
    );
  }

  const title = (language === "pt" ? product.title_pt : product.title_en) || product.title_pt;
  const description =
    (language === "pt" ? product.description_pt : product.description_en) ||
    product.description_pt;

  const cat = (product.category || "").toLowerCase();
  const titleLower = `${product.title_pt || ""} ${product.title_en || ""}`.toLowerCase();
  const isPoster = cat === "posters";
  const isShirt = cat === "camisas";
  const isNotebook = titleLower.includes("caderno") || titleLower.includes("notebook");
  const isApparel = ["tshirts", "camisas", "totebags"].includes(cat);
  const isOutOfStock = product.in_stock === false;

  const isCustomizable =
    Boolean(product.is_customizable) ||
    titleLower.includes("personalizar");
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
    : isShirt
      ? SHIRT_COLORS
      : isApparel || isNotebook
        ? APPAREL_COLORS
        : [];

  const hasVariableSizePrices =
    availableSizes.length > 1 &&
    new Set(availableSizes.map((s) => resolveSizePrice(product, s))).size > 1;

  const images = Array.isArray(product.images) ? product.images.filter(Boolean) : [];
  const mainImage = images[activeImageIdx] || images[0] || "";

  const handleAddToCart = () => {
    if (isOutOfStock) return;
    setFormError("");

    if (selectedColor === OTHER_COLOR && !customColor.trim()) {
      setFormError("Por favor indica a cor pretendida.");
      return;
    }

    if (isCustomizable && !customText.trim()) {
      setFormError("Por favor escreve o texto para personalização.");
      return;
    }

    const variant = {};
    if (selectedSize) variant.size = selectedSize;
    if (selectedColor) {
      variant.color =
        selectedColor === OTHER_COLOR
          ? `Outra: ${customColor.trim()}`
          : translateColor(selectedColor);
    }
    if (isCustomizable && customText.trim()) {
      variant.custom_text = customText.trim();
    }
    if (notes.trim()) {
      variant.notes = notes.trim();
    }

    addItem(product, Object.keys(variant).length > 0 ? variant : null, activePrice);
  };

  return (
    <div
      className="min-h-screen pt-24 md:pt-32"
      data-testid="product-detail-page"
    >
      <SEO
        title={title}
        description={description}
        image={mainImage}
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
          Voltar
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 border-t border-border">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6 }}
          className="flex flex-col border-b md:border-b-0 md:border-r border-border bg-muted"
        >
          <div className="relative aspect-square md:h-[calc(100vh-14rem)] overflow-hidden">
            <img
              src={mainImage}
              alt={title}
              className={`w-full h-full object-cover ${isOutOfStock ? "opacity-60 grayscale-[30%]" : ""}`}
            />
            {isOutOfStock && (
              <span className="absolute top-4 left-4 px-3 py-1 bg-foreground text-background text-xs font-mono font-bold uppercase tracking-widest">
                Esgotado
              </span>
            )}
          </div>
          {images.length > 1 && (
            <div className="flex gap-2 p-3 bg-background border-t border-border overflow-x-auto">
              {images.map((img, idx) => (
                <button
                  key={`${img}-${idx}`}
                  type="button"
                  onClick={() => setActiveImageIdx(idx)}
                  className={`w-16 h-16 shrink-0 border overflow-hidden ${
                    idx === activeImageIdx ? "border-accent ring-1 ring-accent" : "border-border opacity-70 hover:opacity-100"
                  }`}
                >
                  <img src={img} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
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
                {product.original_price && !hasVariableSizePrices && (
                  <span className="font-mono text-xl line-through text-muted-foreground">
                    {Number(product.original_price).toFixed(2)}€
                  </span>
                )}
                <span
                  className="font-mono text-3xl font-bold text-accent"
                  data-testid="product-price"
                >
                  {activePrice.toFixed(2)}€
                </span>
                {isOutOfStock && (
                  <span className="px-2.5 py-1 bg-muted text-muted-foreground text-xs font-mono uppercase tracking-wider">
                    Esgotado
                  </span>
                )}
              </div>

              {product.is_bundle && product.original_price && (
                <span className="inline-block px-3 py-1 bg-accent text-accent-foreground text-xs font-bold uppercase tracking-wider mb-6">
                  Conjunto - Poupa{" "}
                  {(Number(product.original_price) - activePrice).toFixed(2)}€
                </span>
              )}
            </div>

            <p className="font-fraunces text-base md:text-lg leading-relaxed whitespace-pre-line">
              {description}
            </p>

            {Array.isArray(product.bundle_items) && product.bundle_items.length > 0 && (
              <div className="border border-border p-4">
                <p className="font-archivo font-bold text-sm uppercase tracking-wider mb-3">
                  Inclui:
                </p>
                <ul className="space-y-2">
                  {product.bundle_items.map((item, index) => (
                    <li
                      key={item.id || item.title_pt || `bundle-${index}`}
                      className="font-fraunces text-sm flex items-center gap-2"
                    >
                      <span className="w-1 h-1 bg-accent rounded-full"></span>
                      {item.title_pt || item.title_en}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {availableSizes.length > 0 && (
              <div>
                <label className="font-archivo font-bold text-sm uppercase tracking-wider block mb-3">
                  {isPoster ? "Medida:" : "Tamanho:"}
                </label>
                <div className="flex flex-wrap gap-2">
                  {availableSizes.map((size) => {
                    const sizePrice = resolveSizePrice(product, size);
                    return (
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
                        {hasVariableSizePrices && (
                          <span className="ml-2 font-mono opacity-80">
                            · {sizePrice.toFixed(2).replace(/\.00$/, "")}€
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {isPoster && (
                  <p className="text-xs font-mono text-muted-foreground mt-2">
                    (*) Moldura não incluída.
                  </p>
                )}
              </div>
            )}

            {availableColors.length > 0 && (
              <div>
                <label className="font-archivo font-bold text-sm uppercase tracking-wider block mb-3">
                  Cor:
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
                      {translateColor(color)}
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
                      placeholder="Indica a cor pretendida (ex: verde seco, cinza...)"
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
                    Texto personalizado *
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
                  placeholder="Escreve aqui o texto que queres estampar na tua peça..."
                  className="w-full px-3 py-2 bg-background border border-border focus:border-accent focus:outline-none font-serif text-sm resize-none"
                  data-testid="custom-text-input"
                />
                <p className="text-xs text-muted-foreground font-serif">
                  Nota: artigos personalizados não são elegíveis para devolução (excepto defeito de origem).
                </p>
              </div>
            )}

            <div>
              <label className="font-archivo font-bold text-xs uppercase tracking-wider text-muted-foreground block mb-2">
                Observações (opcional)
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Preferência de cor alternativa, tamanhos num conjunto, indicações especiais..."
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
            disabled={isOutOfStock}
            className="w-full mt-8 px-8 py-4 bg-accent text-accent-foreground border border-accent hover:bg-foreground hover:border-foreground hover:text-background active:scale-[0.98] transition-all duration-300 uppercase tracking-widest text-sm font-bold disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-accent disabled:hover:border-accent"
            data-testid="add-to-cart-button"
          >
            {isOutOfStock ? "Produto esgotado" : "Adicionar ao carrinho"}
          </button>
        </motion.div>
      </div>
    </div>
  );
};

export default ProductDetail;