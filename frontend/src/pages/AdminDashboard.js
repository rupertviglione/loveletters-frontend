import React, { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  LogOut,
  Package,
  ShoppingBag,
  Mail,
  Send,
  Clock,
  FileText,
  Settings,
  Layers,
  ExternalLink,
} from "lucide-react";
import { adminVerify, adminGetNotifications } from "@/services/api";
import ProductsTab from "@/components/admin/ProductsTab";
import OrdersTab from "@/components/admin/OrdersTab";
import ContactsTab from "@/components/admin/ContactsTab";
import OutboxTab from "@/components/admin/OutboxTab";
import EmailsTab from "@/components/admin/EmailsTab";
import SettingsTab from "@/components/admin/SettingsTab";
import ContentTab from "@/components/admin/ContentTab";

const NOTIFY_POLL_MS = 30000;
const EXPIRY_WARN_THRESHOLD_MIN = 30;
const VALID_TABS = new Set([
  "products",
  "orders",
  "contacts",
  "outbox",
  "emails",
  "content",
  "settings",
]);

const AdminDashboard = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab") || "products";
  const activeTab = VALID_TABS.has(rawTab) ? rawTab : "products";

  const [unseenOrders, setUnseenOrders] = useState(0);
  const [unseenContacts, setUnseenContacts] = useState(0);
  const [expiresInMin, setExpiresInMin] = useState(null);
  const autoLogoutRef = useRef(null);
  const navigate = useNavigate();
  const token = localStorage.getItem("admin_token");

  useEffect(() => {
    if (!searchParams.get("tab")) {
      setSearchParams({ tab: "products" }, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const handleTabChange = (nextTab) => {
    if (
      nextTab === activeTab &&
      !searchParams.get("edit") &&
      !searchParams.get("new")
    ) {
      return;
    }
    setSearchParams({ tab: nextTab });
  };

  const verifyAuth = useCallback(async () => {
    try {
      const data = await adminVerify(token);
      const mins = Number(data?.token_expires_in_minutes);
      if (Number.isFinite(mins) && mins >= 0) {
        setExpiresInMin(Math.floor(mins));
      }
    } catch (err) {
      if (err?.status === 401) {
        localStorage.removeItem("admin_token");
        if (
          typeof window !== "undefined" &&
          !window.location.pathname.startsWith("/admin/login")
        ) {
          window.location.replace("/admin/login?expired=1");
        }
      }
    }
  }, [token]);

  const fetchNotifications = useCallback(async () => {
    if (!token) return;
    try {
      const data = await adminGetNotifications(token);
      setUnseenOrders(Number(data?.orders || 0));
      setUnseenContacts(Number(data?.messages ?? data?.contacts ?? 0));
    } catch (err) {
      if (process.env.NODE_ENV !== "production") {
        console.error("Error fetching admin notifications:", err);
      }
    }
  }, [token]);

  useEffect(() => {
    if (!token) {
      navigate("/admin/login");
      return;
    }
    verifyAuth();
  }, [token, navigate, verifyAuth]);

  useEffect(() => {
    if (!token) return undefined;
    fetchNotifications();
    const interval = setInterval(fetchNotifications, NOTIFY_POLL_MS);
    const onFocus = fetchNotifications;
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [token, fetchNotifications]);

  const handleLogout = () => {
    localStorage.removeItem("admin_token");
    navigate("/admin/login");
  };

  useEffect(() => {
    if (autoLogoutRef.current) {
      clearTimeout(autoLogoutRef.current);
      autoLogoutRef.current = null;
    }
    if (expiresInMin == null || expiresInMin < 0) return undefined;
    const ms = Math.max(1000, expiresInMin * 60 * 1000);
    autoLogoutRef.current = setTimeout(() => {
      localStorage.removeItem("admin_token");
      window.location.replace("/admin/login?expired=1");
    }, ms);
    return () => {
      if (autoLogoutRef.current) clearTimeout(autoLogoutRef.current);
    };
  }, [expiresInMin]);

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b border-gray-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center py-3.5 gap-3">
            <div className="flex items-center gap-3">
              <h1 className="text-xl sm:text-2xl font-syne font-bold">
                BACKOFFICE
              </h1>
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-md transition-colors"
              >
                Ver loja <ExternalLink size={12} />
              </a>
            </div>
            <div className="flex items-center gap-3">
              {expiresInMin != null &&
                expiresInMin >= 0 &&
                expiresInMin <= EXPIRY_WARN_THRESHOLD_MIN && (
                  <span
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-medium"
                    data-testid="admin-session-expiry"
                    title={`Sessão expira em ${expiresInMin} min`}
                  >
                    <Clock size={12} />
                    Sessão expira em {expiresInMin} min
                  </span>
                )}
              <button
                onClick={handleLogout}
                className="flex items-center gap-2 px-3 py-1.5 text-sm text-gray-700 hover:text-accent transition-colors"
                data-testid="admin-logout"
              >
                <LogOut size={18} />
                <span>Sair</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="bg-white rounded-lg shadow mb-6">
          <div className="flex border-b border-gray-200 overflow-x-auto">
            <TabButton
              active={activeTab === "products"}
              onClick={() => handleTabChange("products")}
              icon={<Package size={18} />}
              label="PRODUTOS"
              testId="admin-tab-products"
            />
            <TabButton
              active={activeTab === "orders"}
              onClick={() => handleTabChange("orders")}
              icon={<ShoppingBag size={18} />}
              label="ENCOMENDAS"
              badge={unseenOrders}
              testId="admin-tab-orders"
            />
            <TabButton
              active={activeTab === "contacts"}
              onClick={() => handleTabChange("contacts")}
              icon={<Mail size={18} />}
              label="MENSAGENS"
              badge={unseenContacts}
              testId="admin-tab-contacts"
            />
            <TabButton
              active={activeTab === "outbox"}
              onClick={() => handleTabChange("outbox")}
              icon={<Send size={18} />}
              label="OUTBOX"
              testId="admin-tab-outbox"
            />
            <TabButton
              active={activeTab === "emails"}
              onClick={() => handleTabChange("emails")}
              icon={<FileText size={18} />}
              label="EMAILS"
              testId="admin-tab-emails"
            />
            <TabButton
              active={activeTab === "content"}
              onClick={() => handleTabChange("content")}
              icon={<Layers size={18} />}
              label="PÁGINAS & CAT."
              testId="admin-tab-content"
            />
            <TabButton
              active={activeTab === "settings"}
              onClick={() => handleTabChange("settings")}
              icon={<Settings size={18} />}
              label="DEFINIÇÕES"
              testId="admin-tab-settings"
            />
          </div>

          <div className="p-4 sm:p-6">
            {(unseenOrders > 0 || unseenContacts > 0) && (
              <div
                className="mb-4 px-4 py-3 rounded-md bg-red-50 border border-red-200 text-red-700 text-sm font-medium"
                data-testid="admin-unseen-banner"
              >
                {unseenOrders > 0 && (
                  <button
                    type="button"
                    onClick={() => handleTabChange("orders")}
                    className="underline hover:opacity-80"
                  >
                    {unseenOrders} nova(s) encomenda(s) por ver
                  </button>
                )}
                {unseenOrders > 0 && unseenContacts > 0 && <span> · </span>}
                {unseenContacts > 0 && (
                  <button
                    type="button"
                    onClick={() => handleTabChange("contacts")}
                    className="underline hover:opacity-80"
                  >
                    {unseenContacts} nova(s) mensagem(ns) por ver
                  </button>
                )}
              </div>
            )}

            {activeTab === "products" && <ProductsTab token={token} />}
            {activeTab === "orders" && (
              <OrdersTab token={token} onCountsChange={fetchNotifications} />
            )}
            {activeTab === "contacts" && (
              <ContactsTab token={token} onCountsChange={fetchNotifications} />
            )}
            {activeTab === "outbox" && <OutboxTab token={token} />}
            {activeTab === "emails" && <EmailsTab token={token} />}
            {activeTab === "content" && <ContentTab token={token} />}
            {activeTab === "settings" && <SettingsTab token={token} />}
          </div>
        </div>
      </div>
    </div>
  );
};

const TabButton = ({ active, onClick, icon, label, badge, testId }) => (
  <button
    onClick={onClick}
    className={`flex items-center gap-2 px-5 py-3.5 text-sm font-medium whitespace-nowrap transition-colors ${
      active
        ? "text-accent border-b-2 border-accent"
        : "text-gray-600 hover:text-gray-900"
    }`}
    data-testid={testId}
  >
    {icon}
    <span>{label}</span>
    {badge > 0 && (
      <span className="ml-1 min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] leading-5 text-center font-bold">
        {badge}
      </span>
    )}
  </button>
);

export default AdminDashboard;
