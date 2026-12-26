import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useLanguage } from './LanguageContext';

const CartContext = createContext();

export const useCart = () => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within CartProvider');
  }
  return context;
};

const buildCartItemId = (productId, variant) => {
  if (!variant) return String(productId);
  return [
    productId,
    variant.size || '',
    variant.color || '',
    variant.custom_text || '',
    variant.notes || '',
  ].join('::');
};

export const CartProvider = ({ children }) => {
  const { t } = useLanguage();
  const [items, setItems] = useState(() => {
    const saved = localStorage.getItem('ll-cart');
    return saved ? JSON.parse(saved) : [];
  });
  const [lastAdded, setLastAdded] = useState(null);

  useEffect(() => {
    localStorage.setItem('ll-cart', JSON.stringify(items));
  }, [items]);

const addItem = (product, variant = null, priceOverride = null) => {
    const itemId = buildCartItemId(product.id, variant);
    const effectivePrice =
      priceOverride !== null && Number.isFinite(Number(priceOverride))
        ? Number(priceOverride)
        : Number(product.price || 0);
    let nextCount = 0;

    setItems(prev => {
      const existing = prev.find(item => item.itemId === itemId);

      const next = existing
        ? prev.map(item =>
            item.itemId === itemId
              ? { ...item, quantity: item.quantity + 1, price: effectivePrice }
              : item,
          )
        : [
            ...prev,
            {
              itemId,
              product_id: product.id,
              title: product.title_pt,
              price: effectivePrice,
              quantity: 1,
              variant,
              image: product.images?.[0] || '',
            },
          ];
      nextCount = next.reduce((sum, it) => sum + it.quantity, 0);
      return next;
    });

    setLastAdded({
      seq: Date.now(),
      title: product.title_pt || product.title || product.name,
      image: product.images?.[0],
      variant,
      itemCount: nextCount,
    });
  };

  const removeItem = (itemId) => {
    setItems(prev => prev.filter(item => item.itemId !== itemId));
  };

  const updateQuantity = (itemId, quantity) => {
    if (quantity <= 0) {
      removeItem(itemId);
      return;
    }

    setItems(prev =>
      prev.map(item =>
        item.itemId === itemId
          ? { ...item, quantity }
          : item
      )
    );
  };

  const clearCart = () => {
    setItems([]);
  };

  const getTotal = () => {
    return items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  };

  const getItemCount = () => {
    return items.reduce((sum, item) => sum + item.quantity, 0);
  };

  const dismissLastAdded = useCallback(() => setLastAdded(null), []);

  void t;

  return (
    <CartContext.Provider value={{
      items,
      addItem,
      removeItem,
      updateQuantity,
      clearCart,
      getTotal,
      getItemCount,
      lastAdded,
      dismissLastAdded,
    }}>
      {children}
    </CartContext.Provider>
  );
};
