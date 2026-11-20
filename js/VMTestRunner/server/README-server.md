# VMTestRunner Server (Backend)

Бэкенд-часть `VMTestRunner` — изолированный оркестратор прогона тестовых сценариев спиральной секции вендингового аппарата поверх реального `StatesController`, `ClassVendingSectionFacade`, `ProxyChannelStub` и эмулятора оборудования `VMEmulator`, а также HTTP/SSE API-сервер на Fastify для интеграции с веб-интерфейсом.

---

## 1. Структура модулей

### `js/VMTestRunner/server/js/`
- **`apiServer.ts`** — Fastify-сервер (`createApiServer()`), предоставляющий REST-эндпоинты и SSE-поток событий прогона.
- **`RunManager.ts`** — менеджер активных и завершённых прогонов: хранит состояние `RunRecord` (`RUNNING`, `COMPLETED`, `ABORTED`, `TIMED_OUT`, `ERROR`), транслирует события `timeline` и `done`.
- **`ScenarioRunner.ts`** — основной оркестратор (`ScenarioRunner extends EventEmitter2`): валидирует сценарий, собирает окружение, запускает транзакцию фасада, контролирует watchdog-таймаут и `abort()`, гарантирует очистку ресурсов в `finally`.
- **`runContext.ts`** — фабрики сборки изолированного тестового окружения:
  - `resolveMachineAndSectionConfig(scenario, opts)` — строгий выбор `MachineConfig` и целевой `SectionConfig` (без фолбэков) с проверкой обязательных каналов.
  - `createStatesController(config, statesOverride?, existing?)` — создание `StatesController` и `SpiralSectionState` для всех секций из `config.Sections` с опциональным глубоким патчем `statesOverride`.
  - `createEmulatorEnv(config, secConf, channelsPatch)` — инициализация `ProxyChannelStub` (начальный `seed` каналов) и `DeviceEmulator`.
  - `createFacadeEnv(secConf, stub, statesController, pushEvent)` — создание `ClassVendingSectionFacade` с пробросом логов в таймлайн.
- **`FaultDispatcher.ts`** — диспетчер стартовых (`mode: 'atStart'`) и рантайм (`mode: 'runtime'`) аварий.
- **`ReportBuilder.ts`** — `ScenarioReportBuilder`: накопление `timeline`, `responses` и `triggeredFaults` и сборка итогового `ScenarioReport`.
- **`presets.ts`** — библиотека типовых сценариев `HMI_PRESETS` (`test1_1`..`test4_2`).

### `js/VMTestRunner/shared/`
- **`scenario.schema.ts`** — Zod-схемы (`TestScenarioSchema`, `parseScenario`) и TypeScript-типы (`ScenarioReport`, `TimelineEvent`, `FacadeResponseItem`).
- **`api.contract.ts`** — DTO-контракты REST API (`StartRunRequest`, `StartRunResponse`, `RunStatusResponse`, `RunStatus`, `SectionType`).
- **`patch.ts`** — `applyDeepPatch` для рекурсивного патча объектов и элементов массивов по числовым индексам.
- **`channels.ts`** — извлечение карты каналов и резолв символических путей (`Door.Sensor`, `Lift.MotorCtrl`) в физические имена каналов из `MachineConfig`.

---

## 2. Архитектура и связь подсистем

```mermaid
flowchart LR
    UI["Web HMI / HTTP Client"] -->|"REST + SSE"| API["apiServer.ts (Fastify)"]
    API --> RM["RunManager"]
    RM --> SR["ScenarioRunner"]

    SR --> RB["ScenarioReportBuilder"]
    SR --> RC["runContext.ts (Фабрики)"]

    RC --> SC["StatesController + SpiralSectionState"]
    RC --> STUB["ProxyChannelStub (Шина каналов)"]
    RC --> EMU["DeviceEmulator (VMEmulator)"]
    RC --> FAC["ClassVendingSectionFacade"]

    SR --> FD["FaultDispatcher"]
    FD -->|"injectChannel / onSet"| STUB
    FD -->|"patchStates"| SC
    FD -->|"patchEmulator (emu.configure)"| EMU

    FAC <-->|"GetValue / SetValue"| STUB
    EMU <-->|"onSet / inject"| STUB
    FAC <-->|"States / Config"| SC
```

