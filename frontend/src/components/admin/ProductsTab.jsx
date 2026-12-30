import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import {
  Plus,
  Edit,
  Trash2,
  Copy,
  Search,
  X,
  Sparkles,
  Eye,
  EyeOff,
  Image as ImageIcon,
  CheckSquare,
  Square,
  Layers,
  ArrowLeft,
  Loader,
} from "lucide-react";
import {
  adminGetProducts,
  adminGetSettings,
  adminUpdateProduct,
  adminBulkUpdateProducts,
  adminDeleteProduct,
  formatApiError,
} from "@/services/api";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_COLLECTIONS,
  normalizeCategories,
  normalizeCollections,
} from "@/utils/storeDefaults";
import ProductForm from "./ProductForm";
import ConfirmDialog from "@/components/ConfirmDialog";

const SCROLL_STORAGE_KEY = "admin_products_scroll_y";
const FILTERS_STORAGE_KEY = "admin_products_filters";

const ADULT_SIZES = ["S", "M", "L", "XL", "XXL"];
const KIDS_SIZES = ["2-4", "4-6", "6-8", "8-10", "10-12", "12-14"];
const POSTER_SIZES = [
  "A6 postal – 10x15cm",
  "A4 – 21cm por 29,7cm",
  "A3 – 29,7 cm por 42,0cm",
];
const POSTER_PRICES = {
  "A6 postal – 10x15cm": 10,
  "A4 – 21cm por 29,7cm": 25,
  "A3 – 29,7 cm por 42,0cm": 55,
};
const TSHIRT_COLORS = [
  "white",
  "black",
  "red",
  "blue",
  "pink",
  "yellow",
  "ochre-brown",
];
const SHIRT_COLORS = ["white", "beige", "fuchsia"];





