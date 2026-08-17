import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import Database from 'better-sqlite3';
import multer from 'multer';
import fs from 'fs';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// Initialize Firebase Admin
// NOTE (security update): Firebase Storage was removed from this project.
// Media (images/videos) are now stored locally on this server's disk and
// served over HTTPS from your own domain (APP_URL), with automatic
// expiration/cleanup. Firestore is kept only for the optional
// followers_history analytics feature.
let db: any;

async function initFirebase() {
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    const envProject = process.env.GOOGLE_CLOUD_PROJECT || process.env.PROJECT_ID;

    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const finalProjectId = envProject || config.projectId;
      const dbId = config.firestoreDatabaseId || '(default)';

      console.log(`[Firebase] Initializing Firestore only. Project: ${finalProjectId}, Database: ${dbId}`);

      try {
        initializeApp({ projectId: finalProjectId });
      } catch (appErr: any) {
        if (appErr.code !== 'app/duplicate-app') throw appErr;
      }

      db = getFirestore(dbId);
      console.log('[Firebase] Firestore initialized (used only for follower history analytics).');
    }
  } catch (e: any) {
    console.error('[Firebase] Initialization error (non-fatal, only affects follower history analytics):', e.message);
  }
}

initFirebase();

// Ensure uploads directory exists for storage
const publicUploadsDir = path.join(process.cwd(), 'public', 'uploads');
const tempUploadsDir = path.join(process.cwd(), 'uploads');
[publicUploadsDir, tempUploadsDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ---------------------------------------------------------------------------
// Security: admin token protecting all /api/* routes.
// Set ADMIN_TOKEN (and optionally ADMIN_EMAIL / ADMIN_PASSWORD) as
// environment variables in EasyPanel. Without ADMIN_TOKEN set, the API is
// left open and a warning is printed on every boot — set it in production.
// ---------------------------------------------------------------------------
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

if (!ADMIN_TOKEN) {
  console.warn('⚠️  [Security] ADMIN_TOKEN não definido. As rotas /api/* estão ABERTAS para qualquer pessoa.');
  console.warn('⚠️  [Security] Defina ADMIN_TOKEN, ADMIN_EMAIL e ADMIN_PASSWORD nas variáveis de ambiente para proteger o painel.');
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!ADMIN_TOKEN) return next(); // not configured yet — see warning above
  const header = req.get('x-admin-token') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (header && header === ADMIN_TOKEN) return next();
  return res.status(401).json({ error: 'Não autorizado. Faça login novamente.' });
}

// ---------------------------------------------------------------------------
// Media expiration (auto-delete uploaded files after a set number of days)
// ---------------------------------------------------------------------------
const DEFAULT_MEDIA_TTL_DAYS = 30;

function scheduleMediaCleanupRow(dbRef: Database.Database, filename: string, expiresAt: number) {
  dbRef.prepare(
    `INSERT INTO media_files (filename, uploaded_at, expires_at, deleted) VALUES (?, ?, ?, 0)`
  ).run(filename, Date.now(), expiresAt);
}

function runMediaCleanup(dbRef: Database.Database) {
  try {
    const now = Date.now();
    const expired = dbRef.prepare(
      `SELECT id, filename FROM media_files WHERE expires_at <= ? AND deleted = 0`
    ).all(now) as { id: number; filename: string }[];

    for (const row of expired) {
      const filePath = path.join(publicUploadsDir, row.filename);
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        console.log(`[Cleanup] Arquivo expirado removido: ${row.filename}`);
      } catch (e: any) {
        console.warn(`[Cleanup] Falha ao remover ${row.filename}:`, e.message);
      }
      dbRef.prepare(`UPDATE media_files SET deleted = 1 WHERE id = ?`).run(row.id);
    }
    if (expired.length > 0) {
      console.log(`[Cleanup] ${expired.length} arquivo(s) expirado(s) removido(s).`);
    }
  } catch (e: any) {
    console.error('[Cleanup] Erro ao rodar limpeza de mídia expirada:', e.message);
  }
}

// Configure multer for temp file storage
const storage_multer = multer.diskStorage({
  destination: (req, file, cb) => cb(null, tempUploadsDir),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage: storage_multer,
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit
});

// Initialize SQLite for scheduling
const dataDir = process.env.DATA_DIR || process.cwd();
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
const db_sqlite = new Database(path.join(dataDir, 'scheduler.db'));
db_sqlite.exec(`
  CREATE TABLE IF NOT EXISTS scheduled_posts (
    id TEXT PRIMARY KEY,
    account_json TEXT,
    post_data_json TEXT,
    scheduled_at TEXT,
    status TEXT DEFAULT 'pending',
    error_message TEXT
  )
`);

db_sqlite.exec(`
  CREATE TABLE IF NOT EXISTS story_insights (
    id TEXT PRIMARY KEY,
    ig_id TEXT,
    timestamp INTEGER,
    caption TEXT,
    media_type TEXT,
    media_url TEXT,
    thumbnail_url TEXT,
    reach INTEGER,
    views INTEGER,
    replies INTEGER,
    shares INTEGER,
    last_updated INTEGER,
    has_insights INTEGER DEFAULT 0,
    insight_error TEXT
  )
`);

db_sqlite.exec(`
  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    ig_id TEXT,
    type TEXT,
    text TEXT,
    media_id TEXT,
    media_url TEXT,
    permalink TEXT,
    username TEXT,
    timestamp INTEGER,
    is_read INTEGER DEFAULT 0
  )
`);

db_sqlite.exec(`
  CREATE TABLE IF NOT EXISTS media_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    uploaded_at INTEGER,
    expires_at INTEGER,
    deleted INTEGER DEFAULT 0
  )
`);

db_sqlite.exec(`
  CREATE TABLE IF NOT EXISTS followers_history (
    date TEXT,
    ig_id TEXT,
    followers_count INTEGER,
    follows_count INTEGER,
    media_count INTEGER,
    PRIMARY KEY (date, ig_id)
  )
`);

