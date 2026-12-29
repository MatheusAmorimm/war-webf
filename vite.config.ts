import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Explicit allowlist: only public Supabase values enter the client bundle.
  // SUPABASE_SERVICE_ROLE_KEY is NEVER included here or in envPrefix.
  const supabaseUrl = (env['SUPABASE_URL'] || env['VITE_SUPABASE_URL'] || '').trim();
  const supabasePublishableKey = (
    env['SUPABASE_PUBLISHABLE_KEY'] ||
    env['SUPABASE_ANON_KEY'] ||
    env['VITE_SUPABASE_PUBLISHABLE_KEY'] ||
    env['VITE_SUPABASE_ANON_KEY'] ||
    ''
  ).trim();

  return {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    define: {
      __SUPABASE_URL__: JSON.stringify(supabaseUrl),
      __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(supabasePublishableKey),
    },
    esbuild: {
      drop: ['debugger'],
    },
    build: {
      target: 'es2022',
      sourcemap: false,
    },
  };
});

