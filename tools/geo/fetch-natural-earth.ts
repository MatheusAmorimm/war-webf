import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const CACHE_DIR = path.resolve(process.cwd(), 'tools/geo/cache');

const DATASETS = [
  {
    filename: 'ne_50m_admin_0_countries.geojson',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson',
  },
  {
    filename: 'ne_50m_admin_1_states_provinces.geojson',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_1_states_provinces.geojson',
  },
] as const;

async function main(): Promise<void> {
  mkdirSync(CACHE_DIR, { recursive: true });

  for (const dataset of DATASETS) {
    const outPath = path.join(CACHE_DIR, dataset.filename);
    if (existsSync(outPath)) {
      console.log(`[geo:fetch] Cache encontrado: ${dataset.filename}`);
      continue;
    }

    console.log(`[geo:fetch] Baixando ${dataset.filename}...`);
    const response = await fetch(dataset.url);
    if (!response.ok) {
      throw new Error(`Falha ao baixar ${dataset.url} (HTTP ${response.status})`);
    }
    const text = await response.text();
    writeFileSync(outPath, text, 'utf8');
    console.log(`[geo:fetch] Salvo: ${outPath} (${(Buffer.byteLength(text) / 1024).toFixed(0)} KB)`);
  }
}

main().catch((error: unknown) => {
  console.error('[geo:fetch] Erro:', error);
  process.exit(1);
});

