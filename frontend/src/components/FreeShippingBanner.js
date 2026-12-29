import React from "react";
import { useLocation } from "react-router-dom";
import { Truck, Bell } from "lucide-react";
import { useSiteConfig } from "@/contexts/SiteConfigContext";

const HIDDEN_PATH_PREFIXES = ["/contact", "/shipping-returns", "/admin"];

export const isFreeShippingBannerVisible = (pathname = "") =>
  !HIDDEN_PATH_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );

const FreeShippingBanner = () => {
  const { pathname } = useLocation();
  const { config } = useSiteConfig();

  if (!isFreeShippingBannerVisible(pathname)) return null;

  const threshold = Number(config?.free_shipping_threshold ?? 50);
  const announcement = (config?.announcement_banner || "").trim();
  const message =
    announcement ||
    (config?.free_shipping_banner || "").trim() ||
    (config?.auto_shipping_banner || "").trim() ||
    `Envio gratuito em Portugal acima de ${threshold}€`;

  return (
    <div
      className="fixed top-0 left-0 right-0 z-[60] bg-accent text-white"
      data-testid="free-shipping-banner"
    >
      <div className="flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1.5 text-[10px] sm:text-xs font-courier font-bold uppercase tracking-normal sm:tracking-widest text-center">
        {announcement ? (
          <Bell size={12} className="shrink-0 hidden sm:inline" aria-hidden />
        ) : (
          <Truck size={12} className="shrink-0 hidden sm:inline" aria-hidden />
        )}
        <span className="truncate">{message}</span>
      </div>
    </div>
  );
};

export default FreeShippingBanner;
