<div style="font-family: 'Open Sans', sans-serif; font-size: 16px">

# ClassProxySection ([srvProxySection.js](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvProxySection/js/srvProxySection.js))

<div style="color: #555">
<p align="center">
<!-- <img src="./res/logo.png" width="400" title="hover text"> -->
</p>
</div>

## Лицензия
////

### Описание
Класс [`ClassProxySection`](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvProxySection/js/srvProxySection.js#L18-L187) выступает в качестве центрального входного шлюза команд Верхнего Уровня (ВУ) к исполнительным секциям аппарата.

Основные задачи модуля:
1. Прием транзакций (`Transaction`) с набором заказов (`Orders`) для целевых секций.
2. Проверка доступности аппарата и секций по верхнеуровневым системным флагам.
3. Маршрутизация разрешенных заказов на исполнение в соответствующие секции (через событие `'command'`).
4. Автоматическая генерация быстрых ответов с отказом (`Result: 'FAIL'`) для заказов, адресованных недоступным секциям, минуя запуск исполнительных механизмов.
5. Агрегация и публикация ответов от секций (`ProcessResponse`) в топик `Machine/Response`.
6. Обработка входящих событий от устройств идентификации (QR-сканеры, RFID) через метод `ProcessHID` для трансляции на Верхний Уровень.

---

### Архитектурный принцип: разделение зон ответственности

> [!IMPORTANT]
> **Принцип легковесной фильтрации в ProxySection:**  
> `ProxySection` проверяет доступность секций **исключительно по самым верхнеуровневым флагам состояния** (глобальный режим аппарата, статус готовности секции, исправность линии электропитания PSU).  
> **Основная фильтрация и валидация команд выполняется уже внутри самой секции.**

#### Почему валидация команд не дублируется в `ProxySection`:

Секция уже содержит специфичные знания о своем состоянии и о том какие команды она может попытаться выполнить; внедрение этой специфичности в модуль `ProxySection` потребует его модификации для поддержки каждой новой секции.

---

### Проверка доступности в `ProxySection`

Секция признается доступной для передачи команды только при одновременном выполнении трех верхнеуровневых условий ([`IsSectionAvailable`](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvProxySection/js/srvProxySection.js#L89-L94)):

1. **Глобальный режим аппарата ([`GlobalStateAllowsCommand`](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvProxySection/js/srvProxySection.js#L170-L173)):**  
   Проверяется состояние [`StatesController.Machine.States.Mode`](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvStatesController/js/srvSectionStateController.ts). Режим должен быть строго равен `GLOBAL_MACHINE_STATE.OK`.
2. **Готовность секции ([`SectionStateAllowsCommand`](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvProxySection/js/srvProxySection.js#L175-L180)):**  
   Проверяется статус секции в дереве состояний:
   - `Status == SECTION_STATUS.IDLE` (секция не занята выполнением другой операции);
   - `IsAvailable == AVAILABLE_STATE.YES` (секция не отключена административно и не заблокирована).
3. **Исправность электропитания секции ([`SectionPSUAllowsCommand`](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvProxySection/js/srvProxySection.js#L182-L186)):**  
   Проверяется состояние соответствующего источника питания (`PSU`) в [`StatesController.Machine.States.PSU`](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvStatesController/js/srvSectionStateController.ts). Временно используются следующие флаги:
   - `ShortCircuit != 'YES'` (отсутствует короткое замыкание);
   - `Enabled != 'NO'` (линия питания включена).
    Планируется заменит их на один общий флаг.

---

### Событийная модель (EventEmitter2)

Экземпляр `ClassProxySection` содержит внутренний эмиттер событий `this.Events`:

| Событие | Направление | Описание |
| :--- | :--- | :--- |
| **`command`** | Исходящее | Генерируется методом `RouteCommand(msg)` при успешной первичной фильтрации заказа для отправки на исполнение в секцию. |
| **`response`** | Исходящее | Генерируется методом `RouteResponse(msg)` для отправки брокеру/клиенту ответов (как быстрых `FAIL` от прокси, так и итоговых от секций). |

---

### Поля класса

<div style="color: #555">

- `public Events: EventEmitter2` — шина внутренних событий сервиса (`command`, `response`).
- `private _Sections: TypeTarget[]` — массив зарегистрированных целевых секций аппарата (метаданные `id` и `name`).
- `private _StateController: StatesController` — ссылка на экземпляр центрального контроллера состояний [`StatesController`](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvStatesController/js/srvSectionStateController.ts).

</div>

---

### Конструктор

```javascript
constructor({ sections, StateController })
```

**Параметры:**
- `sections: TypeTarget[]` — массив описаний секций (каждый элемент содержит `{ id, name }`).
- `StateController: StatesController` — экземпляр контроллера состояний аппарата для проверки операционных флагов.

---

### Методы класса

<div style="color: #555">

- **`get BaseTopics(): Array<{ topic: string, payload: any }>`**  
  Возвращает массив базовых топиков для первичной публикации брокеру (включает топик `Machine/Sections` со списком зарегистрированных секций).

- **`ProcessTransaction({ Transaction }): Array<{ section: string, _order: Order }> | undefined`**  
  Точка входа входящей транзакции.  
  1. Проверяет общее состояние автомата (`GlobalStateAllowsCommand`). Если аппарат не готов — транзакция отклоняется.
  2. Итерируется по заказам `Orders`.
  3. Для каждой целевой секции вызывает `IsSectionAvailable(Target)`.
  4. Если секция доступна — добавляет заказ в список разрешенных (`ordersFiltered`).
  5. Если секция недоступна — формирует на каждую ячейку заказа ответ с ошибкой (`CreateResponse` с `Result: 'FAIL'`) и немедленно отправляет его через `RouteResponse`.
  6. Возвращает массив разрешенных заказов для дальнейшей передачи секциям.

- **`ProcessResponse({ Response }): { topic: string, payload: Response } | undefined`**  
  Обрабатывает ответ, поступивший от секции. Проверяет принадлежность целевой секции (`GetSectionByTarget`). Если секция найдена в конфигурации, возвращает объект публикации в топик `'Machine/Response'`.

- **`IsSectionAvailable(target: TypeTarget): boolean`**  
  Определяет доступность секции по верхнеуровневым системным флагам (`SectionStateAllowsCommand` && `SectionPSUAllowsCommand`).

- **`GlobalStateAllowsCommand(): boolean`**  
  Проверяет глобальный режим аппарата (`Mode === GLOBAL_MACHINE_STATE.OK`).

- **`SectionStateAllowsCommand(sectionId: number): boolean`**  
  Проверяет, свободна ли секция (`Status === SECTION_STATUS.IDLE`) и находится ли в доступном состоянии (`IsAvailable === AVAILABLE_STATE.YES`).

- **`SectionPSUAllowsCommand(sectionId: number): boolean`**  
  Проверяет отсутствие аварий на блоке питания шины секции (проверка на КЗ и статус включения).

- **`ProcessHID({ type, barcode, device }): { topic: string, payload: object } | undefined`**  
  Преобразует низкоуровневые события считывателей штрихкодов / RFID в стандартизированные транзакции верхнего уровня (публикация в топики `Machine/QR` или `Machine/RFID`).

- **`CreateResponse({ Transaction, Target, Cell }): { Response: object }`**  
  Создает стандартизированный объект ответа с ошибкой (`Result: 'FAIL'`) и связкой `ParentID = Transaction.ID`.

- **`RouteCommand(msg): void`**  
  Эмитит событие `command` во внутреннюю шину `Events`.

- **`RouteResponse(msg): void`**  
  Эмитит событие `response` во внутреннюю шину `Events`.

- **`GetSectionByTarget(tag: TypeTarget): TypeTarget | undefined`**  
  Выполняет сопоставление секции по `id` или по `name`.

- **`FilterResp(com, resp): boolean`**  
  Проверяет соответствие ответа исходной команде по равенству идентификаторов (`com.ID == resp.ParentID`).

</div>

---

### Форматы сообщений ([Messages.d.ts](file:///S:/nikita.umnov/Project-27_2025-N1-SOFT/js/srvProxySection/js/Messages.d.ts))

#### Входящая транзакция (`Transaction`):
```typescript
export interface Transaction {
    ID: string;          // Уникальный идентификатор транзакции
    Timestamp: string;   // Временная метка
    UserID: string;      // Идентификатор пользователя
    Source: string;      // Источник команды
    Orders: Order[];     // Список заказов для секций
}

export interface Order {
    Target: TypeTarget;  // Целевая секция ({ id, name })
    Command: string;     // Имя команды (GetItem, SetLiftLevel, RotateSpiral, OpenDeliveryBox и др.)
    Cells: Cell[];       // Список целевых ячеек
}
```

#### Ответ на транзакцию (`Response`):
```typescript
export interface Response {
    ID: string;          // Идентификатор ответа
    ParentID: string;    // Идентификатор исходной транзакции (Transaction.ID)
    Timestamp: number;   // Время формирования
    Target: TypeTarget;  // Секция, сформировавшая ответ
    Cell: Cell;          // Обработанная ячейка
    Result: "OK" | "FAIL"; // Результат выполнения
}
```

---

### Пример использования

```javascript
const ClassProxySection = require('./srvProxySection');
const StatesController = require('../../srvStatesController/js/srvSectionStateController').default;

// 1. Описание целевых секций аппарата
const sections = [
    { id: 'sec-spiral-01', name: 'Spiral_Upper' },
    { id: 'sec-locker-02', name: 'Locker_Lower' }
];

// 2. Инициализация прокси-сервиса секций
const proxySection = new ClassProxySection({
    sections,
    StateController: statesControllerInstance
});

// 3. Подписка на маршрутизируемые события
proxySection.Events.on('command', ({ section, order }) => {
    console.log(`[PROXY] Передача команды ${order.Command} в секцию ${section}`);
    // фасад конкретной секции принимает заказ и выполняет собственную детальную валидацию
});

proxySection.Events.on('response', (responseMsg) => {
    console.log('[PROXY] Ответ для брокера/ВУ:', responseMsg);
    // публикация ответа в MQTT топик "Machine/Response"
});

// 4. Обработка входящей транзакции от Верхнего Уровня
const incomingTransaction = {
    Transaction: {
        ID: 'txn-100234',
        Orders: [
            {
                Target: { id: 'sec-spiral-01', name: 'Spiral_Upper' },
                Command: 'GetItem',
                Cells: [{ row: 1, column: 2, quantity: 1, itemID: 'item-abc' }]
            }
        ]
    }
};

const validOrders = proxySection.ProcessTransaction(incomingTransaction);
// Если секция 'sec-spiral-01' готова — заказ передается секции.
// Если секция занята или обесточена — proxySection сразу отправит Response { Result: 'FAIL' }.
```

</div>
