export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  category: string;
  stock: number;
}

export interface CartItem extends Product {
  quantity: number;
}

export interface Order {
  id: string;
  user_id: string;
  items: CartItem[];
  total: number;
  date: string;
  status: 'pending' | 'completed';
  customerName?: string;
  deliveryService?: string;
  deliveryAddress?: string;
}

export interface User {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  last_seen: string;
}

export type AppView = 'catalog' | 'product' | 'tryon' | 'cart' | 'add-product' | 'admin' | 'orders' | 'categories' | 'help' | 'clients' | 'admin-products';
