import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
        },
    },
    server: {
        host: true,
        proxy: {
            '/api': {
                target: process.env.VITE_API_TARGET ?? 'http://localhost:3001',
                changeOrigin: true,
            },
        },
    },
});