const readSavedFilters = () => {
  try {
    const raw = sessionStorage.getItem(FILTERS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const formatPriceLabel = (product) => {
  const vals = Object.values(product?.size_prices || {})
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  if (vals.length > 1) {
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    if (min !== max) return `€${min.toFixed(2)} – €${max.toFixed(2)}`;
  }
  return `€${Number(product?.price || 0).toFixed(2)}`;
};

const ProductsTab = ({ token }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const pushedFormRef = useRef(false);

  const editId = searchParams.get("edit");
  const isNewMode = searchParams.get("new") === "1";
  const showProductForm = Boolean(editId || isNewMode);

  const initialFilters = useMemo(() => readSavedFilters(), []);
  const [products, setProducts] = useState([]);
  const [dynamicCategories, setDynamicCategories] = useState(() =>
    DEFAULT_CATEGORIES.map((c) => ({ ...c })),
  );
  const [dynamicCollections, setDynamicCollections] = useState(() =>
    DEFAULT_COLLECTIONS.map((c) => ({ ...c })),
  );

  const subcategoryLabels = useMemo(
    () =>
      dynamicCollections.reduce((acc, item) => {
        acc[item.id] = item.label;
        return acc;
      }, {}),
    [dynamicCollections],
  );

  const categoryTabs = useMemo(
    () => [
      { id: "all", label: "Todos" },
      ...dynamicCategories.map((c) => ({ id: c.id, label: c.label })),
      { id: "rascunhos", label: "Rascunhos" },
    ],
    [dynamicCategories],
  );

  const categoryLabels = useMemo(
    () =>
      categoryTabs.reduce((acc, item) => {
        acc[item.id] = item.label;
        return acc;
      }, {}),
    [categoryTabs],
  );
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [duplicateDraft, setDuplicateDraft] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [confirmKidsAll, setConfirmKidsAll] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState(
    initialFilters.category || "all",
  );
  const [selectedCollection, setSelectedCollection] = useState(
    initialFilters.collection || "all",
  );
  const [statusFilter, setStatusFilter] = useState(
    initialFilters.status || "all",
  );
  const [searchQuery, setSearchQuery] = useState(initialFilters.search || "");
  const [sortBy, setSortBy] = useState(initialFilters.sort || "order");

  // Selecção múltipla e painel de edição em massa
  const [selectedIds, setSelectedIds] = useState([]);
  const [showBulkPanel, setShowBulkPanel] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkPrice, setBulkPrice] = useState("");
  const [bulkCollection, setBulkCollection] = useState("");

  useEffect(() => {
    try {
      sessionStorage.setItem(
        FILTERS_STORAGE_KEY,
        JSON.stringify({
          category: selectedCategory,
          collection: selectedCollection,
          status: statusFilter,
          search: searchQuery,
          sort: sortBy,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [selectedCategory, selectedCollection, statusFilter, searchQuery, sortBy]);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminGetProducts(token);
      setProducts(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error("Erro a carregar produtos");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    let mounted = true;
    adminGetSettings(token)
      .then((data) => {
        if (mounted && data) {
          setDynamicCategories(normalizeCategories(data.categories));
          setDynamicCollections(normalizeCollections(data.collections));
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [token]);

  // Restaurar a posição exacta do scroll ao regressar à lista
  useEffect(() => {
    if (showProductForm || loading) return;
    const savedY = sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (savedY !== null) {
      sessionStorage.removeItem(SCROLL_STORAGE_KEY);
      const y = parseInt(savedY, 10);
      if (Number.isFinite(y) && y > 0) {
        requestAnimationFrame(() => {
          setTimeout(() => window.scrollTo(0, y), 30);
        });
      }
    }
  }, [showProductForm, loading]);

  const saveListScroll = () => {
    try {
      sessionStorage.setItem(SCROLL_STORAGE_KEY, String(Math.round(window.scrollY)));
    } catch {
      // ignore
    }
  };

  const openEditForm = (product) => {
    saveListScroll();
    setDuplicateDraft(null);
    pushedFormRef.current = true;
    setSearchParams({ tab: "products", edit: product.id });
  };

  const openNewForm = () => {
    saveListScroll();
    setDuplicateDraft(null);
    pushedFormRef.current = true;
    setSearchParams({ tab: "products", new: "1" });
  };

  const openDuplicateForm = (product) => {
    saveListScroll();
    const { id, created_at, updated_at, ...rest } = product;
    setDuplicateDraft({
      ...rest,
      id: null,
      title_pt: `${product.title_pt || "Produto"} (Cópia)`,
    });
    pushedFormRef.current = true;
    setSearchParams({ tab: "products", new: "1", dup: "1" });
  };

  const closeForm = () => {
    setDuplicateDraft(null);
    if (pushedFormRef.current) {
      pushedFormRef.current = false;
      navigate(-1);
    } else {
      setSearchParams({ tab: "products" }, { replace: true });
    }
  };

  const editingProduct = useMemo(() => {
    if (editId) {
      return products.find((p) => p.id === editId) || null;
    }
    if (isNewMode) {
      return duplicateDraft;
    }
    return null;
  }, [editId, isNewMode, products, duplicateDraft]);

  const countsByCategory = useMemo(() => {
    const counts = { all: products.length };
    for (const p of products) {
      const cat = p.category || "outros";
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = products.filter((product) => {
      if (selectedCategory !== "all" && product.category !== selectedCategory) {
        return false;
      }
      if (
        selectedCollection !== "all" &&
        product.subcategory !== selectedCollection
      ) {
        return false;
      }
      const isHidden =
        Boolean(product.hidden) || product.category === "rascunhos";
      const isOut = product.in_stock === false;
      if (statusFilter === "visible" && isHidden) return false;
      if (statusFilter === "hidden" && !isHidden) return false;
      if (statusFilter === "out_of_stock" && !isOut) return false;

      if (q) {
        const haystack = `${product.title_pt || ""} ${product.description_pt || ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    if (sortBy === "order") {
      sorted.sort((a, b) => {
        const oa = Number(a.sort_order ?? 1000);
        const ob = Number(b.sort_order ?? 1000);
        if (oa !== ob) return oa - ob;
        return (a.title_pt || "").localeCompare(b.title_pt || "", "pt");
      });
    } else if (sortBy === "title") {
      sorted.sort((a, b) =>
        (a.title_pt || "").localeCompare(b.title_pt || "", "pt"),
      );
    } else if (sortBy === "price_asc") {
      sorted.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    } else if (sortBy === "price_desc") {
      sorted.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
    }
    return sorted;
  }, [
    products,
    selectedCategory,
    selectedCollection,
    statusFilter,
    searchQuery,
    sortBy,
  ]);

  const visibleIds = useMemo(
    () => filteredProducts.map((p) => p.id),
    [filteredProducts],
  );
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const runBulkUpdate = async (payload, successMsg) => {
    setBulkBusy(true);
    try {
      const res = await adminBulkUpdateProducts(token, payload);
      toast.success(
        successMsg || `${res?.modified ?? 0} produto(s) actualizado(s)!`,
      );
      setSelectedIds([]);
      setShowBulkPanel(false);
      setBulkPrice("");
      setBulkCollection("");
      await fetchProducts();
    } catch (err) {
      toast.error(formatApiError(err, "Erro ao aplicar alteração em massa."));
    } finally {
      setBulkBusy(false);
    }
  };

  const handleActivateKidsAllTshirts = async () => {
    setConfirmKidsAll(false);
    await runBulkUpdate(
      {
        category: "tshirts",
        sizes: [...ADULT_SIZES, ...KIDS_SIZES],
      },
      "Tamanhos de adulto + criança activados em todas as T-shirts!",
    );
  };

  const handleQuickToggle = async (product, field) => {
    setBusyId(product.id);
    const nextValue =
      field === "hidden"
        ? !Boolean(product.hidden)
        : !(product.in_stock !== false);
    const payload = {
      ...product,
      title_pt: product.title_pt || product.title_en || "Produto",
      title_en: product.title_en || product.title_pt || "Produto",
      description_pt: product.description_pt || product.description_en || "",
      description_en: product.description_en || product.description_pt || "",
      [field]: nextValue,
    };
    try {
      await adminUpdateProduct(token, product.id, payload);
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, [field]: nextValue } : p)),
      );
      toast.success(
        field === "hidden"
          ? nextValue
            ? "Produto ocultado na loja."
            : "Produto visível na loja."
          : nextValue
            ? "Marcado como em stock."
            : "Marcado como esgotado.",
      );
    } catch {
      toast.error("Erro ao actualizar estado do produto.");
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    const id = pendingDelete?.id;
    setPendingDelete(null);
    if (!id) return;
    try {
      await adminDeleteProduct(token, id);
      setSelectedIds((prev) => prev.filter((item) => item !== id));
      toast.success("Produto eliminado.");
      fetchProducts();
    } catch (err) {
      toast.error("Erro ao eliminar produto");
    }
  };

  if (loading && products.length === 0) {
    return (
      <div className="text-center py-12">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-accent"></div>
        <p className="mt-4 text-gray-600">A carregar...</p>
      </div>
    );
  }

  if (showProductForm) {
    if (editId && !editingProduct) {
      return (
        <div className="text-center py-12 space-y-3">
          <p className="text-gray-500">Produto não encontrado.</p>
          <button
            type="button"
            onClick={closeForm}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
          >
            <ArrowLeft size={16} /> Voltar à lista de produtos
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={closeForm}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-600 hover:text-accent transition-colors"
        >
          <ArrowLeft size={16} /> Voltar à lista de produtos
        </button>

        <ProductForm
          key={editId || (duplicateDraft ? "dup" : "new")}
          product={editingProduct}
          categories={dynamicCategories}
          collections={dynamicCollections}
          token={token}
          onSave={async () => {
            closeForm();
            await fetchProducts();
          }}
          onCancel={closeForm}
        />
      </div>
    );
  }

  const selectedCategoryObj = dynamicCategories.find(
    (c) => c.id === selectedCategory,
  );
  const showCollectionFilter =
    selectedCategory === "all" ||
    Boolean(selectedCategoryObj?.has_collections) ||
    ["tshirts", "totebags"].includes(selectedCategory);
  const tshirtsCount = countsByCategory.tshirts || 0;

  return (
    <div>
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-5">
        <div>
          <h2 className="text-xl font-syne font-bold">
            Produtos ({products.length})
          </h2>
          <p className="text-xs text-gray-500">
            Gere o catálogo, selecciona vários artigos para editar em massa ou altera estados num clique.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tshirtsCount > 0 &&
            (selectedCategory === "tshirts" || selectedCategory === "all") && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setConfirmKidsAll(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-900 rounded-md hover:bg-amber-100 transition-colors disabled:opacity-50"
              >
                <Layers size={15} />
                Activar tamanhos criança em todas as T-shirts ({tshirtsCount})
              </button>
            )}

          <button
            onClick={openNewForm}
            className="inline-flex items-center justify-center gap-2 bg-accent text-white text-sm font-semibold px-4 py-2 rounded-md hover:bg-red-700 transition-colors"
            data-testid="add-product-button"
          >
            <Plus size={18} />
            <span>Adicionar produto</span>
          </button>
        </div>
      </div>

      {/* Separadores por Categoria */}
      <div className="flex flex-wrap gap-1.5 mb-4 pb-3 border-b border-gray-200">
        {categoryTabs.map((tab) => {
          const count = countsByCategory[tab.id] || 0;
          const active = selectedCategory === tab.id;
          const tabHasCollections =
            tab.id === "all" ||
            Boolean(
              dynamicCategories.find((c) => c.id === tab.id)?.has_collections,
            ) ||
            ["tshirts", "totebags"].includes(tab.id);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSelectedCategory(tab.id);
                setSelectedIds([]);
                if (!tabHasCollections) {
                  setSelectedCollection("all");
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                active
                  ? "bg-accent text-white"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 rounded-full text-[10px] ${
                  active ? "bg-white/20 text-white" : "bg-white text-gray-600"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Barra de Pesquisa, Filtros e Ordenação */}
      <div className="flex flex-col sm:flex-row flex-wrap gap-3 mb-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar produto..."
            className="w-full pl-9 pr-8 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              aria-label="Limpar pesquisa"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {showCollectionFilter && (
          <select
            value={selectedCollection}
            onChange={(e) => setSelectedCollection(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <option value="all">Todas as colecções</option>
            {dynamicCollections.map((sub) => (
              <option key={sub.id} value={sub.id}>
                {sub.label}
              </option>
            ))}
          </select>
        )}

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-accent"
        >
          <option value="all">Todos os estados</option>
          <option value="visible">Visíveis na loja</option>
          <option value="hidden">Ocultos / Rascunhos</option>
          <option value="out_of_stock">Esgotados</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="px-3 py-2 text-sm border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-accent"
        >
          <option value="order">Ordem da loja</option>
          <option value="recent">Mais recentes</option>
          <option value="title">Nome (A–Z)</option>
          <option value="price_asc">Preço: menor → maior</option>
          <option value="price_desc">Preço: maior → menor</option>
        </select>
      </div>

      {/* Barra de Selecção Múltipla */}
      {filteredProducts.length > 0 && (
        <div className="mb-4 p-3 rounded-lg border border-gray-200 bg-gray-50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 hover:text-accent"
              >
                {allVisibleSelected ? (
                  <CheckSquare size={16} className="text-accent" />
                ) : (
                  <Square size={16} />
                )}
                {allVisibleSelected
                  ? `Desmarcar todos (${visibleIds.length})`
                  : `Selecionar todos os visíveis (${visibleIds.length})`}
              </button>

              {selectedIds.length > 0 && (
                <span className="text-xs font-bold text-accent">
                  {selectedIds.length} selecionado(s)
                </span>
              )}
            </div>

            {selectedIds.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkPanel((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-gray-900 text-white rounded-md hover:bg-gray-800"
                >
                  <Layers size={14} />
                  {showBulkPanel
                    ? "Fechar edição em massa"
                    : "Editar selecionados em massa"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds([]);
                    setShowBulkPanel(false);
                  }}
                  className="text-xs text-gray-500 hover:text-gray-800 underline"
                >
                  Limpar
                </button>
              </div>
            )}
          </div>

          {selectedIds.length > 0 && showBulkPanel && (
            <div className="pt-3 border-t border-gray-200 space-y-4">
              {bulkBusy && (
                <div className="flex items-center gap-2 text-xs text-accent font-medium">
                  <Loader size={14} className="animate-spin" /> A aplicar aos{" "}
                  {selectedIds.length} produtos...
                </div>
              )}

              {/* Tamanhos em massa */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  Aplicar tamanhos aos {selectedIds.length} selecionados
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulkUpdate({
                        product_ids: selectedIds,
                        sizes: [...ADULT_SIZES],
                      })
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-gray-300 rounded hover:border-accent"
                  >
                    Adulto (S–XXL)
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulkUpdate({
                        product_ids: selectedIds,
                        sizes: [...KIDS_SIZES],
                      })
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-gray-300 rounded hover:border-accent"
                  >
                    Criança (2-4 a 12-14)
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulkUpdate({
                        product_ids: selectedIds,
                        sizes: [...ADULT_SIZES, ...KIDS_SIZES],
                      })
                    }
                    className="px-2.5 py-1.5 text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-900 rounded hover:bg-amber-100"
                  >
                    Adulto + Criança
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulkUpdate({
                        product_ids: selectedIds,
                        sizes: [...POSTER_SIZES],
                        size_prices: { ...POSTER_PRICES },
                        price: 10,
                      })
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-gray-300 rounded hover:border-accent"
                  >
                    Posters (A6 10€ / A4 25€ / A3 55€)
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulkUpdate({ product_ids: selectedIds, sizes: [] })
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-red-200 text-red-700 rounded hover:bg-red-50"
                  >
                    Sem tamanhos
                  </button>
                </div>
              </div>

              {/* Cores em massa */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  Aplicar cores
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulkUpdate({
                        product_ids: selectedIds,
                        colors: [...TSHIRT_COLORS],
                      })
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-gray-300 rounded hover:border-accent"
                  >
                    Paleta T-shirts
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulkUpdate({
                        product_ids: selectedIds,
                        colors: [...SHIRT_COLORS],
                      })
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-gray-300 rounded hover:border-accent"
                  >
                    Camisas (Branco / Bege / Fúcsia)
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      runBulkUpdate({ product_ids: selectedIds, colors: [] })
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-red-200 text-red-700 rounded hover:bg-red-50"
                  >
                    Sem cores
                  </button>
                </div>
              </div>

              {/* Visibilidade, Stock, Preço e Colecção */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-gray-200">
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                    Visibilidade & Stock
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        runBulkUpdate({ product_ids: selectedIds, hidden: false })
                      }
                      className="px-2.5 py-1 text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 rounded"
                    >
                      Mostrar
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        runBulkUpdate({ product_ids: selectedIds, hidden: true })
                      }
                      className="px-2.5 py-1 text-xs bg-gray-200 text-gray-800 rounded"
                    >
                      Ocultar
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        runBulkUpdate({ product_ids: selectedIds, in_stock: true })
                      }
                      className="px-2.5 py-1 text-xs bg-white border border-gray-300 rounded"
                    >
                      Em stock
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        runBulkUpdate({ product_ids: selectedIds, in_stock: false })
                      }
                      className="px-2.5 py-1 text-xs bg-amber-100 border border-amber-300 text-amber-900 rounded"
                    >
                      Esgotado
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                    Definir preço (€)
                  </p>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={bulkPrice}
                      onChange={(e) => setBulkPrice(e.target.value)}
                      placeholder="Ex: 25.00"
                      className="w-28 px-2 py-1 text-xs bg-white border border-gray-300 rounded"
                    />
                    <button
                      type="button"
                      disabled={bulkBusy || !bulkPrice}
                      onClick={() => {
                        const parsed = parseFloat(bulkPrice.replace(",", "."));
                        if (!Number.isFinite(parsed) || parsed <= 0) {
                          toast.error("Indica um preço válido.");
                          return;
                        }
                        runBulkUpdate({
                          product_ids: selectedIds,
                          price: parsed,
                        });
                      }}
                      className="px-3 py-1 text-xs font-semibold bg-accent text-white rounded disabled:opacity-40"
                    >
                      Aplicar
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                    Mover para colecção
                  </p>
                  <div className="flex gap-1.5">
                    <select
                      value={bulkCollection}
                      onChange={(e) => setBulkCollection(e.target.value)}
                      className="flex-1 px-2 py-1 text-xs bg-white border border-gray-300 rounded"
                    >
                      <option value="">Escolher...</option>
                      {dynamicCollections.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={bulkBusy || !bulkCollection}
                      onClick={() =>
                        runBulkUpdate({
                          product_ids: selectedIds,
                          set_subcategory: bulkCollection,
                        })
                      }
                      className="px-3 py-1 text-xs font-semibold bg-accent text-white rounded disabled:opacity-40"
                    >
                      Aplicar
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Lista de Produtos */}
      <div className="grid gap-3">
        {filteredProducts.map((product) => {
          const isHidden =
            Boolean(product.hidden) || product.category === "rascunhos";
          const isOut = product.in_stock === false;
          const isCustom = Boolean(product.is_customizable);
          const photoCount = Array.isArray(product.images)
            ? product.images.length
            : 0;
          const isBusy = busyId === product.id;
          const isSelected = selectedIds.includes(product.id);

          return (
            <div
              key={product.id}
              className={`flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 p-4 border rounded-lg transition-shadow hover:shadow-md ${
                isSelected
                  ? "border-accent bg-red-50/30"
                  : isHidden
                    ? "bg-gray-50/80 border-gray-200 opacity-80"
                    : "bg-white border-gray-200"
              }`}
            >
              {/* Checkbox selecção em massa */}
              <button
                type="button"
                onClick={() => toggleSelectOne(product.id)}
                className="self-start sm:self-center text-gray-400 hover:text-accent shrink-0"
                aria-label={`Selecionar ${product.title_pt}`}
              >
                {isSelected ? (
                  <CheckSquare size={18} className="text-accent" />
                ) : (
                  <Square size={18} />
                )}
              </button>

              {/* Miniatura */}
              <button
                type="button"
                onClick={() => openEditForm(product)}
                className="relative w-20 h-20 rounded-md overflow-hidden bg-gray-100 border border-gray-200 shrink-0 flex items-center justify-center text-left"
              >
                {photoCount > 0 ? (
                  <img
                    src={product.images[0]}
                    alt={product.title_pt}
                    className={`w-full h-full object-cover ${isOut ? "opacity-50 grayscale" : ""}`}
                  />
                ) : (
                  <ImageIcon size={24} className="text-gray-300" />
                )}
                {photoCount > 1 && (
                  <span className="absolute bottom-1 right-1 bg-black/75 text-white text-[10px] font-mono px-1.5 py-0.5 rounded">
                    +{photoCount - 1}
                  </span>
                )}
              </button>

              {/* Detalhes (clicar no título também abre para editar) */}
              <div
                className="flex-1 min-w-0 cursor-pointer"
                onClick={() => openEditForm(product)}
              >
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <h3 className="font-bold text-base truncate hover:text-accent transition-colors">
                    {product.title_pt}
                  </h3>

                  {isHidden && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-gray-200 text-gray-700">
                      <EyeOff size={11} /> Oculto
                    </span>
                  )}

                  {isOut && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800">
                      Esgotado
                    </span>
                  )}

                  {isCustom && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-red-100 text-accent">
                      <Sparkles size={11} /> Personalizar ({product.max_chars || 120} car.)
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 mb-1.5">
                  <span className="px-2 py-0.5 bg-gray-100 rounded font-medium">
                    {categoryLabels[product.category] || product.category}
                  </span>
                  {product.subcategory && (
                    <span className="px-2 py-0.5 bg-amber-50 text-amber-900 border border-amber-200 rounded font-medium">
                      {subcategoryLabels[product.subcategory] ||
                        product.subcategory}
                    </span>
                  )}
                  {product.variants?.sizes?.length > 0 && (
                    <span className="text-gray-400">
                      · {product.variants.sizes.length} tamanhos/medidas
                    </span>
                  )}
                  {product.sort_order != null && product.sort_order !== 1000 && (
                    <span className="text-gray-400 font-mono">
                      · #{product.sort_order}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {product.original_price && (
                    <span className="text-xs line-through text-gray-400 font-mono">
                      €{Number(product.original_price).toFixed(2)}
                    </span>
                  )}
                  <span className="text-accent font-bold font-mono">
                    {formatPriceLabel(product)}
                  </span>
                </div>
              </div>

              {/* Acções rápidas */}
              <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-center shrink-0">
                {product.category !== "rascunhos" && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleQuickToggle(product, "hidden")}
                    className={`p-1.5 rounded-md border transition-colors ${
                      isHidden
                        ? "border-gray-300 bg-gray-100 text-gray-600 hover:bg-gray-200"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    }`}
                    title={isHidden ? "Mostrar na loja" : "Ocultar na loja"}
                  >
                    {isHidden ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleQuickToggle(product, "in_stock")}
                  className={`px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                    isOut
                      ? "border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200"
                      : "border-gray-200 bg-white text-gray-600 hover:bg-gray-100"
                  }`}
                  title={
                    isOut ? "Marcar como em stock" : "Marcar como esgotado"
                  }
                >
                  {isOut ? "Esgotado" : "Em stock"}
                </button>

                <button
                  type="button"
                  onClick={() => openDuplicateForm(product)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-md transition-colors"
                  title="Duplicar produto"
                >
                  <Copy size={14} />
                  <span className="hidden lg:inline">Duplicar</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEditForm(product)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors"
                  title="Editar produto"
                  aria-label="Editar produto"
                >
                  <Edit size={14} />
                  <span className="hidden lg:inline">Editar</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPendingDelete({
                      id: product.id,
                      name: product.title_pt,
                    })
                  }
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-md transition-colors"
                  title="Eliminar produto"
                  aria-label="Eliminar produto"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          );
        })}

        {filteredProducts.length === 0 && (
          <div className="text-center py-12 border border-dashed border-gray-300 rounded-lg">
            <p className="text-gray-500 italic mb-2">
              Nenhum produto encontrado com estes filtros.
            </p>
            {(selectedCategory !== "all" ||
              selectedCollection !== "all" ||
              statusFilter !== "all" ||
              searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory("all");
                  setSelectedCollection("all");
                  setStatusFilter("all");
                  setSearchQuery("");
                }}
                className="text-xs font-semibold text-accent underline"
              >
                Limpar filtros
              </button>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Eliminar produto"
        message={`Tens a certeza que queres eliminar "${pendingDelete?.name || ""}"? Esta acção não pode ser anulada.`}
        confirmLabel="Eliminar"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={confirmKidsAll}
        title="Activar tamanhos de criança em todas as T-shirts"
        message={`Esta acção vai definir os tamanhos Adulto (S–XXL) + Criança (2-4 a 12-14) em todas as ${tshirtsCount} T-shirts existentes. Continuar?`}
        confirmLabel="Activar em todas"
        onConfirm={handleActivateKidsAllTshirts}
        onCancel={() => setConfirmKidsAll(false)}
      />
    </div>
  );
};

export default ProductsTab;
