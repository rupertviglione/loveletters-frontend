import React, { useState, useEffect, useCallback } from "react";
import { toast } from "react-hot-toast";
import {
  Save,
  Loader,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Layers,
  FileText,
  RotateCcw,
  Upload,
  Image as ImageIcon,
  FolderOpen,
} from "lucide-react";
import {
  adminGetSettings,
  adminUpdateSettings,
  adminUploadImage,
  formatApiError,
} from "@/services/api";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_COLLECTIONS,
  DEFAULT_PAGE_CONTENT,
  normalizeCategories,
  normalizeCollections,
  normalizePageContent,
  slugifyCategoryId,
} from "@/utils/storeDefaults";

const ContentTab = ({ token }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingColIdx, setUploadingColIdx] = useState(null);

  const [categories, setCategories] = useState(() =>
    DEFAULT_CATEGORIES.map((c) => ({ ...c })),
  );
  const [collections, setCollections] = useState(() =>
    DEFAULT_COLLECTIONS.map((c) => ({ ...c })),
  );
  const [pageContent, setPageContent] = useState(() => ({
    ...DEFAULT_PAGE_CONTENT,
  }));

  const [newCatLabel, setNewCatLabel] = useState("");
  const [newColLabel, setNewColLabel] = useState("");
  const [activeSection, setActiveSection] = useState("categories");

  const loadContent = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminGetSettings(token);
      setCategories(normalizeCategories(data?.categories));
      setCollections(normalizeCollections(data?.collections));
      setPageContent(normalizePageContent(data?.page_content));
    } catch (err) {
      toast.error(formatApiError(err, "Erro ao carregar conteúdos."));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadContent();
  }, [loadContent]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanCategories = normalizeCategories(categories);
      const cleanCollections = normalizeCollections(collections);
      const cleanPageContent = normalizePageContent(pageContent);
      const updated = await adminUpdateSettings(token, {
        categories: cleanCategories,
        collections: cleanCollections,
        page_content: cleanPageContent,
      });
      if (updated) {
        setCategories(normalizeCategories(updated.categories));
        setCollections(normalizeCollections(updated.collections));
        setPageContent(normalizePageContent(updated.page_content));
      }
      toast.success("Categorias, colecções e páginas guardadas!");
    } catch (err) {
      toast.error(formatApiError(err, "Erro ao guardar alterações."));
    } finally {
      setSaving(false);
    }
  };

  // --- Categorias ---
  const addCategory = () => {
    const label = newCatLabel.trim();
    if (!label) return;
    const id = slugifyCategoryId(label);
    if (!id || id === "all" || id === "rascunhos") {
      toast.error("Escolhe outro nome para a categoria.");
      return;
    }
    if (categories.some((c) => c.id === id)) {
      toast.error("Já existe uma categoria com esse identificador.");
      return;
    }
    setCategories((prev) => [
      ...prev,
      {
        id,
        label,
        visible: true,
        has_collections: false,
        intro_title: "",
        intro_text: "",
      },
    ]);
    setNewCatLabel("");
  };

  const updateCategory = (index, field, value) => {
    setCategories((prev) =>
      prev.map((cat, idx) => (idx === index ? { ...cat, [field]: value } : cat)),
    );
  };

  const moveCategory = (index, direction) => {
    setCategories((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const removeCategory = (index) => {
    if (categories.length <= 1) {
      toast.error("Tem de existir pelo menos uma categoria.");
      return;
    }
    setCategories((prev) => prev.filter((_, idx) => idx !== index));
  };

  // --- Colecções ---
  const addCollection = () => {
    const label = newColLabel.trim();
    if (!label) return;
    const id = slugifyCategoryId(label);
    if (!id || id === "all") {
      toast.error("Escolhe outro nome para a colecção.");
      return;
    }
    if (collections.some((c) => c.id === id)) {
      toast.error("Já existe uma colecção com esse identificador.");
      return;
    }
    setCollections((prev) => [
      ...prev,
      {
        id,
        label,
        visible: true,
        image: "",
      },
    ]);
    setNewColLabel("");
  };

  const updateCollection = (index, field, value) => {
    setCollections((prev) =>
      prev.map((col, idx) => (idx === index ? { ...col, [field]: value } : col)),
    );
  };

  const moveCollection = (index, direction) => {
    setCollections((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const removeCollection = (index) => {
    if (collections.length <= 1) {
      toast.error("Tem de existir pelo menos uma colecção.");
      return;
    }
    setCollections((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCollectionImageUpload = async (index, file) => {
    if (!file) return;
    setUploadingColIdx(index);
    try {
      const res = await adminUploadImage(token, file);
      if (res?.url) {
        updateCollection(index, "image", res.url);
        toast.success("Fotografia da colecção carregada! Não te esqueças de Guardar.");
      }
    } catch (err) {
      toast.error(formatApiError(err, "Erro ao carregar fotografia."));
    } finally {
      setUploadingColIdx(null);
    }
  };

  // --- Páginas ---
  const updateField = (key, value) => {
    setPageContent((prev) => ({ ...prev, [key]: value }));
  };

  if (loading) {
    return (
      <div className="text-center py-12">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-accent"></div>
        <p className="mt-4 text-gray-600">A carregar páginas e categorias...</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-syne font-bold">
            Páginas, Categorias & Colecções
          </h2>
          <p className="text-xs text-gray-500">
            Cria, ordena ou oculta categorias e colecções (com foto) e edita os textos das páginas sem mexer no código.
          </p>
        </div>

        <button
          type="submit"
          disabled={saving || uploadingColIdx !== null}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-accent text-white text-sm font-semibold rounded-md hover:bg-red-700 transition-colors disabled:opacity-50"
        >
          {saving ? (
            <Loader size={16} className="animate-spin" />
          ) : (
            <Save size={16} />
          )}
          {saving ? "A guardar..." : "Guardar alterações"}
        </button>
      </div>

      {/* Sub-navegação */}
      <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-3">
        {[
          {
            id: "categories",
            label: "Categorias da Loja",
            icon: <Layers size={14} />,
          },
          {
            id: "collections",
            label: "Colecções",
            icon: <FolderOpen size={14} />,
          },
          { id: "home", label: "Página Inicial", icon: <FileText size={14} /> },
          {
            id: "shop_contact",
            label: "Loja & Contacto",
            icon: <FileText size={14} />,
          },
          {
            id: "shipping",
            label: "Envios & Devoluções",
            icon: <FileText size={14} />,
          },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveSection(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              activeSection === item.id
                ? "bg-gray-900 text-white"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      {/* 1. CATEGORIAS */}
      {activeSection === "categories" && (
        <div className="space-y-4">
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-gray-600">
              Nova categoria
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newCatLabel}
                onChange={(e) => setNewCatLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCategory();
                  }
                }}
                placeholder="Ex: Cadernos, Edição Limitada, Natal..."
                className="flex-1 px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
              <button
                type="button"
                onClick={addCategory}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-gray-900 text-white rounded-md hover:bg-gray-800"
              >
                <Plus size={15} /> Adicionar categoria
              </button>
            </div>
            <p className="text-[11px] text-gray-500">
              Nota: ocultar uma categoria esconde-a apenas da loja pública — os produtos continuam guardados no backoffice.
            </p>
          </div>

          <div className="space-y-3">
            {categories.map((cat, idx) => (
              <div
                key={cat.id}
                className={`border rounded-lg p-4 space-y-3 ${
                  cat.visible
                    ? "bg-white border-gray-200"
                    : "bg-gray-50 border-gray-200 opacity-80"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                    <input
                      type="text"
                      value={cat.label}
                      onChange={(e) =>
                        updateCategory(idx, "label", e.target.value)
                      }
                      className="px-2.5 py-1.5 text-sm font-semibold border border-gray-300 rounded-md w-full max-w-xs"
                    />
                    <span className="text-[11px] font-mono text-gray-400">
                      #{cat.id}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateCategory(idx, "visible", !cat.visible)
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold border ${
                        cat.visible
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-gray-200 text-gray-700 border-gray-300"
                      }`}
                    >
                      {cat.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                      {cat.visible ? "Visível" : "Oculta"}
                    </button>

                    <button
                      type="button"
                      onClick={() => moveCategory(idx, -1)}
                      disabled={idx === 0}
                      className="p-1.5 border border-gray-200 rounded hover:bg-gray-100 disabled:opacity-30"
                      title="Subir"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveCategory(idx, 1)}
                      disabled={idx === categories.length - 1}
                      className="p-1.5 border border-gray-200 rounded hover:bg-gray-100 disabled:opacity-30"
                      title="Descer"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCategory(idx)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                      title="Remover categoria"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-100">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                      Título de destaque no topo do separador (opcional)
                    </label>
                    <input
                      type="text"
                      value={cat.intro_title || ""}
                      onChange={(e) =>
                        updateCategory(idx, "intro_title", e.target.value)
                      }
                      placeholder="Ex: Better Together"
                      className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                      Frase de introdução no topo do separador (opcional)
                    </label>
                    <input
                      type="text"
                      value={cat.intro_text || ""}
                      onChange={(e) =>
                        updateCategory(idx, "intro_text", e.target.value)
                      }
                      placeholder="Ex: Porque há coisas que fazem mais sentido juntas."
                      className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-gray-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(cat.has_collections)}
                    onChange={(e) =>
                      updateCategory(idx, "has_collections", e.target.checked)
                    }
                    className="w-3.5 h-3.5 rounded border-gray-300 accent-accent"
                  />
                  Agrupar por colecções (ex.: O poema e tu, Era uma vez...)
                </label>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. COLECÇÕES */}
      {activeSection === "collections" && (
        <div className="space-y-4">
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-gray-600">
              Nova colecção
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newColLabel}
                onChange={(e) => setNewColLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCollection();
                  }
                }}
                placeholder="Ex: Amor Próprio, Cartas de Verão..."
                className="flex-1 px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
              <button
                type="button"
                onClick={addCollection}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-gray-900 text-white rounded-md hover:bg-gray-800"
              >
                <Plus size={15} /> Adicionar colecção
              </button>
            </div>
            <p className="text-[11px] text-gray-500">
              As colecções aparecem dentro das categorias que têm «Agrupar por colecções» activo (ex.: T-shirts e Tote Bags). Ocultar uma colecção esconde-a apenas da loja pública.
            </p>
          </div>

          <div className="space-y-3">
            {collections.map((col, idx) => {
              const isUploading = uploadingColIdx === idx;
              return (
                <div
                  key={col.id}
                  className={`border rounded-lg p-4 flex flex-col sm:flex-row gap-4 ${
                    col.visible
                      ? "bg-white border-gray-200"
                      : "bg-gray-50 border-gray-200 opacity-80"
                  }`}
                >
                  {/* Miniatura da capa */}
                  <div className="w-24 h-32 rounded-md border border-gray-200 bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center">
                    {col.image ? (
                      <img
                        src={col.image}
                        alt={col.label}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon size={24} className="text-gray-300" />
                    )}
                  </div>

                  {/* Campos e acções */}
                  <div className="flex-1 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                        <input
                          type="text"
                          value={col.label}
                          onChange={(e) =>
                            updateCollection(idx, "label", e.target.value)
                          }
                          className="px-2.5 py-1.5 text-sm font-semibold border border-gray-300 rounded-md w-full max-w-xs"
                        />
                        <span className="text-[11px] font-mono text-gray-400">
                          #{col.id}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateCollection(idx, "visible", !col.visible)
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold border ${
                            col.visible
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-gray-200 text-gray-700 border-gray-300"
                          }`}
                        >
                          {col.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                          {col.visible ? "Visível" : "Oculta"}
                        </button>

                        <button
                          type="button"
                          onClick={() => moveCollection(idx, -1)}
                          disabled={idx === 0}
                          className="p-1.5 border border-gray-200 rounded hover:bg-gray-100 disabled:opacity-30"
                          title="Subir"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveCollection(idx, 1)}
                          disabled={idx === collections.length - 1}
                          className="p-1.5 border border-gray-200 rounded hover:bg-gray-100 disabled:opacity-30"
                          title="Descer"
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCollection(idx)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                          title="Remover colecção"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-[11px] font-semibold text-gray-500">
                        Fotografia de capa da colecção
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-gray-100 hover:bg-gray-200 border border-gray-300 rounded-md cursor-pointer shrink-0">
                          {isUploading ? (
                            <Loader size={14} className="animate-spin text-accent" />
                          ) : (
                            <Upload size={14} />
                          )}
                          {isUploading ? "A carregar..." : "Carregar foto"}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            disabled={isUploading}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              handleCollectionImageUpload(idx, file);
                            }}
                            className="hidden"
                          />
                        </label>
                        <input
                          type="url"
                          value={col.image || ""}
                          onChange={(e) =>
                            updateCollection(idx, "image", e.target.value)
                          }
                          placeholder="Ou cola aqui um URL de imagem (https://...)"
                          className="flex-1 px-2.5 py-1.5 text-xs border border-gray-300 rounded-md font-mono"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. PÁGINA INICIAL */}
      {activeSection === "home" && (
        <div className="bg-gray-50 border border-gray-200 rounded-lg p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Subtítulo do Herói
              </label>
              <input
                type="text"
                value={pageContent.home_hero_subtitle}
                onChange={(e) =>
                  updateField("home_hero_subtitle", e.target.value)
                }
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Texto do botão principal
              </label>
              <input
                type="text"
                value={pageContent.home_hero_cta}
                onChange={(e) => updateField("home_hero_cta", e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Manifesto — Parágrafo 1
            </label>
            <textarea
              rows={3}
              value={pageContent.home_manifesto_p1}
              onChange={(e) => updateField("home_manifesto_p1", e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Manifesto — Parágrafo 2
            </label>
            <textarea
              rows={3}
              value={pageContent.home_manifesto_p2}
              onChange={(e) => updateField("home_manifesto_p2", e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Frase de destaque do Manifesto (deixa vazio para ocultar)
            </label>
            <input
              type="text"
              value={pageContent.home_manifesto_signature}
              onChange={(e) =>
                updateField("home_manifesto_signature", e.target.value)
              }
              className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
            />
          </div>

          <div className="pt-3 border-t border-gray-200 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Bloco Sustentabilidade — Título
              </label>
              <input
                type="text"
                value={pageContent.home_we_care_title}
                onChange={(e) =>
                  updateField("home_we_care_title", e.target.value)
                }
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Bloco Sustentabilidade — Texto
              </label>
              <textarea
                rows={4}
                value={pageContent.home_we_care_text}
                onChange={(e) =>
                  updateField("home_we_care_text", e.target.value)
                }
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-gray-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Frase editorial grande no fundo (opcional)
              </label>
              <input
                type="text"
                value={pageContent.home_editorial_phrase}
                onChange={(e) =>
                  updateField("home_editorial_phrase", e.target.value)
                }
                placeholder="Vazio = oculta (ex.: THIS IS A LOVE POEM.)"
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Texto da faixa vermelha deslizante
              </label>
              <input
                type="text"
                value={pageContent.marquee_cta}
                onChange={(e) => updateField("marquee_cta", e.target.value)}
                placeholder="VER COLECÇÕES"
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
            </div>
          </div>
        </div>
      )}

      {/* 4. LOJA & CONTACTO */}
      {activeSection === "shop_contact" && (
        <div className="bg-gray-50 border border-gray-200 rounded-lg p-5 space-y-5">
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-gray-600">
              Página Loja
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Título
                </label>
                <input
                  type="text"
                  value={pageContent.shop_title}
                  onChange={(e) => updateField("shop_title", e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Subtítulo
                </label>
                <input
                  type="text"
                  value={pageContent.shop_subtitle}
                  onChange={(e) => updateField("shop_subtitle", e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-gray-200 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-gray-600">
              Página Contacto
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Título
                </label>
                <input
                  type="text"
                  value={pageContent.contact_title}
                  onChange={(e) => updateField("contact_title", e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Frase por baixo da máquina de escrever
                </label>
                <input
                  type="text"
                  value={pageContent.contact_subtitle}
                  onChange={(e) =>
                    updateField("contact_subtitle", e.target.value)
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. ENVIOS & DEVOLUÇÕES */}
      {activeSection === "shipping" && (
        <div className="bg-gray-50 border border-gray-200 rounded-lg p-5 space-y-4">
          <p className="text-[11px] text-gray-500">
            Cada linha nova (Enter) cria um parágrafo ou ponto separado na página pública.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Título da página
              </label>
              <input
                type="text"
                value={pageContent.shipping_title}
                onChange={(e) => updateField("shipping_title", e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                Subtítulo
              </label>
              <input
                type="text"
                value={pageContent.shipping_subtitle}
                onChange={(e) =>
                  updateField("shipping_subtitle", e.target.value)
                }
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
            </div>
          </div>

          {[
            { key: "shipping_how_to_order", label: "Como adquirir", rows: 4 },
            {
              key: "shipping_personalisation",
              label: "Personalização",
              rows: 4,
            },
            { key: "shipping_delivery", label: "Envio", rows: 4 },
            { key: "shipping_exchanges", label: "Troca", rows: 3 },
            { key: "shipping_returns", label: "Devolução", rows: 4 },
          ].map((sec) => (
            <div key={sec.key}>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                {sec.label}
              </label>
              <textarea
                rows={sec.rows}
                value={pageContent[sec.key]}
                onChange={(e) => updateField(sec.key, e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={() => {
            setCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c })));
            setCollections(DEFAULT_COLLECTIONS.map((c) => ({ ...c })));
            setPageContent({ ...DEFAULT_PAGE_CONTENT });
            toast("Valores padrão carregados. Clica em Guardar para aplicar.");
          }}
          className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-800"
        >
          <RotateCcw size={13} /> Repor textos, categorias e colecções originais
        </button>

        <button
          type="submit"
          disabled={saving || uploadingColIdx !== null}
          className="inline-flex items-center gap-2 px-6 py-2.5 bg-accent text-white text-sm font-semibold rounded-md hover:bg-red-700 transition-colors disabled:opacity-50"
        >
          {saving ? (
            <Loader size={16} className="animate-spin" />
          ) : (
            <Save size={16} />
          )}
          {saving ? "A guardar..." : "Guardar alterações"}
        </button>
      </div>
    </form>
  );
};

export default ContentTab;
