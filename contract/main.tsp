import "@typespec/http";

using TypeSpec.Http;

@service(#{ title: "Online Store API" })
namespace OnlineStoreApi;

/** Денежная сумма в целых рублях. */
model Money {
  /** Сумма в рублях, без копеек. */
  amount: int32;
  /** Валюта. Всегда RUB. */
  currency: "RUB";
}

/** Раздел каталога. */
model Category {
  id: string;
  /** Латиница без пробелов, например videokarty. */
  slug: string;
  /** Название на русском. */
  name: string;
}

/** Товар каталога. */
model Product {
  /** Идентификатор товара. Не содержит пробелов и слешей. */
  id: string;
  /** Латиница без пробелов. */
  slug: string;
  name: string;
  description: string;
  price: Money;
  categoryId: string;
  /** Путь к изображению. Если поля нет, фронтенд показывает заглушку. */
  imageUrl?: string;
  available: boolean;
}

/** Сведения о странице выдачи. */
model PageMeta {
  page: int32;
  perPage: int32;
  /** Количество товаров, подходящих под фильтр. */
  total: int32;
  totalPages: int32;
}

/** Страница каталога. */
model ProductPage {
  items: Product[];
  meta: PageMeta;
}

/** Промо-блок главной страницы. */
model Promo {
  id: string;
  title: string;
  text: string;
  product: Product;
}

/** Пользователь. Пароль и его хеш в ответах не возвращаются. */
model User {
  id: string;
  email: string;
}

/** Данные регистрации и входа. */
model Credentials {
  /** Email. Внешние пробелы отбрасываются, сравнение регистронезависимое. */
  @format("email")
  email: string;
  @minLength(6)
  password: string;
}

/** Позиция корзины в запросе на оформление заказа. */
model CartItem {
  productId: string;
  @minValue(1)
  @maxValue(99)
  quantity: int32;
}

/** Способ получения заказа. */
enum ShippingMethod {
  delivery: "delivery",
  pickup: "pickup",
}

/** Данные получения заказа. */
model ShippingDetails {
  method: ShippingMethod;
  recipientName: string;
  phone: string;
  /** Обязателен при method = delivery; при pickup не запрашивается. */
  address?: string;
}

/** Позиция заказа со снимком названия и цены на момент покупки. */
model OrderItem {
  productId: string;
  productName: string;
  priceAtPurchase: Money;
  quantity: int32;
}

/** Заказ. Создаётся сразу в статусе paid. */
model Order {
  id: string;
  status: "paid";
  items: OrderItem[];
  shipping: ShippingDetails;
  total: Money;
  /** Момент создания заказа в UTC, формат ISO 8601. */
  createdAt: utcDateTime;
}

/** Закрытый словарь типов ошибок. */
enum ProblemType {
  invalidCredentials: "/problems/invalid-credentials",
  emailTaken: "/problems/email-taken",
  validationError: "/problems/validation-error",
  addressRequired: "/problems/address-required",
  unavailableItems: "/problems/unavailable-items",
  unauthorized: "/problems/unauthorized",
  notFound: "/problems/not-found",
  internalError: "/problems/internal-error",
}

/** Ошибка в формате Problem Details (RFC 9457). */
model ProblemDetails {
  /** Тип ошибки из закрытого словаря. Фронтенд ориентируется на последний сегмент. */
  type: ProblemType;
  title: string;
  status: int32;
  detail?: string;
  /** Присутствует только для ошибки unavailable-items. */
  unavailableProductIds?: string[];
}

/** Ответ 400 с ошибкой. */
@error
model BadRequestProblemResponse is Response<400> {
  @body body: ProblemDetails;
}

/** Ответ 401 с ошибкой. */
@error
model UnauthorizedProblemResponse is Response<401> {
  @body body: ProblemDetails;
}

/** Ответ 404 с ошибкой. */
@error
model NotFoundProblemResponse is Response<404> {
  @body body: ProblemDetails;
}

/** Ответ 409 с ошибкой. */
@error
model ConflictProblemResponse is Response<409> {
  @body body: ProblemDetails;
}

/** Ответ проверки живости. */
model HealthStatus {
  status: "ok";
}

/** Тело запроса на оформление заказа. */
model CreateOrderRequest {
  items: CartItem[];
  shipping: ShippingDetails;
}

/** Пользователь успешно зарегистрирован. */
model CreatedUserResponse is Response<201> {
  @body body: User;
}

/** Заказ успешно создан. */
model CreatedOrderResponse is Response<201> {
  @body body: Order;
}

@route("/api")
interface StoreApi {
  /** Проверка живости. Не зависит от базы данных и собранного фронтенда. */
  @get
  @route("/health")
  health(): HealthStatus;

  /**
   * Регистрация пользователя. Открывает сессию: идентификатор сессии
   * устанавливается в HttpOnly Secure cookie. Занятый email даёт 409 email-taken.
   */
  @post
  @route("/users")
  register(@body credentials: Credentials):
    | CreatedUserResponse
    | BadRequestProblemResponse
    | ConflictProblemResponse;

  /**
   * Вход. Открывает сессию: идентификатор сессии устанавливается
   * в HttpOnly Secure cookie.
   */
  @post
  @route("/session")
  login(@body credentials: Credentials):
    | User
    | BadRequestProblemResponse
    | UnauthorizedProblemResponse;

  /** Выход. Завершает сессию на сервере и очищает cookie. */
  @delete
  @route("/session")
  logout(): NoContentResponse;

  /** Текущий пользователь. Без активной сессии возвращает 401. */
  @get
  @route("/me")
  getMe(): User | UnauthorizedProblemResponse;

  /** Справочник категорий. */
  @get
  @route("/categories")
  listCategories(): Category[];

  /** Промо-блоки главной страницы. */
  @get
  @route("/promos")
  listPromos(): Promo[];

  /**
   * Каталог с фильтрами и пагинацией. Фильтры комбинируются.
   * Если priceMax меньше priceMin, возвращается пустая выдача.
   */
  @get
  @route("/products")
  listProducts(
    /** Слаг категории; пусто или отсутствует — все категории. */
    @query category?: string,
    /** Подстрока названия, регистр не учитывается. */
    @query q?: string,
    /** Нижняя граница цены, включительно. */
    @query priceMin?: int32,
    /** Верхняя граница цены, включительно. */
    @query priceMax?: int32,
    /** true — только доступные товары; отсутствует — все. */
    @query available?: boolean,
    /** Номер страницы, начиная с 1. По умолчанию 1. */
    @minValue(1)
    @query page?: int32 = 1,
    /** Размер страницы, максимум 48. По умолчанию 6. */
    @minValue(1)
    @maxValue(48)
    @query perPage?: int32 = 6,
  ): ProductPage | BadRequestProblemResponse;

  /** Карточка товара. Несуществующий идентификатор даёт 404. */
  @get
  @route("/products/{id}")
  getProduct(@path id: string): Product | NotFoundProblemResponse;

  /**
   * Оформление заказа. Доступно только авторизованному пользователю.
   * Цены и итоговую сумму сервер рассчитывает самостоятельно.
   * Ошибки 400: validation-error — неверное тело; address-required — delivery без
   * адреса; unavailable-items — хотя бы один товар не найден или недоступен.
   * Для unavailable-items возвращается unavailableProductIds со всеми проблемными id.
   */
  @post
  @route("/orders")
  createOrder(@body order: CreateOrderRequest):
    | CreatedOrderResponse
    | BadRequestProblemResponse
    | UnauthorizedProblemResponse;

  /** Заказы текущего пользователя, новые первыми. */
  @get
  @route("/orders")
  listOrders(): Order[] | UnauthorizedProblemResponse;

  /** Заказ текущего пользователя. Чужой или несуществующий заказ даёт 404. */
  @get
  @route("/orders/{id}")
  getOrder(@path id: string): Order | NotFoundProblemResponse | UnauthorizedProblemResponse;
}
