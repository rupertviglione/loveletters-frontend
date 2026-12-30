import React, { useState, useEffect, useMemo } from "react";
import { getProducts } from "@/services/api";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSiteConfig } from "@/contexts/SiteConfigContext";
import ProductCard from "@/components/ProductCard";
import SEO from "@/components/SEO";
import { motion } from "framer-motion";
import {
  normalizeCategories,
  normalizeCollections,
  normalizePageContent,
} from "@/utils/storeDefaults";

const SHOP_STATE_KEY = "shop_browse_state";
const SHOP_RESTORE_SCROLL_KEY = "shop_restore_scroll";

const legacySubcategoryMatchers = {
  "o-poema-e-tu": ["o poema e tu"],
  "era-uma-vez": ["era uma vez"],
  "write-that-love-letter": ["write that love letter"],
  "dare-to": ["dare to"],
};

const readSavedShopState = () => {
  try {
    const raw = sessionStorage.getItem(SHOP_STATE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const Shop = () => {
  const { t } = useLanguage();
  const { config } = useSiteConfig();

  const visibleCategories = useMemo(
    () =>
      normalizeCategories(config?.categories).filter(
        (c) => c.visible !== false,
      ),
    [config?.categories],
  );
  const visibleCollections = useMemo(
    () =>
      normalizeCollections(config?.collections).filter(
        (c) => c.visible !== false,
      ),
    [config?.collections],
  );
  const content = useMemo(
    () => normalizePageContent(config?.page_content),
    [config?.page_content],
  );

  const saved = readSavedShopState();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState(() => {
    if (
      saved.category &&
      visibleCategories.some((c) => c.id === saved.category)
    ) {
      return saved.category;
    }
    return visibleCategories[0]?.id || "tshirts";
  });
  const [selectedCollection, setSelectedCollection] = useState(
    saved.collection || "",
  );

  // Se a categoria seleccionada for ocultada no backoffice, salta para a primeira visível
  useEffect(() => {
    if (
      visibleCategories.length > 0 &&
      !visibleCategories.some((c) => c.id === selectedCategory)
    ) {
      setSelectedCategory(visibleCategories[0].id);
      setSelectedCollection("");
    }
  }, [visibleCategories, selectedCategory]);

  // Se a colecção seleccionada for ocultada ou apagada no backoffice, limpa a selecção
  useEffect(() => {
    if (
      selectedCollection &&
      visibleCollections.length > 0 &&
      !visibleCollections.some((c) => c.id === selectedCollection)
    ) {
      setSelectedCollection("");
    }
  }, [visibleCollections, selectedCollection]);

  const activeCategoryObj = useMemo(
    () =>
      visibleCategories.find((c) => c.id === selectedCategory) ||
      visibleCategories[0],
    [visibleCategories, selectedCategory],
  );
  const hasCollections =
    Boolean(activeCategoryObj?.has_collections) &&
    visibleCollections.length > 0;

  useEffect(() => {
    const fetchProducts = async () => {
      try {
        setLoading(true);
        const productsData = await getProducts(selectedCategory);
        setProducts(productsData);
      } catch (error) {
        if (process.env.NODE_ENV !== "production") {
          console.error("Error fetching products:", error);
        }
      } finally {
        setLoading(false);
      }
    };

    fetchProducts();
  }, [selectedCategory]);

  useEffect(() => {
    if (!hasCollections) {
      setSelectedCollection("");
    }
  }, [hasCollections]);

  useEffect(() => {
    try {
      const prev = readSavedShopState();
      sessionStorage.setItem(
        SHOP_STATE_KEY,
        JSON.stringify({
          ...prev,
          category: selectedCategory,
          collection: selectedCollection,
        }),
      );
    } catch {
      // ignore
    }
  }, [selectedCategory, selectedCollection]);

  // Restaurar scroll ao voltar de um produto
  useEffect(() => {
    if (loading) return;
    if (sessionStorage.getItem(SHOP_RESTORE_SCROLL_KEY) !== "1") return;
    sessionStorage.removeItem(SHOP_RESTORE_SCROLL_KEY);
    const state = readSavedShopState();
    const y = Number(state.scrollY || 0);
    if (y > 0) {
      requestAnimationFrame(() => {
        setTimeout(() => window.scrollTo(0, y), 40);
      });
    }
  }, [loading]);

  const handleProductClickCapture = () => {
    try {
      sessionStorage.setItem(
        SHOP_STATE_KEY,
        JSON.stringify({
          category: selectedCategory,
          collection: selectedCollection,
          scrollY: Math.round(window.scrollY),
        }),
      );
      sessionStorage.setItem(SHOP_RESTORE_SCROLL_KEY, "1");
    } catch {
      // ignore
    }
  };

  const handleSelectCategory = (catId) => {
    setSelectedCategory(catId);
    try {
      sessionStorage.removeItem(SHOP_RESTORE_SCROLL_KEY);
    } catch {
      // ignore
    }
  };

  const filteredProducts =
    hasCollections && selectedCollection
      ? products.filter((product) => {
          if (product.subcategory) {
            return product.subcategory === selectedCollection;
          }

          const searchableTitle =
            `${product.title_pt || ""} ${product.title_en || ""}`.toLowerCase();
          const matchers = legacySubcategoryMatchers[selectedCollection] || [];
          return matchers.some((matcher) => searchableTitle.includes(matcher));
        })
      : products;

  const shouldShowProductGrid = !hasCollections || Boolean(selectedCollection);

  return (
    <div
      className="min-h-screen pt-16 md:pt-20 overflow-x-hidden"
      data-testid="shop-page"
    >
      <SEO
        title="Loja"
        description="Descobre as colecções Love Letters. T-shirts, camisas, tote bags, posters, complementos e conjuntos com poesia que se veste."
        url="/shop"
      />
      <div className="border-b border-border py-6 md:py-12 px-4 md:px-8 lg:px-12">
        <h1 className="font-syne font-extrabold text-4xl md:text-7xl uppercase tracking-tight leading-none mb-4 md:mb-6">
          {content.shop_title || t("LOJA", "SHOP")}
        </h1>
        {content.shop_subtitle && (
          <p className="font-serif text-base md:text-lg text-muted-foreground italic max-w-2xl">
            {content.shop_subtitle}
          </p>
        )}
      </div>

      {/* Filter buttons */}
      <div className="border-b border-border py-3 md:py-4 px-4 md:px-8 lg:px-12 overflow-x-auto scrollbar-hide">
        <div className="flex gap-2 md:gap-3 flex-wrap md:flex-nowrap">
          {visibleCategories.map((category) => (
            <button
              key={category.id}
              onClick={() => handleSelectCategory(category.id)}
              className={`px-3 md:px-5 py-1.5 md:py-2 border uppercase tracking-wider md:tracking-widest text-[10px] md:text-xs font-bold transition-all duration-300 whitespace-nowrap hover:scale-[1.02] active:scale-[0.98] ${
                selectedCategory === category.id
                  ? "bg-accent text-white border-accent"
                  : "bg-transparent border-border hover:border-accent hover:text-accent"
              }`}
              data-testid={`category-filter-${category.id}`}
            >
              {category.label}
            </button>
          ))}
        </div>
      </div>

      {hasCollections && (
        <div className="border-b border-border py-3 md:py-4 px-4 md:px-8 lg:px-12 overflow-x-auto scrollbar-hide">
          {!selectedCollection ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-5">
              {visibleCollections.map((subcategory) => (
                <button
                  key={subcategory.id}
                  onClick={() => setSelectedCollection(subcategory.id)}
                  className="group text-left"
                  data-testid={`collection-image-${subcategory.id}`}
                >
                  <div className="aspect-[4/5] border border-border overflow-hidden mb-2 bg-muted flex items-center justify-center">
                    {subcategory.image ? (
                      <img
                        src={subcategory.image}
                        alt={subcategory.label}
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <span className="font-courier text-xs uppercase tracking-widest text-muted-foreground px-3 text-center">
                        {subcategory.label}
                      </span>
                    )}
                  </div>
                  <p className="font-bold text-xs md:text-sm tracking-wider">
                    {subcategory.label}
                  </p>
                </button>
              ))}
            </div>
          ) : (
            <button
              onClick={() => setSelectedCollection("")}
              className="px-3 md:px-5 py-1.5 md:py-2 border tracking-wide text-[10px] md:text-xs font-bold transition-all duration-300 whitespace-nowrap hover:scale-[1.02] active:scale-[0.98] bg-transparent border-border hover:border-foreground hover:text-foreground"
              data-testid="collection-back-button"
            >
              {t("← Voltar às colecções", "← Back to collections")}
            </button>
          )}
        </div>
      )}

      {(activeCategoryObj?.intro_title || activeCategoryObj?.intro_text) && (
        <motion.div
          key={activeCategoryObj.id}
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-secondary/30 border-b border-border py-4 md:py-6 px-4 md:px-8 lg:px-12"
        >
          <div className="max-w-3xl">
            {activeCategoryObj.intro_title && (
              <h2 className="font-courier font-bold text-base md:text-xl uppercase mb-1">
                {activeCategoryObj.intro_title}
              </h2>
            )}
            {activeCategoryObj.intro_text && (
              <p className="font-serif text-sm md:text-base italic text-muted-foreground whitespace-pre-line">
                {activeCategoryObj.intro_text}
              </p>
            )}
          </div>
        </motion.div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-24">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-accent"></div>
        </div>
      ) : shouldShowProductGrid ? (
        <div className="max-w-[1400px] mx-auto px-4 md:px-8 py-8 md:py-12">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
            {filteredProducts.map((product) => (
              <div
                key={product.id}
                onClickCapture={handleProductClickCapture}
                className={`relative ${product.in_stock === false ? "opacity-75" : ""}`}
              >
                <ProductCard product={product} />
                {product.in_stock === false && (
                  <span className="pointer-events-none absolute top-2 left-2 z-10 px-2 py-0.5 bg-foreground text-background text-[10px] font-mono font-bold uppercase tracking-widest">
                    Esgotado
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="text-center py-20 px-4">
          <p className="font-serif text-lg text-muted-foreground italic">
            {t(
              "Escolhe uma colecção para veres os produtos.",
              "Choose a collection to see products.",
            )}
          </p>
        </div>
      )}

      {!loading && shouldShowProductGrid && filteredProducts.length === 0 && (
        <div className="text-center py-24 px-4">
          <p className="font-serif text-xl text-muted-foreground italic">
            {t("Nenhum produto encontrado.", "No products found.")}
          </p>
        </div>
      )}

      <style>{`
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}</style>
    </div>
  );
};

export default Shop;
