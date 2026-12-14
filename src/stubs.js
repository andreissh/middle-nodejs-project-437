const graphicsCard = {
  id: '1',
  slug: 'nvidia-geforce-rtx-4070',
  name: 'NVIDIA GeForce RTX 4070',
  description: 'Видеокарта для игр и рабочих задач.',
  price: { amount: 54990, currency: 'RUB' },
  categoryId: '1',
  imageUrl: '/images/nvidia-geforce-rtx-4070.svg',
  available: true,
};

const processor = {
  id: '2',
  slug: 'amd-ryzen-7-7800x3d',
  name: 'AMD Ryzen 7 7800X3D',
  description: 'Процессор для игровых и рабочих сборок.',
  price: { amount: 32990, currency: 'RUB' },
  categoryId: '2',
  imageUrl: '/images/amd-ryzen-7-7800x3d.svg',
  available: true,
};

const motherboard = {
  id: '3',
  slug: 'asus-prime-b650m-a',
  name: 'ASUS Prime B650M-A',
  description: 'Материнская плата для платформы AM5.',
  price: { amount: 15990, currency: 'RUB' },
  categoryId: '3',
  imageUrl: '/images/asus-prime-b650m-a.svg',
  available: true,
};

export const categories = [
  { id: '1', slug: 'videokarty', name: 'Видеокарты' },
  { id: '2', slug: 'processory', name: 'Процессоры' },
  { id: '3', slug: 'materinskie-platy', name: 'Материнские платы' },
];

export const products = [graphicsCard, processor, motherboard];

export const promos = [
  {
    id: '1',
    title: 'Видеокарты для игр и работы',
    text: 'Подберите видеокарту под задачи вашей сборки.',
    product: graphicsCard,
  },
  {
    id: '2',
    title: 'Процессоры для быстрых сборок',
    text: 'Производительные процессоры для игр и работы.',
    product: processor,
  },
];

export const productPage = {
  items: products,
  meta: {
    page: 1,
    perPage: 6,
    total: products.length,
    totalPages: Math.ceil(products.length / 6),
  },
};

export function findProductById(id) {
  return products.find((product) => product.id === id);
}
