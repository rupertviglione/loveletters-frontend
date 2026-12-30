import React, { useState, useEffect } from "react";
import { toast } from "react-hot-toast";
import {
  Loader,
  Save,
  Upload,
  Star,
  ArrowLeft,
  ArrowRight,
  X,
  Plus,
  Trash2,
  Link as LinkIcon,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  adminCreateProduct,
  adminUpdateProduct,
  adminUploadImage,
  formatApiError,
} from "@/services/api";
import {
  normalizeCategories,
  normalizeCollections,
} from "@/utils/storeDefaults";

const NON_CUSTOMIZABLE_CATEGORIES = ["camisas", "posters", "bundles"];

const ADULT_SIZES = ["S", "M", "L", "XL", "XXL"];
const KIDS_SIZES = ["2-4", "4-6", "6-8", "8-10", "10-12", "12-14"];
const POSTER_SIZES = [
  "A6 postal – 10x15cm",
  "A4 – 21cm por 29,7cm",
  "A3 – 29,7 cm por 42,0cm",
];
const POSTER_DEFAULT_PRICES = {
  "A6 postal – 10x15cm": "10",
  "A4 – 21cm por 29,7cm": "25",
  "A3 – 29,7 cm por 42,0cm": "55",
};

const COLOR_OPTIONS = [
  { id: "white", label: "Branco", swatch: "#ffffff" },
  { id: "beige", label: "Bege", swatch: "#e6d8c3" },
  { id: "fuchsia", label: "Fúcsia", swatch: "#d91678" },
  { id: "black", label: "Preto", swatch: "#111111" },
  { id: "red", label: "Vermelho", swatch: "#c81e1e" },
  { id: "blue", label: "Azul", swatch: "#1d4ed8" },
  { id: "pink", label: "Rosa", swatch: "#f472b6" },
  { id: "yellow", label: "Amarelo", swatch: "#facc15" },
  { id: "ochre-brown", label: "Castanho ocre", swatch: "#9a6324" },
];

const DEFAULT_TSHIRT_COLORS = [
  "white",
  "black",
  "red",
  "blue",
  "pink",
  "yellow",
  "ochre-brown",
];
const DEFAULT_SHIRT_COLORS = ["white", "beige", "fuchsia"];

const getDefaultSizesForCategory = (cat) => {
  if (cat === "tshirts") return [...ADULT_SIZES, ...KIDS_SIZES];
  if (cat === "camisas") return [...ADULT_SIZES];
  if (cat === "posters") return [...POSTER_SIZES];
  return [];
};

const getDefaultColorsForCategory = (cat) => {
  if (cat === "camisas") return [...DEFAULT_SHIRT_COLORS];
  if (["tshirts", "totebags"].includes(cat)) return [...DEFAULT_TSHIRT_COLORS];
  return [];
};

const normalizeInitialBundleItems = (raw) => {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) =>
      typeof item === "string"
        ? item
        : item?.title_pt || item?.title_en || "",
    )
    .filter((s) => s.trim().length > 0);
};

const normalizeInitialSizePrices = (product, sizes) => {
  const result = {};
  const raw = product?.size_prices || {};
  const isPoster = (product?.category || "") === "posters";
  for (const s of sizes) {
    const val = raw[s] ?? raw[s.replace(/\./g, "_")];
    if (val !== undefined && val !== null && val !== "") {
      result[s] = String(val);
    } else if (isPoster && POSTER_DEFAULT_PRICES[s]) {
      result[s] = POSTER_DEFAULT_PRICES[s];
    }
  }
  return result;
};

