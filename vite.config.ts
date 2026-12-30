import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';

function emitBuildVersion(buildId: string): Plugin {
  return {
    name: 'war-emit-build-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ buildId }),
      });
    },
  };
}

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
  const appBuildId =
    mode === 'development'
      ? 'dev'
      : (process.env['VERCEL_GIT_COMMIT_SHA']?.slice(0, 12) ?? String(Date.now()));

  return {
    plugins: [tailwindcss(), emitBuildVersion(appBuildId)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    define: {
      __SUPABASE_URL__: JSON.stringify(supabaseUrl),
      __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(supabasePublishableKey),
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
    },
    esbuild: {
      drop: mode === 'development' ? ['debugger'] : ['console', 'debugger'],
      legalComments: 'none',
    },
    build: {
      target: 'es2022',
      sourcemap: false,
    },
  };
});

