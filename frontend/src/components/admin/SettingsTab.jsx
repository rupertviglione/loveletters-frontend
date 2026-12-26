import React, { useState, useEffect, useCallback } from "react";
import { toast } from "react-hot-toast";
import { Save, Loader, Truck, Landmark, Bell } from "lucide-react";
import {
  adminGetSettings,
  adminUpdateSettings,
  formatApiError,
} from "@/services/api";

const SettingsTab = ({ token }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    free_shipping_threshold: 50,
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
          free_shipping_threshold: data.free_shipping_threshold ?? 50,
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await adminUpdateSettings(token, {
        free_shipping_threshold: Number(form.free_shipping_threshold) || 0,
        portugal_shipping_cost: Number(form.portugal_shipping_cost) || 0,
        europe_shipping_cost: Number(form.europe_shipping_cost) || 0,
        free_shipping_banner: form.free_shipping_banner.trim(),
        announcement_banner: form.announcement_banner.trim(),
        bank_transfer_iban: form.bank_transfer_iban.trim(),
        bank_transfer_holder: form.bank_transfer_holder.trim(),
        contact_email: form.contact_email.trim(),
      });
      if (updated) {
        setForm((prev) => ({ ...prev, ...updated }));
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

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-xl font-syne font-bold">Definições da Loja</h2>
        <p className="text-xs text-gray-500">
          Altera portes de envio, barra de aviso e dados de transferência bancária em tempo real.
        </p>
      </div>

      {/* Envios */}
      <div className="bg-gray-50 border border-gray-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-gray-700">
          <Truck size={16} className="text-accent" />
          Envios e portes
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              Envio grátis a partir de (€)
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
          </div>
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
          <label className="block text-xs font-semibold text-gray-600 mb-1">
            Texto normal da barra superior
          </label>
          <input
            type="text"
            value={form.free_shipping_banner}
            onChange={(e) =>
              setForm({ ...form, free_shipping_banner: e.target.value })
            }
            placeholder="Envio gratuito na Europa em compras acima de 50€"
            className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-md"
          />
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
        {saving ? <Loader size={16} className="animate-spin" /> : <Save size={16} />}
        {saving ? "A guardar..." : "Guardar definições"}
      </button>
    </form>
  );
};

export default SettingsTab;