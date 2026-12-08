FROM node:24-slim

WORKDIR /app

# Сначала копируем только манифесты зависимостей для кэширования слоёв
COPY package.json package-lock.json ./
COPY js/VMTestRunner/client/package.json js/VMTestRunner/client/package-lock.json ./js/VMTestRunner/client/

RUN npm ci && npm --prefix js/VMTestRunner/client ci

# Точечное копирование только нужных для VMTestRunner модулей
COPY tsconfig.json ./
COPY js/VMTestRunner ./js/VMTestRunner
COPY js/srvSpiralSection ./js/srvSpiralSection
COPY js/VMEmulator ./js/VMEmulator
COPY js/srvStatesController ./js/srvStatesController

EXPOSE 3001 5173 9229
