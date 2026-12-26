import React, { useState, useEffect, useCallback, useMemo } from "react";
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
} from "lucide-react";
import {
  adminGetProducts,
  adminUpdateProduct,
  adminDeleteProduct,
} from "@/services/api";
import ProductForm from "./ProductForm";
import ConfirmDialog from "@/components/ConfirmDialog";
import { COLLECTION_SUBCATEGORIES } from "./constants";

const CATEGORY_TABS = [
  { id: "all", label: "Todos" },
  { id: "tshirts", label: "T-shirts" },
  { id: "camisas", label: "Camisas" },
  { id: "totebags", label: "Tote Bags" },
  { id: "posters", label: "Posters e Postais" },
  { id: "complementos", label: "Complementos" },
  { id: "bundles", label: "Conjuntos" },
  { id: "edicao-especial", label: "Edição Especial" },
  { id: "rascunhos", label: "Rascunhos" },
];

const CATEGORY_LABELS = CATEGORY_TABS.reduce((acc, item) => {
  acc[item.id] = item.label;
  return acc;
}, {});

const SUBCATEGORY_LABELS = COLLECTION_SUBCATEGORIES.reduce((acc, item) => {
  acc[item.id] = item.label;
  return acc;
}, {});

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
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);

  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedCollection, setSelectedCollection] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all"); // all | visible | hidden | out_of_stock
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("order"); // order | recent | title | price_asc | price_desc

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
      const isHidden = Boolean(product.hidden) || product.category === "rascunhos";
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
  }, [products, selectedCategory, selectedCollection, statusFilter, searchQuery, sortBy]);

  const handleQuickToggle = async (product, field) => {
    setBusyId(product.id);
    const nextValue =
      field === "hidden" ? !Boolean(product.hidden) : !(product.in_stock !== false);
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
            ? "Marcado como disponível."
            : "Marcado como esgotado.",
      );
    } catch {
      toast.error("Erro ao actualizar estado do produto.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDuplicate = (product) => {
    const { id, created_at, updated_at, ...rest } = product;
    setEditingProduct({
      ...rest,
      id: null,
      title_pt: `${product.title_pt || "Produto"} (Cópia)`,
    });
    setShowProductForm(true);
  };

  const confirmDelete = async () => {
    const id = pendingDelete?.id;
    setPendingDelete(null);
    if (!id) return;
    try {
      await adminDeleteProduct(token, id);
      toast.success("Produto eliminado.");
      fetchProducts();
    } catch (err) {
      toast.error("Erro ao eliminar produto");
    }
  };

  if (loading) {
    return (
      <div className="text-center py-12">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-accent"></div>
        <p className="mt-4 text-gray-600">A carregar...</p>
      </div>
    );
  }

  const showCollectionFilter = ["all", "tshirts", "totebags"].includes(
    selectedCategory,
  );

  return (
    <div>
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6">
        <div>
          <h2 className="text-xl font-syne font-bold">
            Produtos ({products.length})
          </h2>
          <p className="text-xs text-gray-500">
            Gere o catálogo, tamanhos, preços por medida, conjuntos e disponibilidade.
          </p>
        </div>

        {!showProductForm && (
          <button
            onClick={() => {
              setEditingProduct(null);
              setShowProductForm(true);
            }}
            className="inline-flex items-center justify-center gap-2 bg-accent text-white text-sm font-semibold px-4 py-2.5 rounded-md hover:bg-red-700 transition-colors"
            data-testid="add-product-button"
          >
            <Plus size={18} />
            <span>Adicionar produto</span>
          </button>
        )}
      </div>

      {showProductForm ? (
        <ProductForm
          product={editingProduct}
          token={token}
          onSave={() => {
            setShowProductForm(false);
            setEditingProduct(null);
            fetchProducts();
          }}
          onCancel={() => {
            setShowProductForm(false);
            setEditingProduct(null);
          }}
        />
      ) : (
        <>
          {/* Separadores por Categoria */}
          <div className="flex flex-wrap gap-1.5 mb-4 pb-3 border-b border-gray-200">
            {CATEGORY_TABS.map((tab) => {
              const count = countsByCategory[tab.id] || 0;
              const active = selectedCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(tab.id);
                    if (!["all", "tshirts", "totebags"].includes(tab.id)) {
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
                      active
                        ? "bg-white/20 text-white"
                        : "bg-white text-gray-600"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Barra de Pesquisa, Filtros e Ordenação */}
          <div className="flex flex-col sm:flex-row flex-wrap gap-3 mb-5">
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
                {COLLECTION_SUBCATEGORIES.map((sub) => (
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

              return (
                <div
                  key={product.id}
                  className={`flex flex-col sm:flex-row sm:items-center gap-4 p-4 border rounded-lg transition-shadow hover:shadow-md ${
                    isHidden
                      ? "bg-gray-50/80 border-gray-200 opacity-80"
                      : "bg-white border-gray-200"
                  }`}
                >
                  {/* Miniatura */}
                  <div className="relative w-20 h-20 rounded-md overflow-hidden bg-gray-100 border border-gray-200 shrink-0 flex items-center justify-center">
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
                  </div>

                  {/* Detalhes */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <h3 className="font-bold text-base truncate">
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
                        {CATEGORY_LABELS[product.category] || product.category}
                      </span>
                      {product.subcategory && (
                        <span className="px-2 py-0.5 bg-amber-50 text-amber-900 border border-amber-200 rounded font-medium">
                          {SUBCATEGORY_LABELS[product.subcategory] ||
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
                      onClick={() => handleDuplicate(product)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-md transition-colors"
                      title="Duplicar produto"
                    >
                      <Copy size={14} />
                      <span className="hidden lg:inline">Duplicar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProduct(product);
                        setShowProductForm(true);
                      }}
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
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Eliminar produto"
        message={`Tens a certeza que queres eliminar "${pendingDelete?.name || ""}"? Esta acção não pode ser anulada.`}
        confirmLabel="Eliminar"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
};

export default ProductsTab;