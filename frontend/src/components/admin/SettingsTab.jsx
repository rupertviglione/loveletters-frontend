import React, { useState, useEffect, useCallback, useMemo } from "react";
import { toast } from "react-hot-toast";
import { Save, Loader, Truck, Landmark, Bell } from "lucide-react";
import {
  adminGetSettings,
  adminUpdateSettings,
  formatApiError,
} from "@/services/api";

const SHIPPING_SCOPES = [
  {
    id: "portugal",
    label: "Só Portugal",
    hint: "Grátis em Portugal acima do mínimo; resto da Europa paga sempre portes.",
  },
  {
    id: "europe",
    label: "Portugal e Europa (mesmo mínimo)",
    hint: "O mesmo valor mínimo de envio gratuito aplica-se a Portugal e ao resto da Europa.",
  },
  {
    id: "custom",
    label: "Mínimos diferentes (Portugal vs. Europa)",
    hint: "Define um valor mínimo para Portugal e outro valor diferente para o resto da Europa.",
  },
  {
    id: "none",
    label: "Sem envio gratuito",
    hint: "Todas as encomendas pagam portes (Portugal e Europa).",
  },
];

const fmtEur = (val) => {
  const n = Number(val) || 0;
  return Number.isInteger(n) ? `${n}€` : `${n.toFixed(2)}€`;
};

