import React, { useState } from "react";
import { toast } from "react-hot-toast";
import { Loader, Save, Upload } from "lucide-react";
import {
  adminCreateProduct,
  adminUpdateProduct,
  adminUploadImage,
  formatApiError,
} from "@/services/api";
import { COLLECTION_SUBCATEGORIES } from "./constants";

const NON_CUSTOMIZABLE_CATEGORIES = ["camisas", "posters", "bundles"];

const ProductForm = ({ product, token, onSave, onCancel }) => {
  const [formData, setFormData] = useState(
    product
      ? {
          is_customizable: false,
          max_chars: 120,
          ...product,
        }
      : {
          title_pt: "",
          title_en: "",
          description_pt: "",
          description_en: "",
          category: "tshirts",
          price: 0,
          original_price: null,
          images: [],
          variants: null,
          is_bundle: false,
          bundle_items: null,
          subcategory: "",
          is_customizable: false,
          max_chars: 120,
        },
  );
  const [imageUrl, setImageUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const canBeCustomizable = !NON_CUSTOMIZABLE_CATEGORIES.includes(
    formData.category,
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);

    const payload = {
      ...formData,
      is_customizable: canBeCustomizable ? Boolean(formData.is_customizable) : false,
      max_chars:
        canBeCustomizable && formData.is_customizable
          ? Number(formData.max_chars) || 120
          : 120,
    };

    try {
      if (product) {
        await adminUpdateProduct(token, product.id, payload);
      } else {
        await adminCreateProduct(token, payload);
      }
      toast.success(product ? "Produto actualizado!" : "Produto criado!");
      onSave();
    } catch (err) {
      toast.error(formatApiError(err, "Erro ao guardar produto"));
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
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
      e.target.value = "";
    }
  };

  const addImage = () => {
    if (imageUrl.trim()) {
      setFormData({
        ...formData,
        images: [...(formData.images || []), imageUrl.trim()],
      });
      setImageUrl("");
    }
  };

  const removeImage = (index) => {
    setFormData({
      ...formData,
      images: formData.images.filter((_, i) => i !== index),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="bg-gray-50 p-6 rounded-lg">
      <h3 className="text-lg font-bold mb-4">
        {product ? "EDITAR PRODUTO" : "NOVO PRODUTO"}
      </h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-sm font-medium mb-2">Título (PT)</label>
          <input
            type="text"
            value={formData.title_pt}
            onChange={(e) =>
              setFormData({ ...formData, title_pt: e.target.value })
            }
            required
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-2">Título (EN)</label>
          <input
            type="text"
            value={formData.title_en}
            onChange={(e) =>
              setFormData({ ...formData, title_en: e.target.value })
            }
            required
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-sm font-medium mb-2">
            Descrição (PT)
          </label>
          <textarea
            value={formData.description_pt}
            onChange={(e) =>
              setFormData({ ...formData, description_pt: e.target.value })
            }
            required
            rows="3"
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-2">
            Descrição (EN)
          </label>
          <textarea
            value={formData.description_en}
            onChange={(e) =>
              setFormData({ ...formData, description_en: e.target.value })
            }
            required
            rows="3"
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <div>
          <label className="block text-sm font-medium mb-2">Categoria</label>
          <select
            value={formData.category}
            onChange={(e) => {
              const nextCat = e.target.value;
              setFormData({
                ...formData,
                category: nextCat,
                subcategory: ["tshirts", "totebags"].includes(nextCat)
                  ? formData.subcategory || ""
                  : "",
                is_customizable: NON_CUSTOMIZABLE_CATEGORIES.includes(nextCat)
                  ? false
                  : formData.is_customizable,
              });
            }}
            required
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <option value="tshirts">T-shirts</option>
            <option value="camisas">Camisas</option>
            <option value="totebags">Tote Bags</option>
            <option value="posters">Posters</option>
            <option value="complementos">Complementos</option>
            <option value="bundles">Conjuntos</option>
            <option value="edicao-especial">Edição Especial</option>
            <option value="rascunhos">Rascunhos (oculto na loja)</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium mb-2">
            Subcategoria (Colecção)
          </label>
          <select
            value={formData.subcategory || ""}
            onChange={(e) =>
              setFormData({ ...formData, subcategory: e.target.value })
            }
            disabled={!["tshirts", "totebags"].includes(formData.category)}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-100 disabled:text-gray-500"
          >
            <option value="">Sem subcategoria</option>
            {COLLECTION_SUBCATEGORIES.map((subcategory) => (
              <option key={subcategory.id} value={subcategory.id}>
                {subcategory.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium mb-2">Preço (€)</label>
          <input
            type="number"
            step="0.01"
            value={formData.price}
            onChange={(e) =>
              setFormData({ ...formData, price: parseFloat(e.target.value) })
            }
            required
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-2">
            Preço Original (€)
          </label>
          <input
            type="number"
            step="0.01"
            value={formData.original_price || ""}
            onChange={(e) =>
              setFormData({
                ...formData,
                original_price: e.target.value
                  ? parseFloat(e.target.value)
                  : null,
              })
            }
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
      </div>

      {/* Personalização (para produto "Personalizar" de cada colecção) */}
      {canBeCustomizable && (
        <div className="mb-4 p-4 bg-white border border-gray-200 rounded-md flex flex-col sm:flex-row sm:items-center gap-4">
          <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(formData.is_customizable)}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  is_customizable: e.target.checked,
                })
              }
              className="rounded border-gray-300"
            />
            Produto de personalização (mostra campo de texto próprio na loja)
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
                className="w-24 px-2 py-1 text-sm border border-gray-300 rounded-md"
              />
            </div>
          )}
        </div>
      )}

      {/* Imagens: Upload directo + fallback por URL */}
      <div className="mb-4">
        <label className="block text-sm font-medium mb-2">Fotografias</label>

        <div className="mb-3">
          <label className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 rounded-md hover:border-accent hover:text-accent cursor-pointer transition-colors text-sm font-medium">
            {uploading ? (
              <Loader size={16} className="animate-spin" />
            ) : (
              <Upload size={16} />
            )}
            {uploading
              ? "A carregar fotografia..."
              : "Anexar fotografia(s) do computador"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              disabled={uploading}
              onChange={handleFileUpload}
              className="hidden"
              data-testid="product-image-upload"
            />
          </label>
          <span className="ml-3 text-xs text-gray-500">
            JPG, PNG ou WEBP (máx. 5 MB por imagem)
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 mb-3">
          <input
            type="url"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="Ou colar URL de imagem (opcional)"
            className="flex-1 px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
          />
          <button
            type="button"
            onClick={addImage}
            className="px-4 py-2 text-sm bg-gray-200 rounded-md hover:bg-gray-300 transition-colors"
          >
            Adicionar URL
          </button>
        </div>

        {formData.images && formData.images.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {formData.images.map((img, idx) => (
              <div key={`${img}-${idx}`} className="relative">
                <img
                  src={img}
                  alt=""
                  className="w-20 h-20 object-cover rounded border border-gray-200"
                />
                <button
                  type="button"
                  onClick={() => removeImage(idx)}
                  className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center hover:bg-red-600"
                  aria-label="Remover imagem"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="submit"
          disabled={saving || uploading}
          className="inline-flex items-center justify-center gap-2 px-6 py-2 bg-accent text-white rounded-md hover:bg-red-700 transition-colors disabled:opacity-50"
          data-testid="product-form-save"
        >
          {saving ? (
            <Loader className="animate-spin" size={16} />
          ) : (
            <Save size={16} />
          )}
          {saving ? "A GUARDAR..." : "GUARDAR"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-6 py-2 bg-gray-200 rounded-md hover:bg-gray-300 transition-colors"
        >
          CANCELAR
        </button>
      </div>
    </form>
  );
};

export default ProductForm;
