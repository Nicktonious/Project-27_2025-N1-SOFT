import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
    const envDir = fileURLToPath(new URL('..', import.meta.url));
    const env = loadEnv(mode, envDir, '');

    if (command === 'serve') {
        if (!env.VITE_API_TARGET) {
            throw new Error('Не задана переменная VITE_API_TARGET (проверьте js/VMTestRunner/.env)');
        }
        if (!env.CLIENT_PORT) {
            throw new Error('Не задана переменная CLIENT_PORT (проверьте js/VMTestRunner/.env)');
        }
        if (!env.API_PREFIX) {
            throw new Error('Не задана переменная API_PREFIX (проверьте js/VMTestRunner/.env)');
        }
    }

    return {
        envDir,
        plugins: [react()],
        resolve: {
            alias: {
                '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
            },
        },
        server:
            command === 'serve'
                ? {
                      host: true,
                      port: Number(env.CLIENT_PORT),
                      proxy: {
                          [env.API_PREFIX]: {
                              target: env.VITE_API_TARGET,
                              changeOrigin: true,
                          },
                      },
                  }
                : undefined,
    };
});