const SettingsTab = ({ token }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    free_shipping_scope: "portugal",
    free_shipping_threshold: 50,
    free_shipping_threshold_europe: 100,
    portugal_shipping_cost: 8,
    europe_shipping_cost: 15,
    free_shipping_banner: "",
    announcement_banner: "",
    bank_transfer_iban: "",
    bank_transfer_holder: "Love Letters",
    contact_email: "hello@weloveloveletters.com",
  });

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminGetSettings(token);
      if (data) {
        setForm({
          free_shipping_scope: data.free_shipping_scope || "portugal",
          free_shipping_threshold: data.free_shipping_threshold ?? 50,
          free_shipping_threshold_europe:
            data.free_shipping_threshold_europe ?? 100,
          portugal_shipping_cost: data.portugal_shipping_cost ?? 8,
          europe_shipping_cost: data.europe_shipping_cost ?? 15,
          free_shipping_banner: data.free_shipping_banner || "",
          announcement_banner: data.announcement_banner || "",
          bank_transfer_iban: data.bank_transfer_iban || "",
          bank_transfer_holder: data.bank_transfer_holder || "Love Letters",
          contact_email: data.contact_email || "hello@weloveloveletters.com",
        });
      }
    } catch (err) {
      toast.error(formatApiError(err, "Erro ao carregar definições da loja."));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const autoPreviewBanner = useMemo(() => {
    const scope = form.free_shipping_scope || "portugal";
    const tPt = Number(form.free_shipping_threshold) || 0;
    const tEu = Number(form.free_shipping_threshold_europe) || 0;
    const cPt = fmtEur(form.portugal_shipping_cost);
    const cEu = fmtEur(form.europe_shipping_cost);

    if (scope === "portugal") {
      return tPt <= 0
        ? "Envio gratuito em Portugal"
        : `Envio gratuito em Portugal acima de ${fmtEur(tPt)}`;
    }
    if (scope === "europe") {
      return tPt <= 0
        ? "Envio gratuito na Europa"
        : `Envio gratuito na Europa acima de ${fmtEur(tPt)}`;
    }
    if (scope === "custom") {
      const ptPart = tPt <= 0 ? "Portugal grátis" : `Portugal > ${fmtEur(tPt)}`;
      const euPart = tEu <= 0 ? "Europa grátis" : `Europa > ${fmtEur(tEu)}`;
      return `Envio grátis: ${ptPart} · ${euPart}`;
    }
    return `Portes de envio: Portugal ${cPt} · Europa ${cEu}`;
  }, [
    form.free_shipping_scope,
    form.free_shipping_threshold,
    form.free_shipping_threshold_europe,
    form.portugal_shipping_cost,
    form.europe_shipping_cost,
  ]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await adminUpdateSettings(token, {
        free_shipping_scope: form.free_shipping_scope || "portugal",
        free_shipping_threshold: Math.max(
          0,
          Number(form.free_shipping_threshold) || 0,
        ),
        free_shipping_threshold_europe: Math.max(
          0,
          Number(form.free_shipping_threshold_europe) || 0,
        ),
        portugal_shipping_cost: Math.max(
          0,
          Number(form.portugal_shipping_cost) || 0,
        ),
        europe_shipping_cost: Math.max(
          0,
          Number(form.europe_shipping_cost) || 0,
        ),
        free_shipping_banner: form.free_shipping_banner.trim(),
        announcement_banner: form.announcement_banner.trim(),
        bank_transfer_iban: form.bank_transfer_iban.trim(),
        bank_transfer_holder: form.bank_transfer_holder.trim(),
        contact_email: form.contact_email.trim(),
      });
      if (updated) {
        setForm((prev) => ({
          ...prev,
          free_shipping_scope: updated.free_shipping_scope || prev.free_shipping_scope,
          free_shipping_threshold:
            updated.free_shipping_threshold ?? prev.free_shipping_threshold,
          free_shipping_threshold_europe:
            updated.free_shipping_threshold_europe ??
            prev.free_shipping_threshold_europe,
          portugal_shipping_cost:
            updated.portugal_shipping_cost ?? prev.portugal_shipping_cost,
          europe_shipping_cost:
            updated.europe_shipping_cost ?? prev.europe_shipping_cost,
          free_shipping_banner: updated.free_shipping_banner ?? "",
          announcement_banner: updated.announcement_banner ?? "",
          bank_transfer_iban: updated.bank_transfer_iban ?? "",
          bank_transfer_holder: updated.bank_transfer_holder ?? "",
          contact_email: updated.contact_email ?? "",
        }));
      }
      toast.success("Definições da loja guardadas!");
    } catch (err) {
      toast.error(formatApiError(err, "Erro ao guardar definições."));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="text-center py-12">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-accent"></div>
        <p className="mt-4 text-gray-600">A carregar definições...</p>
      </div>
    );
  }

  const scope = form.free_shipping_scope || "portugal";

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-xl font-syne font-bold">Definições da Loja</h2>
        <p className="text-xs text-gray-500">
          Altera regras de envio gratuito, portes, barra de aviso e dados de transferência bancária em tempo real.
        </p>
      </div>

      {/* Envios */}
      <div className="bg-gray-50 border border-gray-200 rounded-lg p-5 space-y-5">
        <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-gray-700">
          <Truck size={16} className="text-accent" />
          Envios e portes
        </div>

        {/* Onde há envio gratuito */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-gray-700">
            Onde aplicar envio gratuito?
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SHIPPING_SCOPES.map((opt) => {
              const active = scope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setForm({ ...form, free_shipping_scope: opt.id })
                  }
                  className={`text-left p-3 rounded-md border transition-colors ${
                    active
                      ? "border-accent bg-red-50/60 ring-1 ring-accent"
                      : "border-gray-300 bg-white hover:border-gray-400"
                  }`}
                >
                  <p className="text-xs font-bold text-gray-900">{opt.label}</p>
                  <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">
                    {opt.hint}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Valores mínimos de envio gratuito */}
        {scope !== "none" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-gray-200">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">
                {scope === "europe"
                  ? "Envio grátis a partir de (€ — toda a Europa)"
                  : "Envio grátis Portugal a partir de (€)"}
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={form.free_shipping_threshold}
                onChange={(e) =>
                  setForm({ ...form, free_shipping_threshold: e.target.value })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
              />
              <p className="text-[11px] text-gray-400 mt-1">
                Coloca 0 para oferecer envio grátis sem valor mínimo.
              </p>
            </div>

            {scope === "custom" && (
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">
                  Envio grátis Resto da Europa a partir de (€)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={form.free_shipping_threshold_europe}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      free_shipping_threshold_europe: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Coloca 0 para envio grátis sem mínimo no resto da Europa.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Valores dos portes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-gray-200">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Portes Portugal (€)
            </label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={form.portugal_shipping_cost}
              onChange={(e) =>
                setForm({ ...form, portugal_shipping_cost: e.target.value })
              }
              className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Portes Resto da Europa (€)
            </label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={form.europe_shipping_cost}
              onChange={(e) =>
                setForm({ ...form, europe_shipping_cost: e.target.value })
              }
              className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
            />
          </div>
        </div>
      </div>

      {/* Barra superior e avisos */}
      <div className="bg-gray-50 border border-gray-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-gray-700">
          <Bell size={16} className="text-accent" />
          Barra superior e aviso temporário
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-xs font-semibold text-gray-600">
              Texto personalizado da barra superior (opcional)
            </label>
            {form.free_shipping_banner && (
              <button
                type="button"
                onClick={() => setForm({ ...form, free_shipping_banner: "" })}
                className="text-[11px] text-accent underline"
              >
                Usar texto automático
              </button>
            )}
          </div>
          <input
            type="text"
            value={form.free_shipping_banner}
            onChange={(e) =>
              setForm({ ...form, free_shipping_banner: e.target.value })
            }
            placeholder={`Automático: ${autoPreviewBanner}`}
            className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
          />
          <p className="text-[11px] text-gray-500 mt-1">
            Se deixares vazio, a loja mostra automaticamente:{" "}
            <span className="font-mono font-semibold text-gray-700">
              {autoPreviewBanner}
            </span>
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">
            Aviso temporário (opcional — ex.: férias ou prazo alargado)
          </label>
          <input
            type="text"
            value={form.announcement_banner}
            onChange={(e) =>
              setForm({ ...form, announcement_banner: e.target.value })
            }
            placeholder="Se preenchido, substitui o texto da barra superior até ser apagado."
            className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
          />
        </div>
      </div>

      {/* Transferência Bancária e Contacto */}
      <div className="bg-gray-50 border border-gray-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-gray-700">
          <Landmark size={16} className="text-accent" />
          Transferência bancária e contacto
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Titular da conta
            </label>
            <input
              type="text"
              value={form.bank_transfer_holder}
              onChange={(e) =>
                setForm({ ...form, bank_transfer_holder: e.target.value })
              }
              className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              E-mail de contacto da loja
            </label>
            <input
              type="email"
              value={form.contact_email}
              onChange={(e) =>
                setForm({ ...form, contact_email: e.target.value })
              }
              className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">
            IBAN
          </label>
          <input
            type="text"
            value={form.bank_transfer_iban}
            onChange={(e) =>
              setForm({ ...form, bank_transfer_iban: e.target.value })
            }
            placeholder="PT50 0000 0000 0000 0000 0000 0"
            className="w-full px-3 py-2 text-sm font-mono bg-white border border-gray-300 rounded-md"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="inline-flex items-center gap-2 px-6 py-2.5 bg-accent text-white text-sm font-semibold rounded-md hover:bg-red-700 transition-colors disabled:opacity-50"
      >
        {saving ? (
          <Loader size={16} className="animate-spin" />
        ) : (
          <Save size={16} />
        )}
        {saving ? "A guardar..." : "Guardar definições"}
      </button>
    </form>
  );
};

export default SettingsTab;
