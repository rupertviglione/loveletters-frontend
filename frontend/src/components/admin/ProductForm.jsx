import React, { useState } from "react";
import { toast } from "react-hot-toast";
import {
  Loader,
  Save,
  Upload,
  Star,
  ArrowLeft,
  ArrowRight,
  X,
  Link as LinkIcon,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  adminCreateProduct,
  adminUpdateProduct,
  adminUploadImage,
  formatApiError,
} from "@/services/api";
import { COLLECTION_SUBCATEGORIES } from "./constants";

const CATEGORIES = [
  { id: "tshirts", label: "T-shirts" },
  { id: "camisas", label: "Camisas" },
  { id: "totebags", label: "Tote Bags" },
  { id: "posters", label: "Posters e Postais" },
  { id: "complementos", label: "Complementos" },
  { id: "bundles", label: "Conjuntos" },
  { id: "edicao-especial", label: "Edição Especial" },
  { id: "rascunhos", label: "Rascunhos (oculto na loja)" },
];

const NON_CUSTOMIZABLE_CATEGORIES = ["camisas", "posters", "bundles"];

const APPAREL_SIZES = ["S", "M", "L", "XL", "XXL"];
const POSTER_SIZES = [
  "A4 – 21cm por 29,7cm",
  "A3 – 29,7 cm por 42,0cm",
  "A6 postal – 10x15cm",
];
const COLOR_OPTIONS = [
  { id: "white", label: "Branco", swatch: "#ffffff" },
  { id: "black", label: "Preto", swatch: "#111111" },
  { id: "red", label: "Vermelho", swatch: "#c81e1e" },
  { id: "blue", label: "Azul", swatch: "#1d4ed8" },
  { id: "pink", label: "Rosa", swatch: "#f472b6" },
  { id: "yellow", label: "Amarelo", swatch: "#facc15" },
  { id: "ochre-brown", label: "Castanho ocre", swatch: "#9a6324" },
];

const getDefaultSizesForCategory = (cat) => {
  if (["tshirts", "camisas"].includes(cat)) return [...APPAREL_SIZES];
  if (cat === "posters") return [...POSTER_SIZES];
  return [];
};

const getDefaultColorsForCategory = (cat) => {
  if (["tshirts", "camisas", "totebags"].includes(cat)) {
    return COLOR_OPTIONS.map((c) => c.id);
  }
  return [];
};

const ProductForm = ({ product, token, onSave, onCancel }) => {
  const isEditing = Boolean(product?.id);
  const initialCategory = product?.category || "tshirts";

  const [formData, setFormData] = useState(() => ({
    title_pt: product?.title_pt || product?.title_en || "",
    description_pt: product?.description_pt || product?.description_en || "",
    category: initialCategory,
    subcategory: product?.subcategory || "",
    price: product?.price ?? "",
    original_price: product?.original_price ?? "",
    images: Array.isArray(product?.images) ? product.images : [],
    sizes: product?.variants?.sizes?.length
      ? product.variants.sizes
      : getDefaultSizesForCategory(initialCategory),
    colors: product?.variants?.colors?.length
      ? product.variants.colors
      : getDefaultColorsForCategory(initialCategory),
    bundle_items: product?.bundle_items || null,
    is_customizable: Boolean(product?.is_customizable),
    max_chars: product?.max_chars || 120,
  }));

  const [imageUrl, setImageUrl] = useState("");
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const hasSubcategory = ["tshirts", "totebags"].includes(formData.category);
  const subcategoryRequired = formData.category === "tshirts";
  const canBeCustomizable = !NON_CUSTOMIZABLE_CATEGORIES.includes(
    formData.category,
  );
  const sizeOptions =
    formData.category === "posters"
      ? POSTER_SIZES
      : ["tshirts", "camisas"].includes(formData.category)
        ? APPAREL_SIZES
        : [];
  const showColorSelector = ["tshirts", "camisas", "totebags"].includes(
    formData.category,
  );

  const handleCategoryChange = (nextCat) => {
    setFormData((prev) => ({
      ...prev,
      category: nextCat,
      subcategory: ["tshirts", "totebags"].includes(nextCat)
        ? prev.subcategory
        : "",
      sizes: getDefaultSizesForCategory(nextCat),
      colors: getDefaultColorsForCategory(nextCat),
      is_customizable: NON_CUSTOMIZABLE_CATEGORIES.includes(nextCat)
        ? false
        : prev.is_customizable,
    }));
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

    const parsedPrice = parseFloat(String(formData.price).replace(",", "."));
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
    if (sizeOptions.length > 0 && formData.sizes.length > 0) {
      variants.sizes = formData.sizes;
    }
    if (showColorSelector && formData.colors.length > 0) {
      variants.colors = formData.colors;
    }

    const cleanTitle = formData.title_pt.trim();
    const cleanDescription = formData.description_pt.trim();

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
      is_bundle: formData.category === "bundles",
      bundle_items: formData.bundle_items,
      is_customizable: canBeCustomizable
        ? Boolean(formData.is_customizable)
        : false,
      max_chars:
        canBeCustomizable && formData.is_customizable
          ? Number(formData.max_chars) || 120
          : 120,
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
            Preenche os dados em português e anexa as fotografias.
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

      {/* 1. Informação básica */}
      <div className="bg-white border border-gray-200 rounded-md p-4 space-y-4">
        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
          1. Informação do produto
        </h4>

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

      {/* 2. Organização e Preço */}
      <div className="bg-white border border-gray-200 rounded-md p-4 space-y-4">
        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
          2. Categoria e preço
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
              {CATEGORIES.map((cat) => (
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
              {COLLECTION_SUBCATEGORIES.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium mb-1.5">
              Preço (€) *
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
              required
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
              placeholder="Opcional (promoção)"
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
        </div>
      </div>

      {/* 3. Opções e Personalização */}
      {(sizeOptions.length > 0 || showColorSelector || canBeCustomizable) && (
        <div className="bg-white border border-gray-200 rounded-md p-4 space-y-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
            3. Opções da peça
          </h4>

          {sizeOptions.length > 0 && (
            <div>
              <label className="block text-sm font-medium mb-2">
                {formData.category === "posters"
                  ? "Medidas disponíveis"
                  : "Tamanhos disponíveis"}
              </label>
              <div className="flex flex-wrap gap-2">
                {sizeOptions.map((size) => {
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
            </div>
          )}

          {showColorSelector && (
            <div>
              <label className="block text-sm font-medium mb-2">
                Cores apresentadas{" "}
                <span className="text-xs font-normal text-gray-400">
                  (a loja inclui sempre «Outra cor»)
                </span>
              </label>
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
              </div>
            </div>
          )}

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
      )}

      {/* 4. Fotografias */}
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

        {/* Zona Drag & Drop */}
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