// Schema Migration: Ensure columns exist
try {
  const tableInfo = db_sqlite.prepare("PRAGMA table_info(story_insights)").all() as any[];
  const hasInsightsColumn = tableInfo.find(col => col.name === 'has_insights');
  if (!hasInsightsColumn) {
    db_sqlite.exec("ALTER TABLE story_insights ADD COLUMN has_insights INTEGER DEFAULT 0");
    console.log("Migration: Added has_insights column to story_insights table.");
  }
  const hasErrorColumn = tableInfo.find(col => col.name === 'insight_error');
  if (!hasErrorColumn) {
    db_sqlite.exec("ALTER TABLE story_insights ADD COLUMN insight_error TEXT");
    console.log("Migration: Added insight_error column to story_insights table.");
  }
} catch (e) {
  console.error("Migration error:", e);
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  // Rate limiting to protect against abuse / brute force on the API
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 120, // 120 requests per minute per IP
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Muitas requisições. Aguarde um momento e tente novamente.' }
  });
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10, // 10 login attempts per 15 min per IP
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Muitas tentativas de login. Aguarde alguns minutos.' }
  });
  app.use('/api', apiLimiter);

  // Login route — issues the admin token used to authorize every other /api/* call.
  app.post('/api/auth/login', loginLimiter, (req, res) => {
    const { email, password } = req.body || {};
    if (!ADMIN_TOKEN || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
      return res.status(503).json({ error: 'Login não configurado no servidor. Defina ADMIN_TOKEN, ADMIN_EMAIL e ADMIN_PASSWORD.' });
    }
    if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
      return res.json({ token: ADMIN_TOKEN, email });
    }
    return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
  });

  // Public health check used to confirm the Node/Express API is running in production.
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'Labs Bonsono',
      service: 'api',
      timestamp: new Date().toISOString()
    });
  });

  // Every other /api/* route requires the admin token from here on.
  app.use('/api', requireAdmin);

  // Helper to wait
  const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  // Helper for fetching with basic retry and rate limit handling
  async function fetchWithRetry(url: string, options: any = {}, maxRetries = 2) {
    let lastError: any = null;
    for (let i = 0; i < maxRetries + 1; i++) {
      try {
        const resp = await fetch(url, options);
        
        // Ensure we handle non-JSON responses from Meta or proxies
        const contentType = resp.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          const text = await resp.text();
          console.error(`[Fetch] Expected JSON but got ${contentType}. Body start: ${text.substring(0, 200)}`);
          throw new Error(`Resposta inválida do servidor (não é JSON). Status: ${resp.status}`);
        }

        const data = await resp.json();
        
        if (data.error) {
          // If rate limit error (code 4 or 17 or 613)
          if ([4, 17, 613].includes(data.error.code)) {
            console.warn(`Rate limit hit on attempt ${i + 1}. Waiting...`);
            await delay(5000 * (i + 1)); // Backoff
            lastError = data.error;
            continue;
          }
          return data; // Return other errors to be handled by caller
        }
        return data;
      } catch (e: any) {
        lastError = e;
        console.warn(`[Fetch] Attempt ${i + 1} failed: ${e.message}`);
        await delay(1000 * (i + 1));
      }
    }
    return { error: lastError || { message: 'Maximum retries reached' } };
  }

  // Safe JSON helper to use with direct fetch calls
  async function safeJson(resp: Response) {
    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
        const text = await resp.text();
        console.error(`[safeJson] Non-JSON response (${contentType}): ${text.substring(0, 200)}`);
        throw new Error(`O Instagram retornou uma resposta inválida (HTML). Isso geralmente indica um erro temporário nos servidores da Meta. Status: ${resp.status}`);
    }
    return resp.json();
  }

  // Helper to fix common cloud storage links to be direct download links
  function fixMediaUrl(url: string) {
    if (!url) return url;
    let finalUrl = url;
    if (finalUrl.includes('dropbox.com')) {
      finalUrl = finalUrl.replace('www.dropbox.com', 'dl.dropboxusercontent.com')
                         .replace(/\?dl=0$/, '')
                         .replace(/&dl=0$/, '');
    }
    // We strictly warn about Google Drive in the logs, but still try to fix simple links
    // The preferred way is to use the App's upload button.
    else if (finalUrl.includes('drive.google.com')) {
      const driveIdMatch = finalUrl.match(/\/file\/d\/([^\/]+)/) || finalUrl.match(/id=([^\&]+)/);
      if (driveIdMatch && driveIdMatch[1]) {
        finalUrl = `https://drive.google.com/uc?export=download&id=${driveIdMatch[1]}`;
      }
    }
    return finalUrl;
  }

  // NEW: Helper to validate if a URL is direct and public
  async function validateMediaUrl(url: string, expectedTypePrefex: string = 'video/') {
    try {
      console.log(`[Validate] checking URL: ${url}`);
      const resp = await fetch(url, { method: 'HEAD', redirect: 'follow' });
      
      if (!resp.ok) {
        console.error(`[Validate] URL returned status ${resp.status}`);
        return { valid: false, error: `Link retornou erro ${resp.status}. Verifique se é público.` };
      }

      const contentType = resp.headers.get('content-type') || '';
      console.log(`[Validate] Detected Content-Type: ${contentType}`);

      if (expectedTypePrefex === 'video/' && !contentType.includes('video/') && !contentType.includes('application/octet-stream')) {
        // Octet-stream is common for direct downloads that are actually videos
        if (!url.toLowerCase().match(/\.(mp4|mov|m4v)($|\?)/)) {
           return { valid: false, error: `Link não parece ser um vídeo direto (Content-Type: ${contentType}).` };
        }
      }
      
      if (contentType.includes('text/html')) {
        return { valid: false, error: 'Link aponta para uma página HTML, não para o arquivo direto. Use o botão de upload do app.' };
      }

      return { valid: true, contentType };
    } catch (e: any) {
      console.error(`[Validate] Error checking URL: ${e.message}`);
      return { valid: false, error: `Não foi possível acessar o link: ${e.message}` };
    }
  }

  // Helper to ensure any external media URL (litterbox, catbox, dropbox, drive, etc.)
  // is downloaded and re-hosted on Firebase Storage as a clean, direct .mp4 / .jpg URL
  async function ensureDirectMediaUrl(inputUrl: string): Promise<string> {
    if (!inputUrl || typeof inputUrl !== 'string') return inputUrl;
    const trimmed = inputUrl.trim();
    if (!trimmed) return trimmed;

    // If it's ALREADY a direct Firebase Storage or local uploaded file, no need to ingest again
    if (trimmed.includes('storage.googleapis.com') || 
        trimmed.includes('firebasestorage.googleapis.com') || 
        trimmed.includes('/uploads/')) {
      return trimmed;
    }

    try {
      console.log(`[Auto-Ingest] Detectado link externo. Baixando mídia para re-hospedar: ${trimmed}`);
      let downloadUrl = fixMediaUrl(trimmed);

      // Attempt to download the external video/image
      const resp = await fetch(downloadUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });

      if (!resp.ok) {
        console.warn(`[Auto-Ingest] HTTP ${resp.status} ao baixar ${downloadUrl}. Usando link original.`);
        return downloadUrl;
      }

      const contentType = resp.headers.get('content-type') || '';
      console.log(`[Auto-Ingest] Content-Type detectado: ${contentType}`);

      // Check if it's HTML (error/preview page)
      if (contentType.includes('text/html')) {
        console.warn(`[Auto-Ingest] O link aponta para uma página HTML, não um vídeo direto.`);
        return downloadUrl;
      }

      const arrayBuffer = await resp.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      if (buffer.length < 1000) {
        console.warn(`[Auto-Ingest] Arquivo muito pequeno (${buffer.length} bytes). Mantendo URL original.`);
        return downloadUrl;
      }

      // Determine extension and media type
      let ext = '.mp4';
      if (contentType.includes('image/png') || downloadUrl.toLowerCase().endsWith('.png')) ext = '.png';
      else if (contentType.includes('image/jpeg') || contentType.includes('image/jpg') || downloadUrl.toLowerCase().endsWith('.jpg') || downloadUrl.toLowerCase().endsWith('.jpeg')) ext = '.jpg';
      else if (contentType.includes('video/quicktime') || downloadUrl.toLowerCase().endsWith('.mov')) ext = '.mov';
      else if (contentType.includes('image/gif')) ext = '.gif';

      const filename = `ingested_${Date.now()}_${Math.random().toString(36).substring(2, 8)}${ext}`;

      // Save locally on this server's disk and serve it from our own domain.
      const localPath = path.join(publicUploadsDir, filename);
      fs.writeFileSync(localPath, buffer);

      // Default expiration: 30 days after upload for auto-ingested links.
      const expiresAt = Date.now() + DEFAULT_MEDIA_TTL_DAYS * 24 * 60 * 60 * 1000;
      scheduleMediaCleanupRow(db_sqlite, filename, expiresAt);

      const host = process.env.APP_URL || 'http://localhost:3000';
      const publicUrl = `${host}/uploads/${filename}`;
      console.log(`[Auto-Ingest] Sucesso! Mídia salva localmente: ${publicUrl} (expira em ${DEFAULT_MEDIA_TTL_DAYS} dias)`);
      return publicUrl;
    } catch (err: any) {
      console.error(`[Auto-Ingest] Falha ao re-hospedar link externo: ${err.message}`);
      return fixMediaUrl(trimmed);
    }
  }

  // Helper to publish a post (extracted for reuse in scheduler)
  async function publishToSocial(account: any, postData: any) {
    const { accessToken, pageAccessToken, instagramBusinessId, facebookPageId } = account;
    let { caption, mediaUrl, coverUrl, carouselUrls, mediaType, shareToFacebook } = postData;
    
    console.log(`[Publish] Attempting to publish to Instagram.`);
    console.log(`[Publish] Original Media Type: ${mediaType}`);

    // Auto-ingest external URLs to ensure direct Firebase / GCS hosting for Meta Graph API
    if (mediaUrl) {
      mediaUrl = await ensureDirectMediaUrl(mediaUrl);
    }
    if (carouselUrls && carouselUrls.length > 0) {
      carouselUrls = await Promise.all(carouselUrls.map((u: string) => ensureDirectMediaUrl(u)));
    }
    
    // Auto-detect if it's a video based on extension or cloud storage type
    let finalMediaType = mediaType;
    const isVideoExtension = /\.(mp4|mov|avi|wmv|m4v)($|\?)/i.test(mediaUrl || '') || 
                             (mediaType === 'VIDEO' || mediaType === 'REELS') ||
                             (mediaUrl?.includes('drive.google.com') && mediaType === 'STORY');
    
    if (mediaType === 'IMAGE' && isVideoExtension) {
      console.log(`[Publish] Auto-detected video context for IMAGE post. Switching to VIDEO.`);
      finalMediaType = 'VIDEO';
    }

    // Validation step for videos
    if (finalMediaType === 'VIDEO' || finalMediaType === 'REELS' || (finalMediaType === 'STORY' && isVideoExtension)) {
      const validation = await validateMediaUrl(fixMediaUrl(mediaUrl));
      if (!validation.valid) {
        throw new Error(`Validação de Vídeo Falhou: ${validation.error}`);
      }
    }
    
    const fbToken = pageAccessToken || accessToken;

    // Retry logic for the whole process if a transient error occurs
    let mainAttempts = 0;
    const maxMainAttempts = 3;

    while (mainAttempts < maxMainAttempts) {
      try {
        let creationId = '';

        // Step 1: Create Media Container for Instagram
        let endpoint = `https://graph.facebook.com/v19.0/${instagramBusinessId}/media`;
        let params: any = {
          access_token: accessToken,
          caption: caption
        };

        if (finalMediaType === 'CAROUSEL' && carouselUrls && carouselUrls.length > 0) {
          console.log(`[Publish] Processing CAROUSEL with ${carouselUrls.length} items (Attempt ${mainAttempts + 1})`);
          const itemIds: string[] = [];
          
          for (const url of carouselUrls) {
            const itemUrl = fixMediaUrl(url);
            const isItemVideo = /\.(mp4|mov|avi|wmv|m4v)($|\?)/i.test(itemUrl);
            
            // Validation step for carousel items
            if (isItemVideo) {
              const validation = await validateMediaUrl(itemUrl);
              if (!validation.valid) throw new Error(`Falha no item ${url}: ${validation.error}`);
            }
            
            const itemParams: any = {
              access_token: accessToken,
              is_carousel_item: true
            };

            if (isItemVideo) {
              itemParams.media_type = 'VIDEO';
              itemParams.video_url = itemUrl;
            } else {
              itemParams.image_url = itemUrl;
            }

            const itemResp = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(itemParams)
            });
            const itemData = await safeJson(itemResp);
            if (itemData.error) throw new Error(`Erro no item do carrossel: ${itemData.error.message}`);
            
            const itemId = itemData.id;
            
            // If item is video, wait for it to be processed before continuing
            if (isItemVideo) {
              console.log(`[Publish] Carousel item ${itemId} is a video. Waiting for processing...`);
              let itemStatus = 'IN_PROGRESS';
              let itemAttempts = 0;
              while (itemStatus !== 'FINISHED' && itemAttempts < 40) {
                await new Promise(resolve => setTimeout(resolve, 5000));
                const statusResp = await fetch(`https://graph.facebook.com/v19.0/${itemId}?fields=status_code&access_token=${accessToken}`);
                const statusData = await safeJson(statusResp);
                itemStatus = statusData.status_code;
                if (itemStatus === 'FINISHED') break;
                if (itemStatus === 'ERROR') {
                  let detailedReason = 'Motivo desconhecido (Meta)';
                  try {
                    const reasonResp = await fetch(`https://graph.facebook.com/v19.0/${itemId}?fields=failure_reason&access_token=${accessToken}`);
                    const reasonData = await safeJson(reasonResp);
                    detailedReason = reasonData.failure_reason || statusData.status || detailedReason;
                  } catch (e) {
                    detailedReason = statusData.status || detailedReason;
                  }
                  throw new Error(`Erro ao processar vídeo no carrossel: ${detailedReason}`);
                }
                itemAttempts++;
              }
            }

            itemIds.push(itemId);
            
            // Small delay between item creation
            await new Promise(resolve => setTimeout(resolve, 1000));
          }
          
          params = {
            access_token: accessToken,
            caption: caption,
            media_type: 'CAROUSEL',
            children: itemIds
          };
        } else if (finalMediaType === 'STORY') {
          console.log(`[Publish] Processing STORY (Attempt ${mainAttempts + 1})`);
          const results = [];
          
          // If single story, wrap mediaUrl in an array
          const effectiveStories = (carouselUrls && carouselUrls.length > 0) ? carouselUrls : [mediaUrl];
          
          for (const url of effectiveStories) {
            if (!url) continue;
            const storyMediaUrl = fixMediaUrl(url);
            const isStoryVideo = /\.(mp4|mov|avi|wmv|m4v)($|\?)/i.test(storyMediaUrl);
            
            let storyAttempts = 0;
            let published = false;
            let lastError = '';

            while (!published && storyAttempts < 2) {
              try {
                // Na segunda tentativa, tentamos sem o cache buster se a primeira falhou
                const useCacheBuster = storyAttempts === 0;
                const aggressiveRandom = Math.random().toString(36).substring(2, 10);
                const cacheBuster = `ig_cb=${instagramBusinessId}_${Date.now()}_${aggressiveRandom}`;
                const isSignedUrl = storyMediaUrl.includes('X-Goog-Signature') || storyMediaUrl.includes('Signature=') || storyMediaUrl.includes('token=');
                
                let finalStoryUrl = storyMediaUrl;
                if (useCacheBuster && !isSignedUrl) {
                  finalStoryUrl = storyMediaUrl.includes('?') ? `${storyMediaUrl}&${cacheBuster}` : `${storyMediaUrl}?${cacheBuster}`;
                }

                console.log(`[Publish] Creating story container (Attempt ${storyAttempts + 1}). URL: ${finalStoryUrl.substring(0, 100)}...`);

                const storyParams: any = {
                  access_token: accessToken,
                  media_type: 'STORIES'
                };

                if (isStoryVideo) storyParams.video_url = finalStoryUrl;
                else storyParams.image_url = finalStoryUrl;

                const storyContainerResp = await fetch(endpoint, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(storyParams)
                });

                const storyContainerData = await safeJson(storyContainerResp);
                if (storyContainerData.error) {
                   const errCode = storyContainerData.error.code;
                   const errMsg = storyContainerData.error.message;
                   if (errCode === 2207001 || errMsg.includes('aspect ratio')) {
                     throw new Error('A proporção do vídeo/imagem para Stories deve ser exatamente 9:16 (Ex: 1080x1920).');
                   }
                   throw new Error(`Erro ao criar container: ${errMsg}`);
                }

                const storyCreationId = storyContainerData.id;

                // Wait for processing if video
                if (isStoryVideo) {
                  let storyStatus = 'IN_PROGRESS';
                  let checkAttempts = 0;
                  while (storyStatus !== 'FINISHED' && checkAttempts < 45) {
                    await new Promise(resolve => setTimeout(resolve, checkAttempts < 5 ? 5000 : 10000));
                    const statusResp = await fetch(`https://graph.facebook.com/v19.0/${storyCreationId}?fields=status_code&access_token=${accessToken}`);
                    const statusData = await safeJson(statusResp);
                    storyStatus = statusData.status_code;
                    
                    if (storyStatus === 'FINISHED') break;
                    if (storyStatus === 'ERROR') {
                      let detailedReason = 'Motivo desconhecido (Meta)';
                      try {
                        const reasonResp = await fetch(`https://graph.facebook.com/v19.0/${storyCreationId}?fields=failure_reason&access_token=${accessToken}`);
                        const reasonData = await safeJson(reasonResp);
                        detailedReason = reasonData.failure_reason || statusData.status || detailedReason;
                      } catch (e) {
                        detailedReason = statusData.status || detailedReason;
                      }
                      
                      // Check for download failure or duration/aspect ratio issues
                      if (detailedReason.includes('2207077')) {
                        throw new Error('O Instagram não conseguiu baixar seu vídeo. Verifique se o link é público e acessível.');
                      }
                      if (detailedReason.includes('duration') || detailedReason.includes('2207001')) {
                        throw new Error('O vídeo de Stories deve ter no máximo 60 segundos e proporção 9:16.');
                      }
                      
                      throw new Error(`Processamento falhou: ${detailedReason}`);
                    }
                    checkAttempts++;
                  }
                }

                // Extra wait before publishing
                await new Promise(resolve => setTimeout(resolve, 8000));

                // Final Publish attempt
                const storyPublishResp = await fetch(`https://graph.facebook.com/v19.0/${instagramBusinessId}/media_publish`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    access_token: accessToken,
                    creation_id: storyCreationId
                  })
                });
                const storyPublishData = await safeJson(storyPublishResp);

                if (!storyPublishData.error) {
                  results.push(storyPublishData.id);
                  console.log(`[Publish] Story item published: ${storyPublishData.id}`);
                  published = true;
                } else {
                  lastError = storyPublishData.error.message;
                  console.warn(`[Publish] Publish error on attempt ${storyAttempts + 1}: ${lastError}`);
                  
                  if (lastError.includes('Fatal') || lastError.includes('Media ID is not available')) {
                    storyAttempts++;
                    if (storyAttempts < 2) {
                      console.log(`[Publish] Detected Fatal error. Retrying whole container process in 10s...`);
                      await new Promise(resolve => setTimeout(resolve, 10000));
                      continue;
                    }
                  }
                  throw new Error(lastError);
                }
              } catch (e: any) {
                lastError = e.message;
                console.error(`[Publish] Internal Story processing error:`, e);
                storyAttempts++;
                if (storyAttempts >= 2) throw e;
                await new Promise(resolve => setTimeout(resolve, 5000));
              }
            }
            
            // Wait between stories
            await new Promise(resolve => setTimeout(resolve, 2000));
          }

          // Return the ID of the last published story or a combined one
          return { success: true, ig_id: results[results.length - 1], count: results.length };

        } else {
          const finalMediaUrl = fixMediaUrl(mediaUrl);
          // Add a unique cache buster per account to prevent IG download collisions
          // More aggressive random string to ensure URL looks completely new to IG's crawlers
          const aggressiveRandom = Math.random().toString(36).substring(2, 10);
          const cacheBuster = `ig_cb=${instagramBusinessId}_${Date.now()}_${aggressiveRandom}`;
          
          // CRITICAL: Do NOT add cache buster to signed URLs (Firebase/Google Storage) as it invalidates the signature
          const isSignedUrl = finalMediaUrl.includes('X-Goog-Signature') || finalMediaUrl.includes('Signature=') || finalMediaUrl.includes('token=');
          
          const finalMediaUrlWithCB = isSignedUrl 
            ? finalMediaUrl 
            : (finalMediaUrl.includes('?') ? `${finalMediaUrl}&${cacheBuster}` : `${finalMediaUrl}?${cacheBuster}`);

          if (finalMediaType === 'IMAGE') {
            params.image_url = finalMediaUrlWithCB;
          } else if (finalMediaType === 'VIDEO') {
            params.video_url = finalMediaUrlWithCB;
            params.media_type = 'VIDEO';
            if (coverUrl) params.cover_url = coverUrl;
          } else if (finalMediaType === 'REELS') {
            params.video_url = finalMediaUrlWithCB;
            params.media_type = 'REELS';
            if (coverUrl) params.cover_url = coverUrl;
          } else if (finalMediaType === 'STORY') {
            if (isVideoExtension) {
              params.video_url = finalMediaUrlWithCB;
            } else {
              params.image_url = finalMediaUrlWithCB;
            }
            params.media_type = 'STORIES';
          }
        }

        const containerResponse = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params)
        });
        const containerData = await safeJson(containerResponse);

        if (containerData.error) {
          console.error('Instagram Container Error:', JSON.stringify(containerData.error, null, 2));
          let userMessage = containerData.error.message;
          
          // Specific handling for common error codes
          if (containerData.error.code === 9004) {
            userMessage = 'O Instagram não reconheceu o link como uma foto ou vídeo válido. Isso acontece se o link não termina com a extensão do arquivo (ex: .jpg, .png, .mp4) ou se o servidor da imagem bloqueia o acesso do Instagram.';
          } else if (containerData.error.code === 36001) {
            userMessage = 'O Instagram não conseguiu acessar o arquivo ou o formato não é suportado. Verifique se a imagem é pública e se o link abre em uma aba anônima. Se você usou o upload do app, o servidor de desenvolvimento pode estar restringindo o acesso externo.';
          } else if (containerData.error.code === 10) {
            userMessage = 'Erro de permissão ou link inacessível. Verifique se a imagem é pública e se o link está correto.';
          } else if (containerData.error.code === 190) {
            userMessage = 'O seu token de acesso expirou ou foi invalidado (por exemplo, por uma troca de senha no Facebook). Por favor, remova a conta nas Configurações e adicione-a novamente.';
          }

          throw new Error(`Erro do Instagram: ${userMessage} (Código: ${containerData.error.code})`);
        }

        creationId = containerData.id;
        if (!creationId) {
          console.error('Instagram Response missing ID:', containerData);
          throw new Error('O Instagram não retornou um ID de mídia. Verifique se o link da imagem/vídeo é público e direto.');
        }

        // Step 2: If Video/Reels/Story-Video, wait for processing
        const isVideo = finalMediaType === 'VIDEO' || finalMediaType === 'REELS' || (finalMediaType === 'STORY' && isVideoExtension);
        
        if (isVideo) {
          console.log(`[Publish] Video detected. Waiting for Instagram processing...`);
          let status = 'IN_PROGRESS';
          let attempts = 0;
          while (status !== 'FINISHED' && attempts < 60) {
            await delay(status === 'IN_PROGRESS' ? 10000 : 5000);
            const statusData = await fetchWithRetry(`https://graph.facebook.com/v19.0/${creationId}?fields=status_code,status&access_token=${accessToken}`);
            
            if (statusData.error) {
              console.error('Instagram Status Check Error:', statusData.error);
              if (statusData.error.code === 4) {
                 await delay(20000);
                 attempts++;
                 continue; 
              }
              throw new Error(`Erro ao verificar status do vídeo: ${statusData.error.message}`);
            }

            status = statusData.status_code;
            console.log(`[Publish] Video status: ${status} (Attempt ${attempts + 1})`);
            
            if (status === 'FINISHED') break;
            if (status === 'ERROR') {
              console.error('Instagram Video Processing Error details:', statusData);
              
              let detailedReason = statusData.status || 'Motivo desconhecido (Meta)';
              try {
                const reasonData = await fetchWithRetry(`https://graph.facebook.com/v19.0/${creationId}?fields=failure_reason&access_token=${accessToken}`);
                if (reasonData && reasonData.failure_reason) {
                  detailedReason = reasonData.failure_reason;
                }
              } catch (e) {
                console.warn(`[Publish] Could not fetch failure_reason for container ${creationId}`);
              }

              const errorCode = statusData.error?.code;
              const errorMsg = statusData.error?.message || detailedReason;
              
              let friendlyReason = errorMsg;
              if (errorCode === 2207077 || errorMsg.includes('2207077')) {
                friendlyReason = "Falha ao baixar o vídeo. O Instagram não conseguiu ler o arquivo do servidor de origem.";
              } else if (errorMsg.includes('failure_reason')) {
                friendlyReason = "Erro interno de comunicação com a Meta. O vídeo pode estar corrompido ou em formato incompatível.";
              }

              if (mainAttempts < maxMainAttempts - 1) {
                console.warn(`[Publish] Video processing failed with status ERROR: ${errorMsg}. Retrying...`);
                throw new Error('RETRY_MAIN');
              }
              throw new Error(`O Instagram encontrou um erro ao processar seu vídeo: ${friendlyReason}`);
            }
            attempts++;
          }
          if (status !== 'FINISHED') throw new Error('O vídeo demorou muito para ser processado pelo Instagram. Tente um arquivo menor ou aguarde alguns minutos.');
        }

        // Step 3: Publish Media to Instagram
        console.log(`[Publish] Finalizing publication for creationId: ${creationId}`);
        await new Promise(resolve => setTimeout(resolve, 8000)); // Increased wait before final publish

        const publishResponse = await fetch(`https://graph.facebook.com/v19.0/${instagramBusinessId}/media_publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            access_token: accessToken,
            creation_id: creationId
          })
        });
        const publishData = await safeJson(publishResponse);
        if (publishData.error) {
          console.error('Instagram Publish Error:', publishData.error);
          let userMessage = publishData.error.message;
          
          if (publishData.error.code === 2207077 || userMessage.includes('Media ID is not available')) {
             if (mainAttempts < maxMainAttempts - 1) {
                console.warn(`[Publish] Final publish failed with Media ID not available. Retrying...`);
                throw new Error('RETRY_MAIN');
             }
          }

          if (userMessage.includes('Media ID is not available')) {
            userMessage = 'O Instagram não conseguiu acessar ou processar a imagem. Isso pode ser um erro temporário de download do Instagram.';
          } else if (publishData.error.code === 190) {
            userMessage = 'O seu token de acesso expirou ou foi invalidado.';
          }
          throw new Error(`Erro na publicação final: ${userMessage}`);
        }

        // Step 4: Share to Facebook Page
        if (shareToFacebook && facebookPageId) {
          console.log(`[Facebook] Attempting to share to Facebook Page: ${facebookPageId}`);
          
          let fbMediaUrl = finalMediaType === 'CAROUSEL' ? fixMediaUrl(carouselUrls?.[0] || '') : fixMediaUrl(mediaUrl);
          const isActuallyVideo = finalMediaType === 'VIDEO' || finalMediaType === 'REELS' || (finalMediaType === 'STORY' && isVideoExtension) || (finalMediaType === 'CAROUSEL' && /\.(mp4|mov|avi|wmv|m4v)($|\?)/i.test(fbMediaUrl));
          const fbType = isActuallyVideo ? 'videos' : 'photos';
          
          const fbParams = new URLSearchParams();
          fbParams.append('access_token', fbToken);

          if (fbType === 'photos') {
            fbParams.append('url', fbMediaUrl);
            fbParams.append('caption', caption);
          } else {
            fbParams.append('file_url', fbMediaUrl);
            fbParams.append('description', caption);
            const title = caption.split('\n')[0].substring(0, 60) || 'Nova publicação';
            fbParams.append('title', title);
          }
          
          const fbEndpoint = `https://graph.facebook.com/v19.0/${facebookPageId}/${fbType}`;
          const fbResponse = await fetch(fbEndpoint, {
            method: 'POST',
            body: fbParams
          });
          const fbData = await fbResponse.json();
          if (fbData.error) console.error('Facebook Posting Error:', JSON.stringify(fbData.error, null, 2));
        }

        return { success: true, ig_id: publishData.id };
      } catch (error: any) {
        if (error.message === 'RETRY_MAIN') {
          mainAttempts++;
          console.log(`[Publish] Retrying whole publish process (Attempt ${mainAttempts + 1})...`);
          await delay(15000); // Wait 15s before retry
          continue;
        }
        throw error;
      }
    }
    throw new Error('Máximo de tentativas de publicação atingido.');
  }

  // Background Scheduler Worker
  setInterval(async () => {
    const now = new Date().toISOString();
    const pendingPosts = db_sqlite.prepare("SELECT * FROM scheduled_posts WHERE status = 'pending' AND scheduled_at <= ?").all(now);

    for (const post of pendingPosts as any[]) {
      try {
        const account = JSON.parse(post.account_json);
        const postData = JSON.parse(post.post_data_json);
        
        await publishToSocial(account, postData);
        
        db_sqlite.prepare("UPDATE scheduled_posts SET status = 'success' WHERE id = ?").run(post.id);
        console.log(`Scheduled post ${post.id} published successfully.`);
      } catch (error: any) {
        console.error(`Failed to publish scheduled post ${post.id}:`, error);
        db_sqlite.prepare("UPDATE scheduled_posts SET status = 'error', error_message = ? WHERE id = ?").run(error.message, post.id);
      }
    }
  }, 60000); // Check every minute

  // API Routes
  
  app.post('/api/accounts/validate', async (req, res) => {
    const { accessToken } = req.body;
    if (!accessToken) return res.status(400).json({ error: 'Token is required' });

    const appId = process.env.FACEBOOK_APP_ID;
    const appSecret = process.env.FACEBOOK_APP_SECRET;

    try {
      let finalToken = accessToken;

      // Step 0: Exchange for Long-Lived Token if App Credentials exist
      if (appId && appSecret) {
        try {
          const exchangeResponse = await fetch(`https://graph.facebook.com/v19.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${appId}&client_secret=${appSecret}&fb_exchange_token=${accessToken}`);
          const exchangeData = await exchangeResponse.json();
          if (exchangeData.access_token) {
            finalToken = exchangeData.access_token;
            console.log('Token exchanged for long-lived version.');
          }
        } catch (e) {
          console.error('Failed to exchange token, using original:', e);
        }
      }

      // Step A: Get User's Pages AND their Page Access Tokens
      const pagesResponse = await fetch(`https://graph.facebook.com/v19.0/me/accounts?fields=name,access_token,instagram_business_account,picture&access_token=${finalToken}`);
      const pagesData = await pagesResponse.json();

      if (pagesData.error) throw new Error(pagesData.error.message);

      const accounts = [];

      for (const page of pagesData.data) {
        if (page.instagram_business_account) {
          const igId = page.instagram_business_account.id;
          
          const igDetailsResponse = await fetch(`https://graph.facebook.com/v19.0/${igId}?fields=username,name,profile_picture_url&access_token=${finalToken}`);
          const igDetails = await igDetailsResponse.json();

          accounts.push({
            id: igId,
            name: igDetails.name || page.name,
            username: igDetails.username,
            profilePictureUrl: igDetails.profile_picture_url || page.picture?.data?.url,
            accessToken: finalToken,
            pageAccessToken: page.access_token, // Crucial for posting to FB
            instagramBusinessId: igId,
            facebookPageId: page.id
          });
        }
      }

      if (accounts.length === 0) {
        return res.status(404).json({ error: 'Nenhuma conta do Instagram Business encontrada vinculada às suas páginas do Facebook.' });
      }

      res.json({ accounts });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erro ao validar token' });
    }
  });

  app.post('/api/verify-token', async (req, res) => {
    const { accessToken } = req.body;
    if (!accessToken) return res.status(400).json({ error: 'Token is required' });

    try {
      const response = await fetch(`https://graph.facebook.com/v19.0/me?access_token=${accessToken}`);
      const data = await response.json();
      
      if (data.error) {
        return res.json({ valid: false, error: data.error.message });
      }
      
      res.json({ valid: true, name: data.name });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/post', async (req, res) => {
    const { account, postData } = req.body;

    if (postData.scheduledAt) {
      // Schedule for later
      const id = Math.random().toString(36).substr(2, 9);
      db_sqlite.prepare("INSERT INTO scheduled_posts (id, account_json, post_data_json, scheduled_at) VALUES (?, ?, ?, ?)").run(
        id,
        JSON.stringify(account),
        JSON.stringify(postData),
        postData.scheduledAt
      );
      return res.json({ success: true, scheduled: true, id });
    }

    try {
      const result = await publishToSocial(account, postData);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erro ao publicar' });
    }
  });

  app.get('/api/scheduled', (req, res) => {
    const posts = db_sqlite.prepare("SELECT * FROM scheduled_posts ORDER BY scheduled_at ASC").all();
    res.json(posts.map((p: any) => ({
      ...p,
      account: JSON.parse(p.account_json),
      postData: JSON.parse(p.post_data_json)
    })));
  });

  app.delete('/api/scheduled/:id', (req, res) => {
    db_sqlite.prepare("DELETE FROM scheduled_posts WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  });

  app.get('/api/account/details', async (req, res) => {
    const { igId, accessToken } = req.query as { igId: string, accessToken: string };
    if (!igId || !accessToken) return res.status(400).json({ error: 'igId and accessToken are required' });

    try {
      const response = await fetchWithRetry(`https://graph.facebook.com/v19.0/${igId}?fields=username,name,profile_picture_url,biography,followers_count,follows_count,media_count,website&access_token=${accessToken}`);
      res.json(response);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/stories', async (req, res) => {
    const { igId, accessToken } = req.query as { igId: string, accessToken: string };
    if (!igId || !accessToken) return res.status(400).json({ error: 'igId and accessToken are required' });

    try {
      const response = await fetchWithRetry(`https://graph.facebook.com/v19.0/${igId}/stories?fields=id,media_type,media_url,thumbnail_url,timestamp,permalink&limit=100&access_token=${accessToken}`);
      res.json(response);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/media/update-caption', async (req, res) => {
    const { mediaId, caption, accessToken } = req.body;
    if (!mediaId || !caption || !accessToken) return res.status(400).json({ error: 'mediaId, caption and accessToken are required' });

    try {
      const response = await fetchWithRetry(`https://graph.facebook.com/v19.0/${mediaId}?caption=${encodeURIComponent(caption)}&access_token=${accessToken}`, {
        method: 'POST'
      });
      res.json(response);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/media/:mediaId', async (req, res) => {
    const { mediaId } = req.params;
    const { accessToken } = req.query as { accessToken: string };
    if (!mediaId || !accessToken) return res.status(400).json({ error: 'mediaId and accessToken are required' });

    try {
      // Note: Instagram Graph API usually dose NOT support DELETE for media.
      // We still try it and return the specific error from FB.
      const response = await fetchWithRetry(`https://graph.facebook.com/v19.0/${mediaId}?access_token=${accessToken}`, {
        method: 'DELETE'
      });
      res.json(response);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/highlights', async (req, res) => {
    const { igId, accessToken } = req.query as { igId: string, accessToken: string };
    if (!igId || !accessToken) return res.status(400).json({ error: 'igId and accessToken are required' });

    try {
      // Expanded fields to get cover media URLs
      const highlightsResponse = await fetchWithRetry(`https://graph.facebook.com/v19.0/${igId}/highlights?fields=id,name,cover_media{thumbnail_url,media_url},media_count&access_token=${accessToken}`);
      res.json(highlightsResponse);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const API_VERSION = 'v25.0';

  function maskToken(token: string) {
    if (!token || token.length < 15) return '***';
    return `${token.substring(0, 8)}...${token.substring(token.length - 6)}`;
  }

  async function fetchStoryInsights(storyId: string, accessToken: string) {
    const url = `https://graph.facebook.com/${API_VERSION}/${storyId}/insights?metric=reach,views,replies,shares&access_token=${accessToken}`;
    
    console.log(`[Stories] Buscando insights para story: ${storyId}`);
    console.log(`[Stories] Token usado (mascarado): ${maskToken(accessToken)}`);

    try {
      const response = await fetch(url);
      const data = await response.json();
      
      console.log(`[Stories] Resposta bruta de insights para ${storyId}:`, JSON.stringify(data));

      if (!response.ok) {
        const errMsg = data.error?.message || 'Erro desconhecido';
        const errCode = data.error?.code;

        console.error(`[Stories] Erro ao buscar insights para story ${storyId}:`, errMsg);

        // Erro 10 significa "não há visualizações suficientes", o que na prática é 0
        if (errCode === 10) {
          console.log(`[Stories] Story ${storyId} com visualizações insuficientes (Erro 10). Tratando como 0.`);
          return {
            reach: 0,
            views: 0,
            replies: 0,
            shares: 0
          };
        }

        return { error: errMsg };
      }

      if (!data.data || data.data.length === 0) {
        console.warn(`[Stories] Nenhum dado de insight (data vazio) retornado para o story ${storyId}`);
        return { error: 'Sem insights disponíveis (data vazio)' };
      }

      const getVal = (name: string) => data.data.find((m: any) => m.name === name)?.values?.[0]?.value ?? 0;

      const results = {
        reach: getVal('reach'),
        views: getVal('views'),
        replies: getVal('replies'),
        shares: getVal('shares')
      };
      
      console.log(`[Stories] Insights processados para ${storyId}:`, JSON.stringify(results));
      return results;
    } catch (error: any) {
      console.error(`[Stories] Erro inesperado ao buscar insights do story ${storyId}:`, error.message);
      return { error: error.message };
    }
  }

  app.get('/api/notifications', (req, res) => {
    const { igId } = req.query;
    let notifications;
    if (igId && igId !== 'all') {
      notifications = db_sqlite.prepare("SELECT * FROM notifications WHERE ig_id = ? ORDER BY timestamp DESC LIMIT 50").all(igId);
    } else {
      notifications = db_sqlite.prepare("SELECT * FROM notifications ORDER BY timestamp DESC LIMIT 100").all();
    }
    res.json({ notifications });
  });

  app.post('/api/notifications/read', (req, res) => {
    const { notificationId } = req.body;
    if (!notificationId) return res.status(400).json({ error: 'notificationId is required' });
    db_sqlite.prepare("UPDATE notifications SET is_read = 1 WHERE id = ?").run(notificationId);
    res.json({ success: true });
  });

  app.get('/api/notifications/fetch-latest', async (req, res) => {
    const { igId, accessToken } = req.query as { igId: string, accessToken: string };
    
    // Support fetching for multiple accounts if igId is comma separated or 'all' logic is handled by caller
    // For now, let's keep the fetch logic per account to avoid rate limits, but simplify the return for 'all'
    
    if (!igId || !accessToken) return res.status(400).json({ error: 'igId and accessToken are required' });

    try {
      // 1. Fetch Mentions (Caption/Comment mentions)
      const mentionsResp = await fetch(`https://graph.facebook.com/v19.0/${igId}/mentioned_media?fields=id,media_type,media_url,timestamp,permalink,owner{username},caption&access_token=${accessToken}`);
      const mentionsData = await mentionsResp.json();

      const stmt = db_sqlite.prepare(`
        INSERT INTO notifications (id, ig_id, type, text, media_id, media_url, permalink, username, timestamp)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `);

      if (mentionsData.data) {
        for (const item of mentionsData.data) {
          stmt.run(
            `mention_${item.id}`,
            igId,
            'mention',
            item.caption || 'Você foi mencionado em uma publicação',
            item.id,
            item.media_url,
            item.permalink,
            item.owner?.username || 'user',
            Math.floor(new Date(item.timestamp).getTime() / 1000)
          );
        }
      }

      // 2. Fetch Tags (Media where user is tagged)
      const tagsResp = await fetch(`https://graph.facebook.com/v19.0/${igId}/tags?fields=id,media_type,media_url,timestamp,permalink,owner{username},caption&access_token=${accessToken}`);
      const tagsData = await tagsResp.json();

      if (tagsData.data) {
        for (const item of tagsData.data) {
          stmt.run(
            `tag_${item.id}`,
            igId,
            'tag',
            item.caption || 'Você foi marcado em uma publicação',
            item.id,
            item.media_url,
            item.permalink,
            item.owner?.username || 'user',
            Math.floor(new Date(item.timestamp).getTime() / 1000)
          );
        }
      }

      // 3. Fetch Recent Media to check for Comments
      const mediaResp = await fetch(`https://graph.facebook.com/v19.0/${igId}/media?fields=id,media_url,permalink,comments{id,text,timestamp,username}&limit=10&access_token=${accessToken}`);
      const mediaData = await mediaResp.json();

      if (mediaData.data) {
        for (const post of mediaData.data) {
          if (post.comments && post.comments.data) {
            for (const comment of post.comments.data) {
              // Don't notify about our own comments (if we knew our username, but for now we skip comments from the IG ID if possible)
              stmt.run(
                `comment_${comment.id}`,
                igId,
                'comment',
                comment.text,
                post.id,
                post.media_url,
                post.permalink,
                comment.username,
                Math.floor(new Date(comment.timestamp).getTime() / 1000)
              );
            }
          }
        }
      }

      const notifications = db_sqlite.prepare("SELECT * FROM notifications WHERE ig_id = ? ORDER BY timestamp DESC LIMIT 50").all(igId);
      res.json({ notifications });
    } catch (e: any) {
      console.error('Error in fetch-latest:', e);
      res.status(500).json({ error: e.message });
    }
  });

  // Insights API Routes
  app.get('/api/insights', async (req, res) => {
    const { igId, accessToken, since, until, pageName } = req.query as { igId: string, accessToken: string, since: string, until: string, pageName: string };
    if (!igId || !accessToken) return res.status(400).json({ error: 'igId and accessToken are required' });

    console.log(`[Account] Conta selecionada: ${pageName || 'Unknown'}`);
    console.log(`[Account] IG User ID usado: ${igId}`);
    console.log(`[Account] Token usado (mascarado): ${maskToken(accessToken)}`);

    const sNum = since ? parseInt(since) : Math.floor(Date.now() / 1000) - (30 * 24 * 60 * 60);
    const uNum = until ? parseInt(until) : Math.floor(Date.now() / 1000);

    const LIMIT_30_DAYS = 30 * 24 * 60 * 60;

    try {
      // Helper to fetch in chunks if range > 30 days
      const fetchInChunks = async (urlBase: string, isTotalValue: boolean) => {
        let currentSince = sNum;
        let combinedData: any[] = [];

        while (currentSince < uNum) {
           const currentUntil = Math.min(currentSince + LIMIT_30_DAYS, uNum);
           // Skip if slice is empty (happens if sNum == uNum)
           if (currentSince === currentUntil) break;

           const chunkUrl = `${urlBase}&since=${currentSince}&until=${currentUntil}`;
           const resp = await fetchWithRetry(chunkUrl);
           
           if (resp.error) throw new Error(resp.error.message);
           
           const chunkData = resp.data || [];
           if (combinedData.length === 0) {
             combinedData = JSON.parse(JSON.stringify(chunkData));
           } else {
             // Merge chunkData into combinedData
             chunkData.forEach((newMetric: any) => {
               const existingMetric = combinedData.find((m: any) => m.name === newMetric.name);
               if (existingMetric) {
                 if (isTotalValue) {
                   // Merge total_value
                   if (typeof newMetric.total_value?.value === 'number') {
                     existingMetric.total_value.value = (existingMetric.total_value.value || 0) + newMetric.total_value.value;
                   } else if (typeof newMetric.total_value?.value === 'object' && newMetric.total_value.value !== null) {
                     // Handle follows_and_unfollows object
                     Object.keys(newMetric.total_value.value).forEach(key => {
                       existingMetric.total_value.value[key] = (existingMetric.total_value.value[key] || 0) + newMetric.total_value.value[key];
                     });
                   }
                 } else {
                   // Merge daily values array
                   if (newMetric.values) {
                     existingMetric.values = [...(existingMetric.values || []), ...newMetric.values];
                   }
                 }
               }
             });
           }
           currentSince = currentUntil;
        }
        return combinedData;
      };

      // Chamada 1 — Alcance e Seguidores (dados diários)
      const dailyUrlBase = `https://graph.facebook.com/${API_VERSION}/${igId}/insights?metric=reach,follower_count&period=day&access_token=${accessToken}`;
      
      // Chamada 2 — Interações, Visitas ao perfil, Follows/Unfollows (total do período)
      const totalsUrlBase = `https://graph.facebook.com/${API_VERSION}/${igId}/insights?metric=total_interactions,profile_views,follows_and_unfollows,views&metric_type=total_value&period=day&access_token=${accessToken}`;
      
      const [dailyData, totalsData] = await Promise.all([
        fetchInChunks(dailyUrlBase, false),
        fetchInChunks(totalsUrlBase, true)
      ]);

      // Breakdown and details
      const breakdownUrl = `https://graph.facebook.com/${API_VERSION}/${igId}/insights?metric=reach,views&period=lifetime&metric_type=total_value&breakdown=follower_type&access_token=${accessToken}`;
      const breakdownResponse = await fetch(breakdownUrl);
      const breakdownData = await breakdownResponse.json();

      const detailsEndpoint = `https://graph.facebook.com/${API_VERSION}/${igId}?fields=followers_count,follows_count,media_count,name,username,profile_picture_url&access_token=${accessToken}`;
      const detailsResponse = await fetch(detailsEndpoint);
      const detailsData = await detailsResponse.json();

      // Persist daily snapshot to Firebase for manual follower tracking
      if (detailsData && !detailsData.error) {
        try {
          const hoje = new Date().toISOString().split('T')[0];
          const docId = `${igId}_${hoje}`;
          
          if (!db) {
            console.error('[Firebase] Database not initialized, cannot save history.');
          } else {
            console.log(`[Firebase] Attempting to save history for ${igId} on ${hoje}...`);
            await db.collection('followers_history').doc(docId).set({
              ig_user_id: igId,
              followers_count: detailsData.followers_count,
              date: hoje,
              timestamp: Date.now()
            }, { merge: true });
            
            console.log('✅ Histórico salvo Firebase:', docId, detailsData.followers_count);
          }
        } catch (firebaseError: any) {
          console.error('❌ Erro CRÍTICO ao salvar no Firebase:', firebaseError.message);
          if (firebaseError.stack) console.error(firebaseError.stack);
        }
      }

      // Fetch history from Firebase for variation and charts
      let history: any[] = [];
      try {
        const startDateString = new Date(sNum * 1000).toISOString().split('T')[0];
        const endDateString = new Date(uNum * 1000).toISOString().split('T')[0];

        // Fetch enough records to cover the requested range (limit 200 is safer against missing indexes)
        const historySnapshot = await db.collection('followers_history')
          .where('ig_user_id', '==', igId)
          .orderBy('date', 'desc')
          .limit(200)
          .get();
          
        history = historySnapshot.docs
          .map(doc => doc.data())
          .filter((data: any) => data.date >= startDateString && data.date <= endDateString)
          .reverse();

        console.log('📊 Histórico Firebase encontrado:', history.length, 'registros no período');
      } catch (err) {
        console.error('❌ Erro ao buscar histórico Firebase:', err);
        history = [];
      }

      res.json({ 
        daily: dailyData,
        totals: totalsData,
        breakdowns: breakdownData.data || [],
        details: detailsData,
        followersHistory: history,
        debug: {
          igId,
          apiVersion: API_VERSION,
          dailyUrl: `https://graph.facebook.com/${API_VERSION}/${igId}/insights?metric=reach,follower_count&period=day&access_token=${maskToken(accessToken)}`,
          detailsUrl: `https://graph.facebook.com/${API_VERSION}/${igId}?fields=followers_count,follows_count,media_count&access_token=${maskToken(accessToken)}`,
          dailyRaw: dailyData,
          detailsRaw: detailsData
        }
      });
    } catch (error: any) {
      console.error('Insights Error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/insights/demographics', async (req, res) => {
    const { igId, accessToken, pageName } = req.query as { igId: string, accessToken: string, pageName: string };
    if (!igId || !accessToken) return res.status(400).json({ error: 'igId and accessToken are required' });

    console.log(`[Demographics] Buscando para conta: ${pageName || 'Unknown'}`);
    console.log(`[Demographics] IG ID: ${igId}`);

    try {
      const timeframe = 'this_month';
      const m = 'reached_audience_demographics,follower_demographics';
      const base = `https://graph.facebook.com/${API_VERSION}/${igId}/insights?metric=${m}&period=lifetime&metric_type=total_value&timeframe=${timeframe}&access_token=${accessToken}`;
      
      const [resCity, resGender] = await Promise.all([
        fetchWithRetry(`${base}&breakdown=city`),
        fetchWithRetry(`${base}&breakdown=gender`)
      ]);

      const dataCity = resCity;
      const dataGender = resGender;

      if (dataCity.error) throw new Error(dataCity.error.message);
      if (dataGender.error) throw new Error(dataGender.error.message);

      // Tag results so frontend can distinguish
      const cityMetrics = (dataCity.data || []).map((m: any) => ({ ...m, _breakdown: 'city' }));
      const genderMetrics = (dataGender.data || []).map((m: any) => ({ ...m, _breakdown: 'gender' }));

      res.json({ demographics: [...cityMetrics, ...genderMetrics] });
    } catch (error: any) {
      console.error('Demographics Error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/insights/posts', async (req, res) => {
    const { igId, accessToken, pageName } = req.query as { igId: string, accessToken: string, pageName: string };
    if (!igId || !accessToken) return res.status(400).json({ error: 'igId and accessToken are required' });

    console.log(`[Insights] Buscando posts para conta: ${pageName || 'Unknown'}`);
    console.log(`[Insights] IG ID: ${igId}`);
    console.log(`[Insights] Token (mascarado): ${maskToken(accessToken)}`);

    try {
      // 1. List media and stories in parallel (Fetch more: limit 100)
      const [mediaResp, storiesResp] = await Promise.all([
        fetchWithRetry(`https://graph.facebook.com/${API_VERSION}/${igId}/media?fields=id,media_type,timestamp,permalink,media_url,thumbnail_url,caption&limit=100&access_token=${accessToken}`),
        fetchWithRetry(`https://graph.facebook.com/${API_VERSION}/${igId}/stories?fields=id,media_type,timestamp,permalink,media_url,thumbnail_url,caption&access_token=${accessToken}`)
      ]);

      if (mediaResp.error) {
        console.error(`[Insights] Erro ao buscar media:`, mediaResp.error.message);
        throw new Error(`Media API Error: ${mediaResp.error.message}`);
      }
      if (storiesResp.error) {
        console.error(`[Insights] Erro ao buscar stories:`, storiesResp.error.message);
        throw new Error(`Stories API Error: ${storiesResp.error.message}`);
      }
      
      const activeStories = storiesResp.data || [];
      const mediaItems = mediaResp.data || [];

      console.log(`[Insights] Stories retornados da Meta (${activeStories.length}):`, JSON.stringify(activeStories));
      console.log(`[Insights] Media retornados da Meta (${mediaItems.length})`);

      // 2. Fetch insights for MEDIA using Batch API (more efficient)
      const batchRequests = mediaItems.map((item: any) => ({
        method: 'GET',
        relative_url: `${item.id}/insights?metric=${item.media_type === 'VIDEO' ? 'reach,views,likes,comments,shares,saved' : 'reach,likes,comments,shares,saved'}`
      }));

      let mediaInsightsBatch: any[] = [];
      if (batchRequests.length > 0) {
        const batchData = await fetchWithRetry(`https://graph.facebook.com/${API_VERSION}/?access_token=${accessToken}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ batch: batchRequests })
        });
        if (batchData.error) throw new Error(`Batch API Error: ${batchData.error.message}`);
        mediaInsightsBatch = batchData;
      }

      const processedMedia = mediaItems.map((item: any, idx: number) => {
        const result = mediaInsightsBatch[idx];
        const insights = { reach: 0, views: 0, likes: 0, comments: 0, shares: 0, saved: 0, total_interactions: 0 };
        let has_insights = false;
        let insight_error = null;

        if (result && result.code === 200) {
          try {
            const body = JSON.parse(result.body);
            const metrics = body.data || [];
            const getVal = (name: string) => metrics.find((m: any) => m.name === name)?.values?.[0]?.value || 0;
            
            insights.reach = getVal('reach');
            insights.views = getVal('views');
            insights.likes = getVal('likes');
            insights.comments = getVal('comments');
            insights.shares = getVal('shares');
            insights.saved = getVal('saved');
            insights.total_interactions = insights.likes + insights.comments + insights.shares + insights.saved;
            has_insights = true;
          } catch (e) {
            console.error(`[Insights] Error parsing media batch response for ${item.id}`);
            insight_error = 'Erro ao processar dados da API';
          }
        } else if (result) {
          try {
            const body = JSON.parse(result.body);
            insight_error = body.error?.message || `Erro ${result.code}`;
          } catch (e) {
            insight_error = `Erro ${result.code}`;
          }
        }

        return { ...item, is_story: false, insights, has_insights, insight_error };
      });

      // 3. Prepare SQL for story upsert outside the loop
      const upsertStory = db_sqlite.prepare(`
        INSERT INTO story_insights (id, ig_id, timestamp, caption, media_type, media_url, thumbnail_url, reach, views, replies, shares, last_updated, has_insights, insight_error)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          reach = COALESCE(excluded.reach, story_insights.reach),
          views = COALESCE(excluded.views, story_insights.views),
          replies = COALESCE(excluded.replies, story_insights.replies),
          shares = COALESCE(excluded.shares, story_insights.shares),
          has_insights = MAX(story_insights.has_insights, excluded.has_insights),
          insight_error = excluded.insight_error,
          last_updated = excluded.last_updated
      `);

      // 4. Fetch insights for STORIES individually for better logging and error tracking
      const storiesWithInsights = await Promise.all(activeStories.map(async (item: any) => {
        const insightsResult = await fetchStoryInsights(item.id, accessToken);
        const timestamp = Math.floor(new Date(item.timestamp).getTime() / 1000);

        const hasError = insightsResult && 'error' in insightsResult;
        const insights = hasError ? null : insightsResult as any;
        const insightError = hasError ? (insightsResult as any).error : null;

        try {
          if (insights) {
            upsertStory.run(
              item.id, igId, timestamp, item.caption || '', item.media_type, item.media_url || '', item.thumbnail_url || '',
              insights.reach, insights.views, insights.replies, insights.shares,
              Math.floor(Date.now() / 1000), 1, null
            );
          } else {
            // If no insights fetched now, still save basic info
            upsertStory.run(
              item.id, igId, timestamp, item.caption || '', item.media_type, item.media_url || '', item.thumbnail_url || '',
              null, null, null, null,
              Math.floor(Date.now() / 1000), 0, insightError
            );
          }
        } catch (dbErr: any) {
          console.error(`[Insights] Database error for story ${item.id}:`, dbErr.message);
        }

        return {
          ...item,
          is_story: true,
          insights: insights ? {
            ...insights,
            total_interactions: (insights.replies || 0) + (insights.shares || 0)
          } : null,
          has_insights: !!insights,
          insight_error: insightError
        };
      }));

      console.log(`[Insights] Stories finais com insights:`, JSON.stringify(storiesWithInsights));

      // 5. Fetch ALL stored stories for this user including historic ones
      const storedStories = db_sqlite.prepare(`
        SELECT * FROM story_insights 
        WHERE ig_id = ?
        ORDER BY timestamp DESC
      `).all(igId) as any[];

      const processedStoredStories = storedStories.map(s => ({
        id: s.id,
        media_type: s.media_type,
        timestamp: new Date(s.timestamp * 1000).toISOString(),
        caption: s.caption,
        media_url: s.media_url,
        thumbnail_url: s.thumbnail_url,
        is_story: true,
        has_insights: s.has_insights === 1,
        insight_error: s.insight_error,
        insights: {
          reach: s.reach,
          views: s.views,
          replies: s.replies,
          shares: s.shares,
          total_interactions: (s.replies || 0) + (s.shares || 0)
        }
      }));

      // Combine processed stories (active ones we just fetched insights for) with historic ones
      // Since processedStories are active, we can prioritize them to avoid duplicates or just rely on the DB fetch which includes active ones too
      // Actually, after upserting, storedStories WILL contain the active ones too.
      // So returning processedStoredStories is sufficient for stories.

      res.json({ posts: [...processedMedia, ...processedStoredStories] });
    } catch (error: any) {
      console.error('Posts Insights Error Full:', error);
      res.status(500).json({ error: error.message || 'Unknown server error' });
    }
  });

  // File Upload Route - stores the file locally on this VPS and serves it
  // over HTTPS from APP_URL. The file is auto-deleted after `expiresAt`
  // (a specific date sent by the frontend) or, if none is given, after
  // DEFAULT_MEDIA_TTL_DAYS (30 days) from the moment of upload.
  app.post('/api/upload', upload.single('file'), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
    }

    const tempFilePath = req.file.path; // saved by multer in tempUploadsDir
    const finalFilename = req.file.filename;
    const finalPath = path.join(publicUploadsDir, finalFilename);

    try {
      // Move from the temp uploads folder into the public, served folder
      fs.renameSync(tempFilePath, finalPath);

      // Work out the expiration timestamp.
      // - "permanent" (e.g. logo uploads): never auto-deleted.
      // - req.body.expiresAt (optional): a date string like "2026-09-14" sent by the frontend.
      // - otherwise: defaults to DEFAULT_MEDIA_TTL_DAYS (30 days) from now.
      let expiresAt: number;
      const isPermanent = req.body && String(req.body.permanent).toLowerCase() === 'true';
      const requestedDate = (req.body && req.body.expiresAt) ? String(req.body.expiresAt).trim() : '';

      if (isPermanent) {
        expiresAt = Date.now() + 100 * 365 * 24 * 60 * 60 * 1000; // effectively never
      } else if (requestedDate) {
        const parsed = new Date(`${requestedDate}T23:59:59`);
        if (!isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) {
          expiresAt = parsed.getTime();
        } else {
          console.warn(`[Upload] Data de expiração inválida ou no passado ("${requestedDate}"), usando padrão de ${DEFAULT_MEDIA_TTL_DAYS} dias.`);
          expiresAt = Date.now() + DEFAULT_MEDIA_TTL_DAYS * 24 * 60 * 60 * 1000;
        }
      } else {
        expiresAt = Date.now() + DEFAULT_MEDIA_TTL_DAYS * 24 * 60 * 60 * 1000;
      }

      scheduleMediaCleanupRow(db_sqlite, finalFilename, expiresAt);

      const host = process.env.APP_URL || 'http://localhost:3000';
      const publicUrl = `${host}/uploads/${finalFilename}`;

      console.log(`[Upload] Sucesso! Arquivo salvo localmente: ${publicUrl} (expira em ${new Date(expiresAt).toLocaleDateString('pt-BR')})`);

      res.json({ url: publicUrl, expiresAt });
    } catch (err: any) {
      console.error('❌ Erro no upload local:', err);
      res.status(500).json({
        error: 'Falha no servidor ao processar upload.',
        details: err.message
      });
      if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
    }
  });

  // URL Ingest Route - Converts external links (Catbox, Litterbox, Dropbox, Drive, etc.) into direct Firebase Storage URLs
  app.post('/api/ingest-url', async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: 'URL é obrigatória.' });

    try {
      console.log(`[Ingest Endpoint] Recebida solicitação para processar URL: ${url}`);
      const directUrl = await ensureDirectMediaUrl(url);
      res.json({ url: directUrl });
    } catch (err: any) {
      console.error(`[Ingest Endpoint] Erro ao processar URL:`, err.message);
      res.status(500).json({ error: 'Falha ao processar link externo.', details: err.message });
    }
  });

  // Serve uploads directory statically
  app.use('/uploads', (req, res, next) => {
    console.log(`[Static] Request for ${req.url} from ${req.ip} - User-Agent: ${req.get('User-Agent')}`);
    next();
  }, express.static(publicUploadsDir));

  // Vite middleware
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Run the expired-media cleanup once at boot, then every hour.
  // This is a lightweight DB query + occasional file delete — it does not
  // impact server load in any meaningful way.
  runMediaCleanup(db_sqlite);
  setInterval(() => runMediaCleanup(db_sqlite), 60 * 60 * 1000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
