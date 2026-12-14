import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_JSON_PATH = path.resolve(__dirname, 'src/data/konaweLandmarksDefault.json');
const DEFAULT_TXT_DIR = path.resolve(__dirname, 'data');
const DEFAULT_TXT_PATH = path.resolve(DEFAULT_TXT_DIR, 'konawe-landmarks-default.txt');

interface StoredLandmark {
  label: string;
  buildingType: 'mill' | 'warehouse' | 'office' | 'bulog';
  lat: number;
  lon: number;
}

interface StoredPayload {
  updatedAt: string;
  lockedLabels: string[];
  landmarks: StoredLandmark[];
}

function formatLandmarksTxt(payload: StoredPayload): string {
  const lockedSet = new Set(payload.lockedLabels);
  const lines: string[] = [
    '# DATA POSISI DEFAULT LANDMARK KABUPATEN KONAWE',
    `# Diperbarui: ${payload.updatedAt}`,
    `# Terkunci: ${payload.lockedLabels.length}/${payload.landmarks.length}`,
    '# Format: NO | NAMA_LANDMARK | TIPE | LATITUDE | LONGITUDE | STATUS',
    '',
  ];

  payload.landmarks.forEach((lm, idx) => {
    const no = String(idx + 1).padStart(2, '0');
    const status = lockedSet.has(lm.label) ? 'TERKUNCI' : 'TERBUKA';
    lines.push(
      `${no} | ${lm.label} | ${lm.buildingType} | ${lm.lat.toFixed(7)} | ${lm.lon.toFixed(7)} | ${status}`
    );
  });

  return lines.join('\n') + '\n';
}

function readStoredDefaults(): StoredPayload | null {
  try {
    if (!fs.existsSync(DEFAULT_JSON_PATH)) return null;
    const raw = fs.readFileSync(DEFAULT_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredPayload>;
    if (!Array.isArray(parsed.landmarks)) return null;
    return {
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      lockedLabels: Array.isArray(parsed.lockedLabels)
        ? parsed.lockedLabels.filter((x): x is string => typeof x === 'string')
        : [],
      landmarks: parsed.landmarks.filter(
        (lm): lm is StoredLandmark =>
          !!lm &&
          typeof lm.label === 'string' &&
          typeof lm.lat === 'number' &&
          Number.isFinite(lm.lat) &&
          typeof lm.lon === 'number' &&
          Number.isFinite(lm.lon)
      ),
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/landmarks-default', (_req, res) => {
    const stored = readStoredDefaults();
    if (!stored) {
      res.status(404).json({ error: 'Default landmark file not found' });
      return;
    }
    res.json(stored);
  });

  app.post('/api/landmarks-default', (req, res) => {
    const body = req.body as Partial<StoredPayload> | undefined;
    if (!body || !Array.isArray(body.landmarks) || body.landmarks.length === 0) {
      res.status(400).json({ error: 'Invalid landmarks payload' });
      return;
    }

    const sanitizedLandmarks: StoredLandmark[] = [];
    for (const item of body.landmarks) {
      if (
        !item ||
        typeof item.label !== 'string' ||
        typeof item.lat !== 'number' ||
        !Number.isFinite(item.lat) ||
        typeof item.lon !== 'number' ||
        !Number.isFinite(item.lon)
      ) {
        res.status(400).json({ error: 'Invalid landmark coordinate entry' });
        return;
      }
      const bType =
        item.buildingType === 'office' ||
        item.buildingType === 'warehouse' ||
        item.buildingType === 'bulog'
          ? item.buildingType
          : 'mill';
      sanitizedLandmarks.push({
        label: item.label.trim(),
        buildingType: bType,
        lat: Number(item.lat.toFixed(7)),
        lon: Number(item.lon.toFixed(7)),
      });
    }

    const validLabels = new Set(sanitizedLandmarks.map((l) => l.label));
    const sanitizedLocked = Array.isArray(body.lockedLabels)
      ? Array.from(
          new Set(
            body.lockedLabels.filter(
              (lbl): lbl is string => typeof lbl === 'string' && validLabels.has(lbl)
            )
          )
        )
      : [];

    const payload: StoredPayload = {
      updatedAt:
        typeof body.updatedAt === 'string' ? body.updatedAt : new Date().toISOString(),
      lockedLabels: sanitizedLocked,
      landmarks: sanitizedLandmarks,
    };

    try {
      fs.mkdirSync(path.dirname(DEFAULT_JSON_PATH), { recursive: true });
      fs.writeFileSync(DEFAULT_JSON_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');

      fs.mkdirSync(DEFAULT_TXT_DIR, { recursive: true });
      fs.writeFileSync(DEFAULT_TXT_PATH, formatLandmarksTxt(payload), 'utf8');

      res.json({
        ok: true,
        savedCount: payload.landmarks.length,
        lockedCount: payload.lockedLabels.length,
        updatedAt: payload.updatedAt,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save landmark defaults',
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