Ключевой принцип: **вся логика моделирования физического оборудования находится в `js/VMEmulator`**, а `VMTestRunner` остаётся тонким оркестратором, связывающим `DeviceEmulator`, `ProxyChannelStub`, `StatesController` и `ClassVendingSectionFacade`.

---

## 3. Поток вызовов при прогоне и работа с `VMEmulator`

```mermaid
sequenceDiagram
    participant Client as "RunManager / Тест"
    participant Runner as "ScenarioRunner"
    participant Ctx as "runContext.ts"
    participant Stub as "ProxyChannelStub"
    participant Emu as "DeviceEmulator"
    participant FD as "FaultDispatcher"
    participant Facade as "ClassVendingSectionFacade"

    Client->>Runner: run(rawScenario, opts)
    Runner->>Runner: parseScenario(rawScenario)
    Runner->>Ctx: resolveMachineAndSectionConfig()
    Runner->>Ctx: createStatesController(config, statesOverride)
    Runner->>Ctx: createEmulatorEnv(config, secConf, channelsPatch)
    Ctx->>Stub: new ProxyChannelStub() + seed(initialChannels)
    Ctx->>Emu: new DeviceEmulator({ ProxyCh: stub, channels, size })
    Runner->>Ctx: createFacadeEnv(secConf, stub, statesController)

    Note over Runner: Ожидание INIT_SETTLE_MS (80 мс), очистка стартового шума
    Runner->>Emu: attachSectionSimulation(scenario.emulator)

    Runner->>FD: new FaultDispatcher({ stub, statesController, emu })
    Runner->>FD: applyStartFaults(faults)
    Runner->>FD: armRuntimeFaults(faults)

    Runner->>Facade: PerformTransaction(payload)
    loop Выполнение заказа
        Facade->>Stub: SetValue (UP / DOWN / MatrixCtrl / Box.Lock)
        Stub->>Emu: onSet(...) -> реакция Lift / SpiralSection / Box
        Emu->>Stub: inject(...) -> ток, напряжение, импульсы датчиков
        FD->>Emu: (при триггере) emu.configure(patch)
        Facade-->>Runner: Events.emit('response', FacadeResponseItem)
    end

    Runner->>FD: cleanup()
    Runner->>Emu: cleanup()
    Runner->>Facade: Reset()
    Runner->>Stub: reset({ removeListeners: true })
    Runner-->>Client: ScenarioReport
```

### Взаимодействие с `VMEmulator` (`DeviceEmulator`)
1. **Нормализация и засев каналов:** при создании `new DeviceEmulator({ ProxyCh, channels, size })` выполняется `normalizeChannels(channels)`, после чего `emu.seedDefaults(channelsPatch)` инициализирует датчики всех подсистем без зависимости от тестовых фикстур секции.
2. **Подключение симуляции:** `emu.attachSectionSimulation(scenario.emulator)` вызывает `emu.configure(opts)` и запускает реактивные циклы `lift.startReactiveSimulation()`, `spiralSection.startReactiveSimulation()` и авто-цикл люка выдачи:
   - `Lift` и `SpiralSection` наследуются от `BaseHardwareUnit` и хранят собственное ООП-состояние (`hasPower`, `isShorted`, `elevating`, `noPowerTargets`, `shortTargets`, `runningTargets`).
   - При `!hasPower` или `isShorted` (`liftNoPower` / `liftShortOnStart`) лифт сбрасывает `elevating = false` и прекращает генерацию импульсов `LevelSensor`.
   - В `SpiralSection` при КЗ (`shortOnStep1` / `shortTargets`) на `step: 1` выставляется ток КЗ и просаживается напряжение (`MIN_VOLTAGE - 2`), а при `Off` восстанавливается `24 В`. При отсутствии питания (`noPower` / `noPowerTargets`) на `step: 2` ток остаётся `CURR.idle`. При штатном запуске периодически генерируются импульсы тампера в цикле `while (runningTargets.has(unitIndex))` до команды `Off`.
