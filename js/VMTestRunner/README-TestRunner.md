# VM Test Runner — Работа с Docker-контейнером

## 1. Локальный запуск для разработки (dev-режим)

Из **корня репозитория**:

```bash
docker compose -f js/VMTestRunner/docker-compose.yml up --build -d
```

* Код репозитория монтируется внутрь контейнеров (`volumes: ../..:/app`), поэтому изменения в `js/VMTestRunner`, `js/srvSpiralSection`, `js/VMEmulator` и `js/srvStatesController` применяются автоматически без пересборки образа (`tsx watch` для бэкенда и Vite HMR для фронтенда).
* **Открытые порты:**
  * `5173` — фронтенд (Vite dev server, `http://localhost:5173`);
  * `3001` — API и SSE бэкенда (`http://localhost:3001`);
  * `9229` — Node.js Inspector (`--inspect=0.0.0.0:9229`) для подключения отладчика (VS Code `attach` к `localhost:9229` или `chrome://inspect`).

Остановка контейнеров:

```bash
docker compose -f js/VMTestRunner/docker-compose.yml down
```

---

## 2. Упаковка образа в файл (для переноса)

Из **корня репозитория**:

```bash
docker build -f js/VMTestRunner/Dockerfile -t vm-test-runner:dev .
docker save -o vm-test-runner.tar vm-test-runner:dev
```

---

## 3. Развёртывание на другой машине

```bash
git clone <url-репозитория>
cd Project-27_2025-N1-SOFT
docker compose -f js/VMTestRunner/docker-compose.yml up --build -d
```