const ProductForm = ({ product, categories, collections, token, onSave, onCancel }) => {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const normalizedCats = normalizeCategories(categories);
  const categoryOptions = [
    ...normalizedCats.map((c) => ({
      id: c.id,
      label: c.visible === false ? `${c.label} (oculta na loja)` : c.label,
      has_collections: Boolean(c.has_collections),
    })),
    { id: "rascunhos", label: "Rascunhos (oculto na loja)", has_collections: false },
  ];
  if (
    product?.category &&
    !categoryOptions.some((c) => c.id === product.category)
  ) {
    categoryOptions.push({
      id: product.category,
      label: product.category,
      has_collections: false,
    });
  }
  const normalizedCols = normalizeCollections(collections);
  const collectionOptions = normalizedCols.map((c) => ({
    id: c.id,
    label: c.visible === false ? `${c.label} (oculta na loja)` : c.label,
  }));
  if (
    product?.subcategory &&
    !collectionOptions.some((c) => c.id === product.subcategory)
  ) {
    collectionOptions.push({
      id: product.subcategory,
      label: product.subcategory,
    });
  }
  const isEditing = Boolean(product?.id);
  const initialCategory = product?.category || "tshirts";
  const initialSizes = product?.variants?.sizes?.length
    ? [...product.variants.sizes]
    : getDefaultSizesForCategory(initialCategory);
  const initialColors = product?.variants?.colors?.length
    ? [...product.variants.colors]
    : getDefaultColorsForCategory(initialCategory);
  const initialSizePrices = normalizeInitialSizePrices(product, initialSizes);

  const [formData, setFormData] = useState(() => ({
    title_pt: product?.title_pt || product?.title_en || "",
    description_pt: product?.description_pt || product?.description_en || "",
    category: initialCategory,
    subcategory: product?.subcategory || "",
    price: product?.price ?? (initialCategory === "posters" ? "10" : ""),
    original_price: product?.original_price ?? "",
    images: Array.isArray(product?.images) ? product.images : [],
    sizes: initialSizes,
    colors: initialColors,
    size_prices: initialSizePrices,
    use_size_prices:
      initialCategory === "posters" ||
      Object.keys(product?.size_prices || {}).length > 0,
    bundle_items: normalizeInitialBundleItems(product?.bundle_items),
    is_customizable: Boolean(product?.is_customizable),
    max_chars: product?.max_chars || 120,
    in_stock: product?.in_stock !== false,
    hidden: Boolean(product?.hidden),
    sort_order: product?.sort_order ?? 1000,
  }));

  const [customSizeInput, setCustomSizeInput] = useState("");
  const [customColorInput, setCustomColorInput] = useState("");
  const [newBundleItem, setNewBundleItem] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const currentCatOption = categoryOptions.find(
    (c) => c.id === formData.category,
  );
  const hasSubcategory =
    Boolean(currentCatOption?.has_collections) ||
    ["tshirts", "totebags"].includes(formData.category);
  const subcategoryRequired = formData.category === "tshirts";
  const canBeCustomizable = !NON_CUSTOMIZABLE_CATEGORIES.includes(
    formData.category,
  );
  const showBundleEditor =
    formData.category === "bundles" || formData.bundle_items.length > 0;

  const knownSizePool = Array.from(
    new Set([
      ...(formData.category === "posters"
        ? POSTER_SIZES
        : [...ADULT_SIZES, ...KIDS_SIZES]),
      ...formData.sizes,
    ]),
  );

  const knownColorIds = COLOR_OPTIONS.map((c) => c.id);
  const extraColors = formData.colors.filter((c) => !knownColorIds.includes(c));

  const handleCategoryChange = (nextCat) => {
    const nextSizes = getDefaultSizesForCategory(nextCat);
    const nextColors = getDefaultColorsForCategory(nextCat);
    const isPoster = nextCat === "posters";
    const nextHasCollections =
      Boolean(categoryOptions.find((c) => c.id === nextCat)?.has_collections) ||
      ["tshirts", "totebags"].includes(nextCat);
    setFormData((prev) => ({
      ...prev,
      category: nextCat,
      subcategory: nextHasCollections
        ? prev.subcategory
        : "",
      sizes: nextSizes,
      colors: nextColors,
      use_size_prices: isPoster,
      size_prices: isPoster ? { ...POSTER_DEFAULT_PRICES } : {},
      price: isPoster && !prev.price ? "10" : prev.price,
      is_customizable: NON_CUSTOMIZABLE_CATEGORIES.includes(nextCat)
        ? false
        : prev.is_customizable,
    }));
  };

  const applySizePreset = (preset) => {
    setFormData((prev) => {
      if (preset === "adult") return { ...prev, sizes: [...ADULT_SIZES] };
      if (preset === "kids") return { ...prev, sizes: [...KIDS_SIZES] };
      if (preset === "both")
        return { ...prev, sizes: [...ADULT_SIZES, ...KIDS_SIZES] };
      if (preset === "posters") {
        return {
          ...prev,
          sizes: [...POSTER_SIZES],
          use_size_prices: true,
          size_prices: { ...POSTER_DEFAULT_PRICES, ...prev.size_prices },
        };
      }
      return { ...prev, sizes: [], use_size_prices: false, size_prices: {} };
    });
  };

  const toggleListValue = (field, value) => {
    setFormData((prev) => {
      const current = prev[field] || [];
      const exists = current.includes(value);
      return {
        ...prev,
        [field]: exists
          ? current.filter((item) => item !== value)
          : [...current, value],
      };
    });
  };

  const addCustomSize = () => {
    const val = customSizeInput.trim();
    if (!val) return;
    setFormData((prev) => ({
      ...prev,
      sizes: prev.sizes.includes(val) ? prev.sizes : [...prev.sizes, val],
    }));
    setCustomSizeInput("");
  };

  const addCustomColor = () => {
    const val = customColorInput.trim();
    if (!val) return;
    setFormData((prev) => ({
      ...prev,
      colors: prev.colors.includes(val) ? prev.colors : [...prev.colors, val],
    }));
    setCustomColorInput("");
  };

  const addBundleItem = () => {
    const val = newBundleItem.trim();
    if (!val) return;
    setFormData((prev) => ({
      ...prev,
      bundle_items: [...prev.bundle_items, val],
    }));
    setNewBundleItem("");
  };

  const updateBundleItem = (index, value) => {
    setFormData((prev) => ({
      ...prev,
      bundle_items: prev.bundle_items.map((item, i) =>
        i === index ? value : item,
      ),
    }));
  };

  const removeBundleItem = (index) => {
    setFormData((prev) => ({
      ...prev,
      bundle_items: prev.bundle_items.filter((_, i) => i !== index),
    }));
  };

  const uploadFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (files.length === 0) return;

    setUploading(true);
    try {
      const uploadedUrls = [];
      for (const file of files) {
        const res = await adminUploadImage(token, file);
        if (res?.url) uploadedUrls.push(res.url);
      }
      if (uploadedUrls.length > 0) {
        setFormData((prev) => ({
          ...prev,
          images: [...(prev.images || []), ...uploadedUrls],
        }));
        toast.success(
          uploadedUrls.length === 1
            ? "Fotografia carregada!"
            : `${uploadedUrls.length} fotografias carregadas!`,
        );
      }
    } catch (err) {
      toast.error(formatApiError(err, "Erro ao carregar fotografia"));
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = async (e) => {
    await uploadFiles(e.target.files);
    e.target.value = "";
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setDragging(false);
    if (uploading) return;
    await uploadFiles(e.dataTransfer?.files);
  };

  const addImageUrl = () => {
    const trimmed = imageUrl.trim();
    if (!trimmed) return;
    setFormData((prev) => ({
      ...prev,
      images: [...(prev.images || []), trimmed],
    }));
    setImageUrl("");
  };

  const removeImage = (index) => {
    setFormData((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
  };

  const moveImage = (index, direction) => {
    setFormData((prev) => {
      const next = [...prev.images];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, images: next };
    });
  };

  const setAsCover = (index) => {
    if (index === 0) return;
    setFormData((prev) => {
      const next = [...prev.images];
      const [chosen] = next.splice(index, 1);
      next.unshift(chosen);
      return { ...prev, images: next };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const cleanSizePrices = {};
    if (formData.use_size_prices && formData.sizes.length > 0) {
      for (const s of formData.sizes) {
        const rawVal = formData.size_prices?.[s];
        if (rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== "") {
          const parsed = parseFloat(String(rawVal).replace(",", "."));
          if (Number.isFinite(parsed) && parsed > 0) {
            cleanSizePrices[s] = parsed;
          }
        }
      }
    }

    let parsedPrice = parseFloat(String(formData.price).replace(",", "."));
    const sizePriceValues = Object.values(cleanSizePrices);
    if ((!Number.isFinite(parsedPrice) || parsedPrice <= 0) && sizePriceValues.length > 0) {
      parsedPrice = Math.min(...sizePriceValues);
    }

    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      toast.error("Indica um preço válido superior a 0€.");
      return;
    }

    if (subcategoryRequired && !formData.subcategory) {
      toast.error("Escolhe a colecção (obrigatória para T-shirts).");
      return;
    }

    const parsedOriginal =
      formData.original_price !== "" && formData.original_price !== null
        ? parseFloat(String(formData.original_price).replace(",", "."))
        : null;

    const variants = {};
    if (formData.sizes.length > 0) variants.sizes = formData.sizes;
    if (formData.colors.length > 0) variants.colors = formData.colors;

    const cleanBundleItems = formData.bundle_items
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text) => ({ title_pt: text, title_en: text }));

    const cleanTitle = formData.title_pt.trim();
    const cleanDescription = formData.description_pt.trim();
    const parsedOrder = parseInt(String(formData.sort_order), 10);

    const payload = {
      title_pt: cleanTitle,
      title_en: cleanTitle,
      description_pt: cleanDescription,
      description_en: cleanDescription,
      category: formData.category,
      subcategory: hasSubcategory ? formData.subcategory || null : null,
      price: parsedPrice,
      original_price:
        Number.isFinite(parsedOriginal) && parsedOriginal > 0
          ? parsedOriginal
          : null,
      images: formData.images,
      variants: Object.keys(variants).length > 0 ? variants : null,
      size_prices:
        Object.keys(cleanSizePrices).length > 0 ? cleanSizePrices : {},
      is_bundle: formData.category === "bundles",
      bundle_items: cleanBundleItems,
      is_customizable: canBeCustomizable
        ? Boolean(formData.is_customizable)
        : false,
      max_chars:
        canBeCustomizable && formData.is_customizable
          ? Number(formData.max_chars) || 120
          : 120,
      in_stock: Boolean(formData.in_stock),
      hidden: Boolean(formData.hidden),
      sort_order: Number.isFinite(parsedOrder) ? parsedOrder : 1000,
    };

    setSaving(true);
    try {
      if (isEditing) {
        await adminUpdateProduct(token, product.id, payload);
      } else {
        await adminCreateProduct(token, payload);
      }
      toast.success(isEditing ? "Produto actualizado!" : "Produto criado!");
      onSave();
    } catch (err) {
      toast.error(formatApiError(err, "Erro ao guardar produto"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-gray-50 border border-gray-200 p-5 sm:p-6 rounded-lg space-y-6"
    >
      <div className="flex items-center justify-between border-b border-gray-200 pb-3">
        <div>
          <h3 className="text-lg font-bold tracking-tight">
            {isEditing ? "Editar produto" : "Novo produto"}
          </h3>
          <p className="text-xs text-gray-500">
            Preenche os dados do produto, opções de tamanho/cor e fotografias.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-gray-400 hover:text-gray-700 p-1"
          aria-label="Fechar formulário"
        >
          <X size={20} />
        </button>
      </div>

      {/* 1. Informação básica e estado */}
      <div className="bg-white border border-gray-200 rounded-md p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
            1. Informação e estado
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setFormData((prev) => ({ ...prev, hidden: !prev.hidden }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                formData.hidden
                  ? "bg-gray-200 text-gray-700 border-gray-300"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
              }`}
            >
              {formData.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
              {formData.hidden ? "Oculto na loja" : "Visível na loja"}
            </button>

            <button
              type="button"
              onClick={() =>
                setFormData((prev) => ({ ...prev, in_stock: !prev.in_stock }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                formData.in_stock
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-100 text-amber-800 border-amber-300"
              }`}
            >
              {formData.in_stock ? "Em stock" : "Esgotado"}
            </button>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1.5">
            Nome do produto *
          </label>
          <input
            type="text"
            value={formData.title_pt}
            onChange={(e) =>
              setFormData({ ...formData, title_pt: e.target.value })
            }
            placeholder="Ex: T-shirt Write that love letter"
            required
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1.5">
            Descrição *
          </label>
          <textarea
            value={formData.description_pt}
            onChange={(e) =>
              setFormData({ ...formData, description_pt: e.target.value })
            }
            placeholder="Breve descrição da peça, material ou poema..."
            required
            rows={3}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
      </div>

      {/* 2. Categoria, Preço e Ordem */}
      <div className="bg-white border border-gray-200 rounded-md p-4 space-y-4">
        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
          2. Categoria, preço e ordem
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1.5">
              Categoria *
            </label>
            <select
              value={formData.category}
              onChange={(e) => handleCategoryChange(e.target.value)}
              required
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
            >
              {categoryOptions.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">
              Colecção {subcategoryRequired ? "*" : "(opcional)"}
            </label>
            <select
              value={formData.subcategory || ""}
              onChange={(e) =>
                setFormData({ ...formData, subcategory: e.target.value })
              }
              required={subcategoryRequired}
              disabled={!hasSubcategory}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-100 disabled:text-gray-400"
            >
              <option value="">
                {hasSubcategory ? "Escolher colecção..." : "Não aplicável"}
              </option>
              {collectionOptions.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">
              {formData.use_size_prices ? "Preço base (€) *" : "Preço (€) *"}
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={formData.price}
              onChange={(e) =>
                setFormData({ ...formData, price: e.target.value })
              }
              placeholder="25.00"
              required={!formData.use_size_prices}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">
              Preço anterior (€)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={formData.original_price}
              onChange={(e) =>
                setFormData({ ...formData, original_price: e.target.value })
              }
              placeholder="Opcional"
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">
              Ordem na loja
            </label>
            <input
              type="number"
              min="0"
              max="99999"
              value={formData.sort_order}
              onChange={(e) =>
                setFormData({ ...formData, sort_order: e.target.value })
              }
              title="Números mais baixos aparecem primeiro na loja (ex: 1, 2, 3...)"
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
        </div>
      </div>

      {/* 3. Conteúdo do Conjunto ("Inclui:") */}
      {showBundleEditor && (
        <div className="bg-white border border-gray-200 rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Lista «Inclui» do Conjunto ({formData.bundle_items.length})
              </h4>
              <p className="text-xs text-gray-400">
                Estes itens aparecem na caixa «INCLUI:» da página do conjunto. Deixa vazia para não mostrar a caixa.
              </p>
            </div>
            {formData.bundle_items.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setFormData((prev) => ({ ...prev, bundle_items: [] }))
                }
                className="text-xs text-red-600 hover:underline"
              >
                Limpar lista
              </button>
            )}
          </div>

          {formData.bundle_items.length > 0 && (
            <div className="space-y-2">
              {formData.bundle_items.map((item, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={item}
                    onChange={(e) => updateBundleItem(idx, e.target.value)}
                    className="flex-1 px-3 py-1.5 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                  <button
                    type="button"
                    onClick={() => removeBundleItem(idx)}
                    className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                    aria-label="Remover item do conjunto"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <input
              type="text"
              value={newBundleItem}
              onChange={(e) => setNewBundleItem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addBundleItem();
                }
              }}
              placeholder="Ex: T-shirt Era uma vez"
              className="flex-1 px-3 py-1.5 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="button"
              onClick={addBundleItem}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-gray-900 text-white rounded-md hover:bg-gray-800"
            >
              <Plus size={14} /> Adicionar item
            </button>
          </div>
        </div>
      )}

      {/* 4. Tamanhos, Preços por Medida, Cores e Personalização */}
      <div className="bg-white border border-gray-200 rounded-md p-4 space-y-5">
        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
          3. Tamanhos, cores e personalização
        </h4>

        {/* Tamanhos / Medidas */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-sm font-medium">
              {formData.category === "posters"
                ? "Medidas disponíveis"
                : "Tamanhos disponíveis"}
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applySizePreset("adult")}
                className="px-2.5 py-1 text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 rounded border border-gray-200"
              >
                Adulto (S–XXL)
              </button>
              <button
                type="button"
                onClick={() => applySizePreset("kids")}
                className="px-2.5 py-1 text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 rounded border border-gray-200"
              >
                Criança (2-4 a 12-14)
              </button>
              <button
                type="button"
                onClick={() => applySizePreset("both")}
                className="px-2.5 py-1 text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 rounded border border-gray-200"
              >
                Adulto + Criança
              </button>
              <button
                type="button"
                onClick={() => applySizePreset("posters")}
                className="px-2.5 py-1 text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 rounded border border-gray-200"
              >
                Posters (A6/A4/A3)
              </button>
              {formData.sizes.length > 0 && (
                <button
                  type="button"
                  onClick={() => applySizePreset("none")}
                  className="px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50 rounded border border-red-200"
                >
                  Sem tamanhos
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {knownSizePool.map((size) => {
              const active = formData.sizes.includes(size);
              return (
                <button
                  key={size}
                  type="button"
                  onClick={() => toggleListValue("sizes", size)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded border transition-colors ${
                    active
                      ? "bg-gray-900 text-white border-gray-900"
                      : "bg-white text-gray-500 border-gray-300 hover:border-gray-500"
                  }`}
                >
                  {size}
                </button>
              );
            })}
          </div>

          <div className="flex gap-2 max-w-sm">
            <input
              type="text"
              value={customSizeInput}
              onChange={(e) => setCustomSizeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomSize();
                }
              }}
              placeholder="Adicionar outro tamanho/medida..."
              className="flex-1 px-2.5 py-1.5 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="button"
              onClick={addCustomSize}
              className="px-3 py-1.5 text-xs font-medium bg-gray-200 hover:bg-gray-300 rounded-md"
            >
              + Adicionar
            </button>
          </div>

          {/* Preço específico por tamanho/medida */}
          {formData.sizes.length > 0 && (
            <div className="pt-2 border-t border-gray-100 space-y-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(formData.use_size_prices)}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      use_size_prices: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 rounded border-gray-300 accent-accent"
                />
                Definir preços diferentes por tamanho / medida (obrigatório nos Posters)
              </label>

              {formData.use_size_prices && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 bg-gray-50 p-3 rounded-md border border-gray-200">
                  {formData.sizes.map((size) => (
                    <div
                      key={size}
                      className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded border border-gray-200"
                    >
                      <span className="text-xs font-medium truncate" title={size}>
                        {size}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={formData.size_prices?.[size] ?? ""}
                          onChange={(e) =>
                            setFormData((prev) => ({
                              ...prev,
                              size_prices: {
                                ...(prev.size_prices || {}),
                                [size]: e.target.value,
                              },
                            }))
                          }
                          placeholder={String(formData.price || "0.00")}
                          className="w-20 px-2 py-1 text-xs font-mono text-right border border-gray-300 rounded"
                        />
                        <span className="text-xs text-gray-500">€</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Cores */}
        <div className="pt-3 border-t border-gray-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-sm font-medium">
              Cores apresentadas{" "}
              <span className="text-xs font-normal text-gray-400">
                (a loja inclui sempre «Outra cor»)
              </span>
            </label>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setFormData((prev) => ({
                    ...prev,
                    colors: [...DEFAULT_SHIRT_COLORS],
                  }))
                }
                className="px-2.5 py-1 text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 rounded border border-gray-200"
              >
                Camisas (Branco/Bege/Fúcsia)
              </button>
              <button
                type="button"
                onClick={() =>
                  setFormData((prev) => ({
                    ...prev,
                    colors: [...DEFAULT_TSHIRT_COLORS],
                  }))
                }
                className="px-2.5 py-1 text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 rounded border border-gray-200"
              >
                Paleta T-shirts
              </button>
              {formData.colors.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({ ...prev, colors: [] }))
                  }
                  className="px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50 rounded border border-red-200"
                >
                  Sem cores
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {COLOR_OPTIONS.map((color) => {
              const active = formData.colors.includes(color.id);
              return (
                <button
                  key={color.id}
                  type="button"
                  onClick={() => toggleListValue("colors", color.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                    active
                      ? "bg-gray-900 text-white border-gray-900"
                      : "bg-white text-gray-600 border-gray-300 hover:border-gray-500"
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-gray-300 shrink-0"
                    style={{ backgroundColor: color.swatch }}
                  />
                  {color.label}
                </button>
              );
            })}
            {extraColors.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => toggleListValue("colors", color)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border bg-gray-900 text-white border-gray-900"
              >
                {color}
                <X size={11} />
              </button>
            ))}
          </div>

          <div className="flex gap-2 max-w-sm">
            <input
              type="text"
              value={customColorInput}
              onChange={(e) => setCustomColorInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomColor();
                }
              }}
              placeholder="Adicionar outra cor (ex: Verde seco)..."
              className="flex-1 px-2.5 py-1.5 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="button"
              onClick={addCustomColor}
              className="px-3 py-1.5 text-xs font-medium bg-gray-200 hover:bg-gray-300 rounded-md"
            >
              + Adicionar
            </button>
          </div>
        </div>

        {/* Personalização */}
        {canBeCustomizable && (
          <div className="pt-3 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center gap-4">
            <label className="inline-flex items-center gap-2.5 text-sm font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formData.is_customizable)}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    is_customizable: e.target.checked,
                  })
                }
                className="w-4 h-4 rounded border-gray-300 accent-accent"
              />
              Produto «Personalizar» (mostra caixa de texto próprio na loja)
            </label>

            {formData.is_customizable && (
              <div className="flex items-center gap-2 sm:ml-auto">
                <label className="text-xs font-medium text-gray-600 whitespace-nowrap">
                  Máx. caracteres:
                </label>
                <input
                  type="number"
                  min={10}
                  max={500}
                  value={formData.max_chars || 120}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      max_chars: parseInt(e.target.value, 10) || 120,
                    })
                  }
                  className="w-20 px-2 py-1 text-sm border border-gray-300 rounded-md"
                />
                <div className="flex gap-1">
                  {[100, 120, 200].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setFormData({ ...formData, max_chars: preset })
                      }
                      className={`px-2 py-1 text-[11px] rounded border ${
                        Number(formData.max_chars) === preset
                          ? "bg-accent text-white border-accent"
                          : "bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. Fotografias */}
      <div className="bg-white border border-gray-200 rounded-md p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
            4. Fotografias ({formData.images.length})
          </h4>
          <button
            type="button"
            onClick={() => setShowUrlInput((v) => !v)}
            className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-accent"
          >
            <LinkIcon size={12} />
            Adicionar por URL
            {showUrlInput ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>

        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
            dragging
              ? "border-accent bg-red-50/50"
              : "border-gray-300 hover:border-accent bg-gray-50/60"
          }`}
        >
          {uploading ? (
            <>
              <Loader size={24} className="animate-spin text-accent mb-2" />
              <p className="text-sm font-medium text-gray-700">
                A carregar fotografia(s)...
              </p>
            </>
          ) : (
            <>
              <Upload size={24} className="text-gray-400 mb-2" />
              <p className="text-sm font-medium text-gray-700">
                Clica para escolher ou arrasta as fotografias para aqui
              </p>
              <p className="text-xs text-gray-400 mt-1">
                JPG, PNG ou WEBP · máx. 5 MB por fotografia · a 1.ª foto é a capa
              </p>
            </>
          )}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            disabled={uploading}
            onChange={handleFileChange}
            className="hidden"
            data-testid="product-image-upload"
          />
        </label>

        {showUrlInput && (
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://..."
              className="flex-1 px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="button"
              onClick={addImageUrl}
              className="px-4 py-2 text-sm bg-gray-200 rounded-md hover:bg-gray-300 transition-colors"
            >
              Adicionar
            </button>
          </div>
        )}

        {formData.images.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
            {formData.images.map((img, idx) => (
              <div
                key={`${img}-${idx}`}
                className={`relative group border rounded-md overflow-hidden bg-gray-100 ${
                  idx === 0 ? "ring-2 ring-accent border-accent" : "border-gray-200"
                }`}
              >
                <img
                  src={img}
                  alt=""
                  className="w-full aspect-square object-cover"
                />
                {idx === 0 && (
                  <span className="absolute top-1.5 left-1.5 bg-accent text-white text-[10px] font-bold uppercase px-1.5 py-0.5 rounded">
                    Capa
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removeImage(idx)}
                  className="absolute top-1.5 right-1.5 bg-red-600 text-white rounded-full w-6 h-6 flex items-center justify-center hover:bg-red-700 shadow"
                  aria-label="Remover fotografia"
                >
                  <X size={13} />
                </button>
                {formData.images.length > 1 && (
                  <div className="flex items-center justify-between bg-white/95 border-t border-gray-200 px-1.5 py-1">
                    <button
                      type="button"
                      onClick={() => moveImage(idx, -1)}
                      disabled={idx === 0}
                      className="p-0.5 text-gray-600 hover:text-black disabled:opacity-25"
                      title="Mover para a esquerda"
                    >
                      <ArrowLeft size={13} />
                    </button>
                    {idx > 0 ? (
                      <button
                        type="button"
                        onClick={() => setAsCover(idx)}
                        className="inline-flex items-center gap-0.5 text-[10px] font-medium text-gray-600 hover:text-accent"
                        title="Definir como capa"
                      >
                        <Star size={11} /> Capa
                      </button>
                    ) : (
                      <span className="text-[10px] text-accent font-semibold">
                        Principal
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => moveImage(idx, 1)}
                      disabled={idx === formData.images.length - 1}
                      className="p-0.5 text-gray-600 hover:text-black disabled:opacity-25"
                      title="Mover para a direita"
                    >
                      <ArrowRight size={13} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Acções */}
      <div className="flex flex-col sm:flex-row gap-3 pt-2">
        <button
          type="submit"
          disabled={saving || uploading}
          className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-accent text-white font-semibold text-sm rounded-md hover:bg-red-700 transition-colors disabled:opacity-50"
          data-testid="product-form-save"
        >
          {saving ? (
            <Loader className="animate-spin" size={16} />
          ) : (
            <Save size={16} />
          )}
          {saving
            ? "A guardar..."
            : isEditing
              ? "Guardar alterações"
              : "Criar produto"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-6 py-2.5 bg-white border border-gray-300 text-gray-700 font-medium text-sm rounded-md hover:bg-gray-100 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
};

export default ProductForm;
