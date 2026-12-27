import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTheme } from '@/contexts/ThemeContext';
import { useCart } from '@/contexts/CartContext';
import { ShoppingCart, Moon, Sun } from 'lucide-react';
import { isFreeShippingBannerVisible } from '@/components/FreeShippingBanner';

const Header = () => {
  const { theme, toggleTheme } = useTheme();
  const { getItemCount } = useCart();
  const location = useLocation();
  const itemCount = getItemCount(); // <-- 1

  const isActive = (path) => location.pathname === path;
  const bannerVisible = isFreeShippingBannerVisible(location.pathname);

  useEffect(() => {
    if (
      location.pathname === '/shop' &&
      sessionStorage.getItem('shop_restore_scroll') === '1'
    ) {
      return;
    }
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <header
      className={`fixed w-full z-50 transition-all duration-300 bg-background/40 backdrop-blur-sm border-b border-border/30 ${bannerVisible ? 'top-[28px] md:top-[30px]' : 'top-0'}`}
      data-testid="header"
      style={{ padding: '8px 0' }}
    >
      <div className="px-3 md:px-8 lg:px-12 flex items-center justify-between" style={{ minHeight: 'auto' }}>
        <Link
          to="/"
          className="hover:opacity-70 transition-opacity flex items-center flex-shrink-0"
          data-testid="logo-link"
        >
          <img
            src="/logo-v2.svg"
            alt="Love Letters"
            width={1500}
            height={200}
            className="h-5 md:h-[30px] w-auto dark:brightness-0 dark:invert"
          />
        </Link>

        <nav className="hidden md:flex items-center gap-8">
          <Link
            to="/"
            className={`font-courier font-bold uppercase text-sm tracking-wider transition-all duration-300 ${
              isActive('/') ? 'text-accent' : 'hover:text-accent'
            }`}
            data-testid="nav-sobre"
          >
            Sobre
          </Link>
          <Link
            to="/shop"
            className={`font-courier font-bold uppercase text-sm tracking-wider transition-all duration-300 ${
              isActive('/shop') ? 'text-accent' : 'hover:text-accent'
            }`}
            data-testid="nav-shop"
          >
            Loja
          </Link>
          <Link
            to="/contact"
            className={`font-courier font-bold uppercase text-sm tracking-wider transition-all duration-300 ${
              isActive('/contact') ? 'text-accent' : 'hover:text-accent'
            }`}
            data-testid="nav-contact"
          >
            Contacto
          </Link>
        </nav>

        <div className="flex items-center gap-2 md:gap-4 flex-shrink-0">
          <button
            onClick={toggleTheme}
            className="p-1.5 md:p-2 hover:text-accent transition-all duration-300"
            aria-label="Alternar tema"
            data-testid="theme-toggle"
          >
            {theme === 'light' ? <Moon size={16} className="md:w-[18px] md:h-[18px]" /> : <Sun size={16} className="md:w-[18px] md:h-[18px]" />}
          </button>

          <Link
            to="/cart"
            aria-label={
              itemCount > 0
                ? `Abrir carrinho de compras (${itemCount} ${itemCount === 1 ? 'artigo' : 'artigos'})`
                : 'Abrir carrinho de compras'
            } // <-- 3
            className="relative p-1.5 md:p-2 hover:text-accent transition-all duration-300"
            data-testid="cart-link"
          >
            <ShoppingCart size={16} className="md:w-[18px] md:h-[18px]" aria-hidden="true" /> {/* <-- 3 */}
            {itemCount > 0 && (
              <span
                className="absolute -top-0.5 -right-0.5 md:-top-1 md:-right-1 bg-accent text-white text-[10px] md:text-xs font-bold rounded-full w-3.5 h-3.5 md:w-4 md:h-4 flex items-center justify-center font-mono"
                data-testid="cart-count"
              >
                {itemCount}
              </span>
            )}
          </Link>
        </div>
      </div>

      {/* Mobile navigation */}
      <nav className="md:hidden border-t border-border/30 flex justify-center gap-6 bg-background/40 py-1.5 px-2">
        <Link
          to="/"
          className={`font-courier font-bold uppercase text-[10px] tracking-wide transition-all duration-300 ${
            isActive('/') ? 'text-accent' : 'hover:text-accent'
          }`}
        >
          Sobre
        </Link>
        <Link
          to="/shop"
          className={`font-courier font-bold uppercase text-[10px] tracking-wide transition-all duration-300 ${
            isActive('/shop') ? 'text-accent' : 'hover:text-accent'
          }`}
        >
          Loja
        </Link>
        <Link
          to="/contact"
          className={`font-courier font-bold uppercase text-[10px] tracking-wide transition-all duration-300 ${
            isActive('/contact') ? 'text-accent' : 'hover:text-accent'
          }`}
        >
          Contacto
        </Link>
      </nav>
    </header>
  );
};

export default Header;
