/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ShoppingBag, 
  Camera, 
  ChevronLeft, 
  ChevronRight,
  Plus, 
  Minus, 
  Trash2, 
  Sparkles,
  CheckCircle2,
  X,
  ArrowRight,
  HelpCircle,
  Info,
  FileText,
  Users
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Product, CartItem, AppView, Order, User } from './types';
import { PRODUCTS } from './constants';
import { performVirtualTryOn } from './services/gemini';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export default function App() {
  const [view, setView] = useState<AppView>('catalog');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('Все');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminClickCount, setAdminClickCount] = useState(0);
  const [userPhoto, setUserPhoto] = useState<string | null>(null);
  const [tryOnResult, setTryOnResult] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const [customerName, setCustomerName] = useState('');
  const [deliveryService, setDeliveryService] = useState('СДЭК');
  const [deliveryAddress, setDeliveryAddress] = useState('');

  const categoryScrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const productPhotoRef = useRef<HTMLInputElement>(null);

  const [newProduct, setNewProduct] = useState<Partial<Product>>({
    name: '',
    price: 0,
    description: '',
    category: '',
    image: '',
    stock: 1
  });

  const [newCategory, setNewCategory] = useState('');

  const handleNewProductPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewProduct(prev => ({ ...prev, image: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const saveProduct = async () => {
    if (!newProduct.name || !newProduct.image || !newProduct.price || newProduct.price <= 0) {
      setError("Пожалуйста, заполните все обязательные поля (название, цена > 0) и загрузите фото.");
      return;
    }
    
    setIsSaving(true);
    setError(null);

    const product: Product = {
      id: Date.now().toString(),
      name: newProduct.name,
      price: Number(newProduct.price),
      description: newProduct.description || '',
      category: newProduct.category || categories[0] || 'Без категории',
      image: newProduct.image,
      stock: Number(newProduct.stock) || 0
    };

    try {
      const response = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(product)
      });
      if (response.ok) {
        setProducts(prev => [product, ...prev]);
        setView('catalog');
        setNewProduct({ name: '', price: 0, description: '', category: categories[0] || '', image: '', stock: 1 });
      } else {
        if (response.status === 413) {
          setError("Фотография слишком большая. Пожалуйста, выберите файл меньшего размера.");
        } else {
          const data = await response.json().catch(() => ({}));
          setError(data.error || `Ошибка при сохранении товара (код: ${response.status})`);
        }
      }
    } catch (err) {
      console.error("Failed to save product:", err);
      setError("Ошибка сети при сохранении товара");
    } finally {
      setIsSaving(false);
    }
  };

  const addCategory = async () => {
    if (newCategory && !categories.includes(newCategory)) {
      try {
        const res = await fetch('/api/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newCategory })
        });
        if (res.ok) {
          setCategories(prev => [...prev, newCategory]);
          setNewCategory('');
        }
      } catch (err) {
        console.error("Failed to add category:", err);
      }
    }
  };

  const removeCategory = async (cat: string) => {
    try {
      const res = await fetch(`/api/categories/${encodeURIComponent(cat)}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        setCategories(prev => prev.filter(c => c !== cat));
      }
    } catch (err) {
      console.error("Failed to delete category:", err);
    }
  };

  const addToCart = (product: Product) => {
    setCart(prev => {
      const existing = prev.find(item => item.id === product.id);
      if (existing) {
        return prev.map(item => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
      }
      return [...prev, { ...product, quantity: 1 }];
    });
  };

  const removeFromCart = (productId: string) => {
    setCart(prev => prev.filter(item => item.id !== productId));
  };

  const updateQuantity = (productId: string, delta: number) => {
    setCart(prev => prev.map(item => {
      if (item.id === productId) {
        const newQty = Math.max(1, item.quantity + delta);
        return { ...item, quantity: newQty };
      }
      return item;
    }));
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setUserPhoto(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleTryOn = async () => {
    if (!userPhoto || !selectedProduct) return;
    
    setIsProcessing(true);
    setError(null);
    try {
      const result = await performVirtualTryOn(userPhoto, selectedProduct.image, selectedProduct.name, selectedProduct.category);
      setTryOnResult(result);
      setView('tryon');
    } catch (err) {
      setError("Произошла ошибка при генерации примерки. Пожалуйста, попробуйте другое фото.");
      console.error(err);
    } finally {
      setIsProcessing(false);
    }
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [productsRes, ordersRes, usersRes, categoriesRes] = await Promise.all([
          fetch('/api/products'),
          fetch('/api/orders'),
          fetch('/api/users'),
          fetch('/api/categories')
        ]);
        if (productsRes.ok) {
          const data = await productsRes.json();
          setProducts(data);
        }
        if (ordersRes.ok) {
          const data = await ordersRes.json();
          setOrders(data);
        }
        if (usersRes.ok) {
          const data = await usersRes.json();
          setUsers(data);
        }
        if (categoriesRes.ok) {
          const data = await categoriesRes.json();
          setCategories(data);
          if (data.length > 0 && !newProduct.category) {
            setNewProduct(prev => ({ ...prev, category: data[0] }));
          }
        }
      } catch (err) {
        console.error("Failed to fetch data:", err);
      }
    };
    fetchData();
    // Refresh orders periodically for admin
    const interval = setInterval(fetchData, 10000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    // Pre-fill from Telegram WebApp
    const tg = (window as any).Telegram?.WebApp;
    if (tg?.initDataUnsafe?.user) {
      const user = tg.initDataUnsafe.user;
      const fullName = [user.last_name, user.first_name].filter(Boolean).join(' ');
      if (fullName && !customerName) setCustomerName(fullName);

      // Register user entry
      fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: user.id,
          username: user.username,
          first_name: user.first_name,
          last_name: user.last_name
        })
      }).catch(err => console.error("Failed to register user entry:", err));
    }

    // Pre-fill from localStorage
    const savedName = localStorage.getItem('customerName');
    const savedAddress = localStorage.getItem('deliveryAddress');
    const savedService = localStorage.getItem('deliveryService');

    if (savedName && !customerName) setCustomerName(savedName);
    if (savedAddress && !deliveryAddress) setDeliveryAddress(savedAddress);
    if (savedService && !deliveryService) setDeliveryService(savedService);
  }, []);

  useEffect(() => {
    if (customerName) localStorage.setItem('customerName', customerName);
  }, [customerName]);

  useEffect(() => {
    if (deliveryAddress) localStorage.setItem('deliveryAddress', deliveryAddress);
  }, [deliveryAddress]);

  useEffect(() => {
    if (deliveryService) localStorage.setItem('deliveryService', deliveryService);
  }, [deliveryService]);

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    
    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cart,
          total: cartTotal,
          userId: 'Web User',
          customerName,
          deliveryService,
          deliveryAddress
        })
      });
      
      if (response.ok) {
        const { id } = await response.json();
        setCart([]);
        alert(`Заказ ${id} успешно оформлен!`);
        setView('catalog');
        // Refresh orders
        const ordersRes = await fetch('/api/orders');
        if (ordersRes.ok) setOrders(await ordersRes.json());
      }
    } catch (err) {
      console.error("Checkout failed:", err);
      alert("Ошибка при оформлении заказа");
    }
  };

  const toggleAdmin = () => {
    setAdminClickCount(prev => {
      if (prev + 1 >= 5) {
        setIsAdmin(!isAdmin);
        if (!isAdmin) alert("Режим администратора активирован");
        return 0;
      }
      return prev + 1;
    });
  };

  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  const scrollCategories = (direction: 'left' | 'right') => {
    if (categoryScrollRef.current) {
      const scrollAmount = 150;
      categoryScrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };

  return (
    <div className="min-h-screen bg-tg-bg flex flex-col max-w-md mx-auto relative shadow-2xl">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-md px-4 py-3 flex items-center justify-between border-bottom border-black/5">
        <div className="flex items-center gap-3">
          {view !== 'catalog' && (
            <button 
              onClick={() => {
                if (view === 'tryon') setView('product');
                else setView('catalog');
                setTryOnResult(null);
                setError(null);
              }}
              className="p-1 -ml-1 active:opacity-50 transition-opacity"
            >
              <ChevronLeft className="w-6 h-6 text-tg-link" />
            </button>
          )}
          <h1 
            className="text-lg font-bold tracking-tight cursor-default select-none"
            onClick={toggleAdmin}
          >
            {view === 'catalog' && 'Каталог'}
            {view === 'product' && 'Товар'}
            {view === 'tryon' && 'Примерка'}
            {view === 'cart' && 'Заказ'}
            {view === 'add-product' && 'Новый товар'}
            {view === 'admin' && 'Админ-панель'}
            {view === 'orders' && 'Заказы'}
            {view === 'categories' && 'Категории'}
            {view === 'clients' && 'Клиенты'}
            {view === 'admin-products' && 'Товары'}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && view === 'catalog' && (
            <button 
              onClick={() => setView('admin')}
              className="p-2 text-tg-link active:opacity-50 transition-opacity"
            >
              <Sparkles className="w-6 h-6" />
            </button>
          )}
          {view === 'catalog' && (
            <button 
              onClick={() => setView('add-product')}
              className="p-2 text-tg-link active:opacity-50 transition-opacity"
            >
              <Plus className="w-6 h-6" />
            </button>
          )}
          <button 
            onClick={() => setView('cart')}
            className="relative p-2 active:opacity-50 transition-opacity"
          >
            <ShoppingBag className="w-6 h-6 text-tg-link" />
            {cart.length > 0 && (
              <span className="absolute top-1 right-1 bg-red-500 text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                {cart.reduce((s, i) => s + i.quantity, 0)}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto pb-24">
        <AnimatePresence mode="wait">
          {view === 'catalog' && (
            <motion.div 
              key="catalog"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="p-4 space-y-6"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="text-tg-text">Главная</span>
                <span>/</span>
                <span className="text-tg-hint">Каталог</span>
              </div>
              {/* Category Filter */}
              <div className="relative flex items-center group">
                <button 
                  onClick={() => scrollCategories('left')}
                  className="flex-shrink-0 p-1.5 mr-1 bg-tg-secondary-bg rounded-full active:scale-90 transition-transform shadow-sm border border-black/5"
                >
                  <ChevronLeft className="w-4 h-4 text-tg-link" />
                </button>
                
                <div 
                  ref={categoryScrollRef}
                  className="flex-1 flex gap-2 overflow-x-auto pb-2 no-scrollbar scroll-smooth"
                >
                  <button 
                    onClick={() => setSelectedCategory('Все')}
                    className={cn(
                      "px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-colors",
                      selectedCategory === 'Все' ? "bg-tg-link text-white" : "bg-tg-secondary-bg text-tg-hint"
                    )}
                  >
                    Все
                  </button>
                  {categories.map(cat => (
                    <button 
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={cn(
                        "px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-colors",
                        selectedCategory === cat ? "bg-tg-link text-white" : "bg-tg-secondary-bg text-tg-hint"
                      )}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <button 
                  onClick={() => scrollCategories('right')}
                  className="flex-shrink-0 p-1.5 ml-1 bg-tg-secondary-bg rounded-full active:scale-90 transition-transform shadow-sm border border-black/5"
                >
                  <ChevronRight className="w-4 h-4 text-tg-link" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {products
                  .filter(p => p.stock > 0)
                  .filter(p => selectedCategory === 'Все' || p.category === selectedCategory)
                  .map(product => (
                    <div 
                      key={product.id} 
                      className="tg-card group cursor-pointer"
                      onClick={() => {
                        setSelectedProduct(product);
                        setView('product');
                      }}
                    >
                  <div className="aspect-[3/4] overflow-hidden relative">
                    <img 
                      src={product.image} 
                      alt={product.name}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute bottom-2 right-2">
                      <div className="bg-white/90 backdrop-blur px-2 py-1 rounded-lg text-xs font-bold shadow-sm">
                        {product.price} ₽
                      </div>
                    </div>
                  </div>
                  <div className="p-3">
                    <h3 className="text-sm font-semibold line-clamp-1 leading-tight">{product.name}</h3>
                    <div className="flex justify-between items-center mt-1">
                      <p className="text-[10px] text-tg-hint uppercase tracking-wider">{product.category}</p>
                      <p className="text-[10px] font-bold text-tg-link">В наличии: {product.stock}</p>
                    </div>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        addToCart(product);
                        setView('cart');
                      }}
                      className="w-full mt-3 bg-tg-link text-white text-[10px] font-bold py-2 rounded-xl uppercase tracking-widest active:scale-95 transition-transform"
                    >
                      Заказать
                    </button>
                  </div>
                </div>
              ))}
              </div>
            </motion.div>
          )}

          {view === 'product' && selectedProduct && (
            <motion.div 
              key="product"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="p-0"
            >
              <div className="px-6 pt-4 flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 mx-6 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="text-tg-text truncate">{selectedProduct.name}</span>
              </div>
              <div className="aspect-[3/4] w-full overflow-hidden">
                <img 
                  src={selectedProduct.image} 
                  alt={selectedProduct.name}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div className="p-6 space-y-4">
                <div className="flex justify-between items-start">
                  <div>
                    <h2 className="text-2xl font-bold leading-tight">{selectedProduct.name}</h2>
                    <p className="text-tg-hint text-sm mt-1">{selectedProduct.category}</p>
                  </div>
                  <div className="text-2xl font-bold text-tg-link">
                    {selectedProduct.price} ₽
                  </div>
                </div>
                
                <p className="text-tg-text/80 leading-relaxed">
                  {selectedProduct.description}
                </p>

                <div className="pt-4 space-y-3">
                  <div className="bg-tg-secondary-bg p-4 rounded-2xl space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-tg-link">
                      <Sparkles className="w-4 h-4" />
                      Виртуальная примерка
                    </div>
                    <p className="text-xs text-tg-hint">Загрузите свое фото, чтобы увидеть, как этот товар будет смотреться на вас.</p>
                    
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      ref={fileInputRef}
                      onChange={handlePhotoUpload}
                    />
                    
                    {userPhoto ? (
                      <div className="flex items-center gap-3">
                        <div className="w-16 h-16 rounded-xl overflow-hidden border-2 border-tg-link">
                          <img src={userPhoto} className="w-full h-full object-cover" alt="User" />
                        </div>
                        <div className="flex-1">
                          <button 
                            onClick={handleTryOn}
                            disabled={isProcessing}
                            className="tg-button tg-button-primary py-2 text-sm flex items-center justify-center gap-2"
                          >
                            {isProcessing ? (
                              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                              <Sparkles className="w-4 h-4" />
                            )}
                            Примерить сейчас
                          </button>
                        </div>
                        <button 
                          onClick={() => setUserPhoto(null)}
                          className="p-2 text-red-500 active:opacity-50"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                    ) : (
                      <button 
                        onClick={() => fileInputRef.current?.click()}
                        className="tg-button tg-button-secondary py-3 text-sm flex items-center justify-center gap-2"
                      >
                        <Camera className="w-5 h-5" />
                        Загрузить фото для примерки
                      </button>
                    )}
                  </div>

                  {error && (
                    <div className="p-3 bg-red-50 text-red-600 text-xs rounded-xl border border-red-100">
                      {error}
                    </div>
                  )}

                  <button 
                    onClick={() => {
                      addToCart(selectedProduct);
                      setView('cart');
                    }}
                    className="tg-button tg-button-primary py-4 flex items-center justify-center gap-2"
                  >
                    <ShoppingBag className="w-5 h-5" />
                    Заказать
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {view === 'tryon' && tryOnResult && (
            <motion.div 
              key="tryon"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="p-6 space-y-6"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('product')}>Товар</span>
                <span>/</span>
                <span className="text-tg-text">Примерка</span>
              </div>
              <div className="relative aspect-[3/4] w-full rounded-3xl overflow-hidden shadow-2xl border-4 border-white">
                <img 
                  src={tryOnResult} 
                  alt="Try on result"
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-4 right-4 bg-tg-link text-white px-3 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 shadow-lg">
                  <CheckCircle2 className="w-3 h-3" />
                  ГОТОВО
                </div>
              </div>

              <div className="text-center space-y-2">
                <h3 className="text-xl font-bold">Вам очень идет!</h3>
                <p className="text-tg-hint text-sm">ИИ подобрал идеальный образ на основе вашего фото.</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button 
                  onClick={() => setView('product')}
                  className="tg-button tg-button-secondary py-4"
                >
                  Назад
                </button>
                <button 
                  onClick={() => {
                    if (selectedProduct) addToCart(selectedProduct);
                    setView('cart');
                  }}
                  className="tg-button tg-button-primary py-4"
                >
                  Заказать
                </button>
              </div>
            </motion.div>
          )}

          {view === 'admin' && (
            <motion.div 
              key="admin"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="p-6 space-y-6"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="text-tg-text">Админ-панель</span>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <button 
                  onClick={() => setView('add-product')}
                  className="tg-card p-4 flex flex-col items-center gap-2 text-tg-link"
                >
                  <Plus className="w-8 h-8" />
                  <span className="text-xs font-bold uppercase">Добавить</span>
                </button>
                <button 
                  onClick={() => setView('admin-products')}
                  className="tg-card p-4 flex flex-col items-center gap-2 text-tg-link"
                >
                  <ShoppingBag className="w-8 h-8" />
                  <span className="text-xs font-bold uppercase">Товары ({products.length})</span>
                </button>
                <button 
                  onClick={() => setView('orders')}
                  className="tg-card p-4 flex flex-col items-center gap-2 text-tg-link"
                >
                  <ShoppingBag className="w-8 h-8" />
                  <span className="text-xs font-bold uppercase">Заказы ({orders.length})</span>
                </button>
                <button 
                  onClick={() => setView('clients')}
                  className="tg-card p-4 flex flex-col items-center gap-2 text-tg-link"
                >
                  <Users className="w-8 h-8" />
                  <span className="text-xs font-bold uppercase">Клиенты</span>
                </button>
                <button 
                  onClick={() => setView('categories')}
                  className="tg-card p-4 flex flex-col items-center gap-2 text-tg-link"
                >
                  <Plus className="w-8 h-8" />
                  <span className="text-xs font-bold uppercase">Категории</span>
                </button>
                <button 
                  onClick={async () => {
                    const res = await fetch('/api/sync-sheets', { method: 'POST' });
                    if (res.ok) alert('Синхронизация завершена!');
                    else alert('Ошибка синхронизации. Проверьте настройки.');
                  }}
                  className="tg-card p-4 flex flex-col items-center gap-2 text-tg-link"
                >
                  <ArrowRight className="w-8 h-8" />
                  <span className="text-xs font-bold uppercase">Синхр. в Sheets</span>
                </button>
              </div>

              <button 
                onClick={() => setIsAdmin(false)}
                className="tg-button tg-button-secondary"
              >
                Выйти из админ-панели
              </button>
            </motion.div>
          )}

          {view === 'clients' && (
            <motion.div 
              key="clients"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="p-6 space-y-6"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('admin')}>Админ</span>
                <span>/</span>
                <span className="text-tg-text">Клиенты</span>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-tg-hint uppercase tracking-wider">Все пользователи</h3>
                  <span className="text-[10px] font-bold bg-tg-link/10 text-tg-link px-2 py-0.5 rounded-full">
                    {users.length} чел.
                  </span>
                </div>
                
                <div className="bg-white rounded-3xl shadow-sm border border-black/5 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-tg-secondary-bg/50 border-bottom border-black/5">
                        <tr>
                          <th className="p-3 font-bold text-tg-hint uppercase tracking-wider">Пользователь / ID</th>
                          <th className="p-3 font-bold text-tg-hint uppercase tracking-wider">Username</th>
                          <th className="p-3 font-bold text-tg-hint uppercase tracking-wider text-right">Активность</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/5">
                        {users.map(user => {
                          const userOrders = orders.filter(o => o.user_id.includes(user.id));
                          const lastSeen = new Date(user.last_seen).toLocaleDateString();
                          
                          return (
                            <tr key={user.id} className="hover:bg-tg-secondary-bg/30 transition-colors">
                              <td className="p-3">
                                <div className="font-bold text-tg-text">
                                  {[user.first_name, user.last_name].filter(Boolean).join(' ') || 'Без имени'}
                                </div>
                                <div className="text-[10px] text-tg-hint font-mono">{user.id}</div>
                              </td>
                              <td className="p-3">
                                <div className="text-tg-link font-bold">
                                  {user.username ? `@${user.username}` : '-'}
                                </div>
                              </td>
                              <td className="p-3 text-right">
                                <div className="font-bold text-tg-text">{userOrders.length} зак.</div>
                                <div className="text-[10px] text-tg-hint">{lastSeen}</div>
                              </td>
                            </tr>
                          );
                        })}
                        {users.length === 0 && (
                          <tr>
                            <td colSpan={3} className="p-10 text-center text-tg-hint italic">
                              Пользователей пока нет
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
                <p className="text-[10px] text-tg-hint italic text-center">
                  В список попадают все, кто открыл приложение через Telegram.
                </p>
              </div>
            </motion.div>
          )}

          {view === 'categories' && (
            <motion.div 
              key="categories"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="p-6 space-y-6"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('admin')}>Админ</span>
                <span>/</span>
                <span className="text-tg-text">Категории</span>
              </div>
              <div className="space-y-4">
                <div className="flex gap-2">
                  <input 
                    type="text" 
                    value={newCategory}
                    onChange={e => setNewCategory(e.target.value)}
                    placeholder="Новая категория"
                    className="flex-1 bg-tg-secondary-bg p-4 rounded-2xl outline-none"
                  />
                  <button 
                    onClick={addCategory}
                    className="bg-tg-link text-white p-4 rounded-2xl"
                  >
                    <Plus className="w-6 h-6" />
                  </button>
                </div>

                <div className="space-y-2">
                  {categories.map(cat => (
                    <div key={cat} className="flex justify-between items-center bg-white p-4 rounded-2xl shadow-sm border border-black/5">
                      <span className="font-medium">{cat}</span>
                      <button 
                        onClick={() => removeCategory(cat)}
                        className="text-red-500"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              <button 
                onClick={() => setView('admin')}
                className="tg-button tg-button-secondary"
              >
                Назад в админку
              </button>
            </motion.div>
          )}

          {view === 'orders' && (
            <motion.div 
              key="orders"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="p-6 space-y-4"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('admin')}>Админ</span>
                <span>/</span>
                <span className="text-tg-text">Заказы</span>
              </div>
              {orders.length === 0 ? (
                <div className="text-center py-20 text-tg-hint">
                  Заказов пока нет
                </div>
              ) : (
                orders.map(order => (
                  <div key={order.id} className="tg-card p-4 space-y-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <h4 className="font-bold text-sm">{order.id}</h4>
                        <p className="text-[10px] text-tg-hint">{order.date}</p>
                      </div>
                      <span className={cn(
                        "text-[10px] font-bold px-2 py-1 rounded-full",
                        order.status === 'pending' ? "bg-orange-100 text-orange-600" : "bg-green-100 text-green-600"
                      )}>
                        {order.status === 'pending' ? 'В обработке' : 'Завершен'}
                      </span>
                    </div>
                    <div className="border-t border-black/5 pt-2 space-y-2">
                      <div className="text-[10px] text-tg-hint uppercase tracking-widest font-bold">Клиент</div>
                      <div className="text-xs space-y-1">
                        <p><span className="text-tg-hint">ID:</span> {order.user_id}</p>
                        {order.customerName && <p><span className="text-tg-hint">ФИО:</span> {order.customerName}</p>}
                        {order.deliveryService && <p><span className="text-tg-hint">Служба:</span> {order.deliveryService}</p>}
                        {order.deliveryAddress && <p><span className="text-tg-hint">Адрес:</span> {order.deliveryAddress}</p>}
                      </div>
                    </div>
                    <div className="border-t border-black/5 pt-2 space-y-1">
                      <div className="text-[10px] text-tg-hint uppercase tracking-widest font-bold">Товары</div>
                      {order.items.map(item => (
                        <div key={item.id} className="flex justify-between text-xs">
                          <span>{item.name} x{item.quantity}</span>
                          <span>{item.price * item.quantity} ₽</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between items-center pt-2 font-bold text-sm">
                      <span>Итого:</span>
                      <span>{order.total} ₽</span>
                    </div>
                  </div>
                ))
              )}
            </motion.div>
          )}

          {view === 'admin-products' && (
            <motion.div 
              key="admin-products"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="p-6 space-y-6"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('admin')}>Админ</span>
                <span>/</span>
                <span className="text-tg-text">Товары</span>
              </div>

              <div className="space-y-4">
                {products.map(product => (
                  <div key={product.id} className="flex gap-4 bg-white p-3 rounded-2xl shadow-sm border border-black/5">
                    <div className="w-16 h-20 rounded-xl overflow-hidden flex-shrink-0">
                      <img src={product.image} className="w-full h-full object-cover" alt={product.name} />
                    </div>
                    <div className="flex-1 flex flex-col justify-between py-1">
                      <div>
                        <h4 className="font-bold text-sm line-clamp-1">{product.name}</h4>
                        <div className="flex justify-between items-center mt-1">
                          <span className="text-[10px] text-tg-hint uppercase">{product.category}</span>
                          <span className="text-xs font-bold text-tg-link">{product.price} ₽</span>
                        </div>
                        <div className="text-[10px] mt-1 font-bold">Склад: {product.stock} шт.</div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button 
                          onClick={async () => {
                            if (confirm(`Удалить товар "${product.name}"?`)) {
                              const res = await fetch(`/api/products/${product.id}`, { method: 'DELETE' });
                              if (res.ok) setProducts(prev => prev.filter(p => p.id !== product.id));
                            }
                          }}
                          className="text-red-500 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {products.length === 0 && (
                  <div className="text-center py-20 text-tg-hint italic">
                    Товаров пока нет
                  </div>
                )}
              </div>
              <button 
                onClick={() => setView('admin')}
                className="tg-button tg-button-secondary"
              >
                Назад в админку
              </button>
            </motion.div>
          )}

          {view === 'add-product' && (
            <motion.div 
              key="add-product"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="p-6 space-y-6"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('admin')}>Админ</span>
                <span>/</span>
                <span className="text-tg-text">Новый товар</span>
              </div>
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-tg-hint uppercase tracking-wider">Фото товара</label>
                  <div 
                    onClick={() => productPhotoRef.current?.click()}
                    className="aspect-[3/4] w-full bg-tg-secondary-bg rounded-3xl border-2 border-dashed border-tg-hint/30 flex flex-col items-center justify-center cursor-pointer overflow-hidden"
                  >
                    {newProduct.image ? (
                      <img src={newProduct.image} className="w-full h-full object-cover" alt="Preview" />
                    ) : (
                      <>
                        <Camera className="w-10 h-10 text-tg-hint mb-2" />
                        <span className="text-sm text-tg-hint">Нажмите для загрузки</span>
                      </>
                    )}
                  </div>
                  <input 
                    type="file" 
                    accept="image/*" 
                    className="hidden" 
                    ref={productPhotoRef}
                    onChange={handleNewProductPhoto}
                  />
                </div>

                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-tg-hint uppercase tracking-wider">Название</label>
                    <input 
                      type="text" 
                      value={newProduct.name}
                      onChange={e => setNewProduct(prev => ({ ...prev, name: e.target.value }))}
                      placeholder="Напр: Летнее платье"
                      className="w-full bg-tg-secondary-bg p-4 rounded-2xl outline-none focus:ring-2 ring-tg-link/20"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-tg-hint uppercase tracking-wider">Цена (₽)</label>
                    <input 
                      type="number" 
                      value={newProduct.price || ''}
                      onChange={e => setNewProduct(prev => ({ ...prev, price: Number(e.target.value) }))}
                      placeholder="0"
                      className="w-full bg-tg-secondary-bg p-4 rounded-2xl outline-none focus:ring-2 ring-tg-link/20"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-tg-hint uppercase tracking-wider">Категория</label>
                    <select 
                      value={newProduct.category}
                      onChange={e => setNewProduct(prev => ({ ...prev, category: e.target.value }))}
                      className="w-full bg-tg-secondary-bg p-4 rounded-2xl outline-none focus:ring-2 ring-tg-link/20 appearance-none"
                    >
                      {categories.map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-tg-hint uppercase tracking-wider">Количество (Склад)</label>
                    <input 
                      type="number" 
                      value={newProduct.stock}
                      onChange={e => setNewProduct(prev => ({ ...prev, stock: Number(e.target.value) }))}
                      placeholder="Напр. 10"
                      className="w-full bg-tg-secondary-bg p-4 rounded-2xl outline-none focus:ring-2 ring-tg-link/20"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-tg-hint uppercase tracking-wider">Описание</label>
                    <textarea 
                      value={newProduct.description}
                      onChange={e => setNewProduct(prev => ({ ...prev, description: e.target.value }))}
                      placeholder="Опишите товар..."
                      className="w-full bg-tg-secondary-bg p-4 rounded-2xl outline-none focus:ring-2 ring-tg-link/20 h-24 resize-none"
                    />
                  </div>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-red-50 text-red-600 text-xs rounded-xl border border-red-100">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <button 
                  onClick={() => setView('catalog')}
                  className="tg-button tg-button-secondary py-4"
                >
                  Отмена
                </button>
                <button 
                  onClick={saveProduct}
                  disabled={isSaving}
                  className="tg-button tg-button-primary py-4 flex items-center justify-center gap-2"
                >
                  {isSaving ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    "Сохранить"
                  )}
                </button>
              </div>
            </motion.div>
          )}

          {view === 'cart' && (
            <motion.div 
              key="cart"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="p-6 space-y-6"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="text-tg-text">Заказ</span>
              </div>

              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 space-y-4 text-center">
                  <div className="w-20 h-20 bg-tg-secondary-bg rounded-full flex items-center justify-center text-tg-hint">
                    <ShoppingBag className="w-10 h-10" />
                  </div>
                  <h3 className="text-xl font-bold">Ваш заказ пуст</h3>
                  <p className="text-tg-hint text-sm px-10">Посмотрите наш каталог и выберите что-нибудь особенное.</p>
                  <button 
                    onClick={() => setView('catalog')}
                    className="tg-button tg-button-primary mt-4"
                  >
                    В каталог
                  </button>
                </div>
              ) : (
                <>
                  <div className="space-y-4">
                    {cart.map(item => (
                      <div key={item.id} className="flex gap-4 bg-white p-3 rounded-2xl shadow-sm border border-black/5">
                        <div className="w-20 h-24 rounded-xl overflow-hidden flex-shrink-0">
                          <img src={item.image} className="w-full h-full object-cover" alt={item.name} referrerPolicy="no-referrer" />
                        </div>
                        <div className="flex-1 flex flex-col justify-between py-1">
                          <div>
                            <h4 className="font-bold text-sm line-clamp-1">{item.name}</h4>
                            <p className="text-tg-link font-bold text-sm mt-1">{item.price} ₽</p>
                          </div>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3 bg-tg-secondary-bg rounded-xl px-2 py-1">
                              <button 
                                onClick={() => updateQuantity(item.id, -1)}
                                className="p-1 text-tg-link active:opacity-50"
                              >
                                <Minus className="w-4 h-4" />
                              </button>
                              <span className="text-sm font-bold w-4 text-center">{item.quantity}</span>
                              <button 
                                onClick={() => updateQuantity(item.id, 1)}
                                className="p-1 text-tg-link active:opacity-50"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </div>
                            <button 
                              onClick={() => removeFromCart(item.id)}
                              className="p-2 text-red-500 active:opacity-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="bg-tg-secondary-bg p-6 rounded-3xl space-y-4">
                    <div className="space-y-4">
                      <h3 className="text-sm font-bold text-tg-hint uppercase tracking-wider">Детали доставки</h3>
                      
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-tg-hint uppercase tracking-widest">ФИО (Фамилия Имя Отчество)</label>
                        <input 
                          type="text" 
                          value={customerName}
                          onChange={e => setCustomerName(e.target.value)}
                          placeholder="Иванов Иван Иванович"
                          className="w-full bg-white p-4 rounded-2xl outline-none border border-black/5 focus:ring-2 ring-tg-link/20"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-tg-hint uppercase tracking-widest">Служба доставки</label>
                        <select 
                          value={deliveryService}
                          onChange={e => setDeliveryService(e.target.value)}
                          className="w-full bg-white p-4 rounded-2xl outline-none border border-black/5 focus:ring-2 ring-tg-link/20 appearance-none"
                        >
                          <option value="СДЭК">СДЭК</option>
                          <option value="ЕвроПочта">ЕвроПочта</option>
                          <option value="Почта Беларуси">Почта Беларуси</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-tg-hint uppercase tracking-widest">Адрес или пункт выдачи</label>
                        <textarea 
                          value={deliveryAddress}
                          onChange={e => setDeliveryAddress(e.target.value)}
                          placeholder="Город, улица, дом или номер ПВЗ"
                          className="w-full bg-white p-4 rounded-2xl outline-none border border-black/5 focus:ring-2 ring-tg-link/20 h-24 resize-none"
                        />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-black/5">
                      <div className="flex justify-between items-center">
                        <span className="text-tg-hint font-medium">Итого:</span>
                        <span className="text-2xl font-bold">{cartTotal} ₽</span>
                      </div>
                    </div>
                    
                    <button 
                      onClick={handleCheckout}
                      disabled={!customerName || !deliveryAddress}
                      className="tg-button tg-button-primary py-4 flex items-center justify-center gap-2 disabled:opacity-50 disabled:grayscale"
                    >
                      Оформить заказ
                      <ArrowRight className="w-5 h-5" />
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          )}
          {view === 'help' && (
            <motion.div 
              key="help"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="p-6 space-y-8"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold text-tg-hint uppercase tracking-[0.2em] mb-4 bg-tg-secondary-bg/50 p-2 rounded-lg">
                <span className="cursor-pointer hover:text-tg-link" onClick={() => setView('catalog')}>Главная</span>
                <span>/</span>
                <span className="text-tg-text">Инструкции</span>
              </div>

              <section className="space-y-4">
                <div className="flex items-center gap-3 text-tg-link">
                  <div className="p-2 bg-tg-link/10 rounded-xl">
                    <Camera className="w-6 h-6" />
                  </div>
                  <h2 className="text-xl font-bold">Инструкция по загрузке фото</h2>
                </div>
                
                <div className="bg-white p-5 rounded-3xl shadow-sm border border-black/5 space-y-4">
                  <div className="space-y-3">
                    <h3 className="font-bold flex items-center gap-2">
                      <span className="w-6 h-6 bg-tg-link text-white rounded-full flex items-center justify-center text-xs">1</span>
                      Загрузка в Telegram канал
                    </h3>
                    <ul className="text-sm text-tg-text/80 space-y-2 ml-8 list-disc">
                      <li>Откройте нужный канал или чат в Telegram на телефоне.</li>
                      <li>Нажмите на иконку <b>«Скрепка»</b> (вложения) рядом с полем ввода.</li>
                      <li>Выберите <b>«Галерея»</b> или <b>«Фото»</b>.</li>
                      <li>Отметьте нужные фотографии и нажмите кнопку <b>«Отправить»</b>.</li>
                    </ul>
                  </div>

                  <div className="space-y-3 pt-2">
                    <h3 className="font-bold flex items-center gap-2">
                      <span className="w-6 h-6 bg-tg-link text-white rounded-full flex items-center justify-center text-xs">2</span>
                      Требования к фотографии
                    </h3>
                    <div className="ml-8 space-y-3">
                      <div className="p-3 bg-green-50 rounded-2xl border border-green-100">
                        <p className="text-xs font-bold text-green-700 uppercase mb-1">Рекомендуется:</p>
                        <ul className="text-xs text-green-800 space-y-1 list-disc ml-4">
                          <li>Хорошее, естественное освещение.</li>
                          <li>Высокое разрешение (четкое изображение).</li>
                          <li>Для примерки: фото в полный рост или по пояс.</li>
                          <li>Нейтральный фон и облегающая одежда.</li>
                        </ul>
                      </div>
                      <div className="p-3 bg-red-50 rounded-2xl border border-red-100">
                        <p className="text-xs font-bold text-red-700 uppercase mb-1">Избегайте:</p>
                        <ul className="text-xs text-red-800 space-y-1 list-disc ml-4">
                          <li>Размытых или темных снимков.</li>
                          <li>Слишком больших файлов (более 5 МБ).</li>
                          <li>Групповых фото (должен быть один человек).</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 pt-2">
                    <h3 className="font-bold flex items-center gap-2">
                      <span className="w-6 h-6 bg-tg-link text-white rounded-full flex items-center justify-center text-xs">3</span>
                      Путь загрузки в приложении
                    </h3>
                    <div className="ml-8 space-y-4">
                      <div className="flex items-start gap-3 p-3 bg-tg-secondary-bg rounded-2xl">
                        <Info className="w-5 h-5 text-tg-link shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-bold uppercase text-tg-hint mb-1">Для покупателей (Примерка):</p>
                          <p className="text-sm">Каталог → Выбор товара → Кнопка <b>«Загрузить фото для примерки»</b>.</p>
                        </div>
                      </div>
                      <div className="flex items-start gap-3 p-3 bg-tg-secondary-bg rounded-2xl">
                        <FileText className="w-5 h-5 text-tg-link shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-bold uppercase text-tg-hint mb-1">Для администраторов (Товары):</p>
                          <p className="text-sm">Админ-панель → <b>«Добавить товар»</b> → Поле <b>«Фото товара»</b>.</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              <button 
                onClick={() => setView('catalog')}
                className="tg-button tg-button-primary w-full py-4"
              >
                Понятно, в каталог
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Bottom Navigation */}
      {(view === 'catalog' || view === 'cart' || view === 'help') && (
        <nav className="fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-white/80 backdrop-blur-md border-t border-black/5 px-8 py-4 safe-area-bottom flex justify-around z-30">
          <button 
            onClick={() => setView('catalog')}
            className={cn(
              "flex flex-col items-center gap-1 transition-colors",
              view === 'catalog' ? "text-tg-link" : "text-tg-hint"
            )}
          >
            <ShoppingBag className="w-6 h-6" />
            <span className="text-[10px] font-bold uppercase tracking-widest">Магазин</span>
          </button>
          <button 
            onClick={() => setView('cart')}
            className={cn(
              "flex flex-col items-center gap-1 transition-colors",
              view === 'cart' ? "text-tg-link" : "text-tg-hint"
            )}
          >
            <div className="relative">
              <ShoppingBag className="w-6 h-6" />
              {cart.length > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[8px] font-bold w-3 h-3 rounded-full flex items-center justify-center">
                  {cart.length}
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold uppercase tracking-widest">Заказ</span>
          </button>
          <button 
            onClick={() => setView('help')}
            className={cn(
              "flex flex-col items-center gap-1 transition-colors",
              view === 'help' ? "text-tg-link" : "text-tg-hint"
            )}
          >
            <div className="relative">
              <HelpCircle className="w-6 h-6" />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-widest">Помощь</span>
          </button>
        </nav>
      )}
    </div>
  );
}