3. **Управление авариями в рантайме (`FaultDispatcher`):**
   - Триггеры: `afterMs` (таймер от запуска) и `onChannelSet` (подписка через `stub.onSet(channel, ...)` с поддержкой частичного сопоставления `match` и счётчика срабатываний `occurrence`).
   - Действия (`FaultAction`):
     - `injectChannel` — запись значения в канал (`stub.inject(channel, value, { emit: true })`, `samples` раз).
     - `patchStates` — рекурсивный патч `statesController.Machine.States` через `applyDeepPatch`.
     - `patchEmulator` — вызов `emu.configure(action.patch)`, который напрямую обновляет ООП-состояние `Lift`/`SpiralSection` без переподписки слушателей.
4. **Прерывание и таймаут:**
   - `runner.abort()` поддерживается как во время `INIT_SETTLE_MS` (до запуска транзакции), так и во время выполнения транзакции (вызов `facade.Section.Abort()`).
   - При превышении `scenario.timeoutMs` срабатывает watchdog и также вызывает `facade.Section.Abort()`.

---

## 4. REST и SSE API (`apiServer.ts`)

Сервер по умолчанию слушает порт `3001` (`process.env.PORT ?? 3001`). В режиме разработки запросы с фронтенда проксируются через Vite dev-proxy (`/api` -> `http://localhost:3001`).

| Метод | Маршрут | Назначение | Запрос | Ответ |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/presets` | Получить библиотеку пресетов | — | `200`: `Record<string, TestScenarioInput>` |
| `POST` | `/api/states/init` | Инициализировать дерево `StatesController.Machine.States` из `MachineConfig` | `{ machineConfig: MachineConfig }` | `200`: `{ states }` / `400`: `{ error }` |
| `POST` | `/api/runs` | Запустить сценарий в фоне | `{ sectionType: 'SPIRAL', scenario }` | `202`: `{ runId, status: 'RUNNING' }` / `400`: `{ error }` |
| `POST` | `/api/runs/:runId/abort` | Прервать активный прогон | — | `200`: `{ runId, aborted, status }` / `404` |
| `GET` | `/api/runs/:runId` | Получить текущий статус и отчёт прогона | — | `200`: `RunStatusResponse` / `404` |
| `GET` | `/api/runs/:runId/events` | SSE-стрим событий прогона | — | `text/event-stream` |

### Формат SSE (`GET /api/runs/:runId/events`)
1. При подключении клиент сразу получает все уже накопленные события `timeline` и подписывается на новые.
2. По завершении прогона (или сразу при подключении к уже завершённому прогону) сервер отправляет событие `done` и закрывает поток:
   - `event: timeline` -> `data: TimelineEvent` (`timestamp`, `elapsedMs`, `kind`, `level?`, `message`, `data?`)
   - `event: done` -> `data: RunStatusResponse` (`runId`, `sectionType`, `status`, `report`, `error?`)

---

## 5. Запуск и тестирование

- **Запуск API-сервера:**
  ```bash
  npx tsx js/VMTestRunner/server/js/apiServer.ts
  ```
- **Проверка типов TypeScript:**
  ```bash
  npx tsc --noEmit
  ```
- **Интеграционные тесты диспетчера и Fastify API:**
  ```bash
  npx tsx --test js/VMTestRunner/test/dispatcher.test.ts
  ```
- **Unit-тесты пресетов демонстрации:**
  ```bash
  npx tsx --test js/VMTestRunner/server/tests/unit/presets.test.ts
  ```
