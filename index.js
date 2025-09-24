// npm install express cors firebase-admin moment dotenv express-rate-limit
const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');
const moment = require('moment');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

// --- Environment Configuration ---
const PORT = process.env.PORT || 3000;
const isDevelopment = process.env.NODE_ENV !== 'production';
const isProduction = process.env.NODE_ENV === 'production';

console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
console.log(`🚀 Starting server on port ${PORT}`);

// --- Firebase Admin Initialization ---
let serviceAccount;
let db; // Declare db in outer scope

try {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
        console.log('🔥 Using Firebase credentials from environment variable');
        serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
    } else {
        console.log('🔥 Using Firebase credentials from serviceAccountKey.json');
        serviceAccount = require('./serviceAccountKey.json');
    }

    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });
    
    db = admin.firestore(); // Assign to the outer scope variable
    console.log('✅ Firebase initialized successfully');

    // Test Firebase connection
    db.collection('_health').limit(1).get()
        .then(() => console.log('✅ Firebase connection test successful'))
        .catch(err => console.error('❌ Firebase connection test failed:', err.message));

    // Seed a super admin user if configured
    (async () => {
        try {
            const allowDefault = (process.env.NODE_ENV !== 'production');
            const email = process.env.SUPER_ADMIN_EMAIL || (allowDefault ? 'admin@djarum.local' : null);
            const password = process.env.SUPER_ADMIN_PASSWORD || (allowDefault ? 'Jb8$qZ#4vK!gR2sP' : null);
            if (!email || !password) {
                console.warn('⚠️ Super admin seeding skipped. Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD to enable.');
            } else {
                let user;
                try {
                    user = await admin.auth().getUserByEmail(email);
                } catch (e) {
                    if (e.code === 'auth/user-not-found') {
                        user = await admin.auth().createUser({ email, password, displayName: 'Super Admin', emailVerified: true });
                        console.log(`✅ Super admin created: ${email}`);
                    } else {
                        throw e;
                    }
                }
                const current = await admin.auth().getUser(user.uid);
                const claims = current.customClaims || {};
                if (!claims.admin) {
                    await admin.auth().setCustomUserClaims(user.uid, { ...claims, admin: true });
                    console.log('👑 Admin claim set for super admin');
                }
            }
        } catch (seedErr) {
            console.warn('⚠️ Failed to seed super admin:', seedErr.message);
        }
    })();
} catch (error) {
    console.error('❌ Firebase initialization failed:', error.message);
    console.error('💡 Make sure FIREBASE_SERVICE_ACCOUNT_KEY is set correctly or serviceAccountKey.json exists');
    process.exit(1);
}

const app = express();

// --- Rate Limiting ---
// General limiter removed to support high traffic (3000+ users per day)
// const generalLimiter = rateLimit({
//     windowMs: 15 * 60 * 1000,
//     max: 100,
//     message: { error: "Too many requests from this IP, please try again later." },
//     standardHeaders: true,
//     legacyHeaders: false,
// });

const submitLimiter = rateLimit({
    windowMs: 1 * 60 * 1000,
    max: 10,
    message: { error: "Too many score submissions, please try again later." },
});

// --- Middleware ---
// CORS configuration for both development and production
const corsOptions = {
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps or Postman)
        if (!origin) return callback(null, true);
        
        // In development, allow localhost
        if (isDevelopment && (origin.includes('localhost') || origin.includes('127.0.0.1'))) {
            return callback(null, true);
        }
        
        // Allow your specific production domains
        if (origin.includes('api-game.zona-ai.web.id') || origin.includes('admin.zona-ai.my.id') || origin.includes('laiceboost.id')) {
            return callback(null, true);
        }
        
        // In production, allow the same domain and common hosting patterns
        if (isProduction) {
            const allowedDomains = [
                process.env.FRONTEND_URL, // Custom domain if set
                'http://api-game.zona-ai.web.id',
                'https://api-game.zona-ai.web.id',
                'http://admin.zona-ai.my.id',
                'https://admin.zona-ai.my.id',
                'http://laiceboost.id',
                'https://laiceboost.id',
                origin // Allow same origin
            ].filter(Boolean);
            
            if (allowedDomains.some(domain => origin.includes(domain)) || 
                origin.includes('.herokuapp.com') || 
                origin.includes('.railway.app') || 
                origin.includes('.onrender.com') ||
                origin.includes('.vercel.app') ||
                origin.includes('.netlify.app')) {
                return callback(null, true);
            }
        }
        
        callback(null, true); // For now, allow all origins - tighten this in production
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
};

app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Serve static files (HTML, CSS, JS)
app.use(express.static('./', {
    extensions: ['html'],
    index: ['login.html', 'dashboard.html', 'index.html']
}));

// Basic routes for HTML files - Root now serves login page
app.get('/', (req, res) => {
    res.sendFile(__dirname + '/login.html');
});

app.get('/dashboard', (req, res) => {
    res.sendFile(__dirname + '/dashboard.html');
});

app.get('/report', (req, res) => {
    res.sendFile(__dirname + '/report.html');
});

app.get('/docs', (req, res) => {
    res.sendFile(__dirname + '/api-docs.html');
});

// Login page (served statically)
app.get('/login', (req, res) => {
    res.sendFile(__dirname + '/login.html');
});

// --- Authentication Middleware for Admin APIs ---
// Allow CORS preflight without auth
function allowPreflight(req, res, next) {
    if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
    }
    next();
}

async function verifyFirebaseToken(req, res, next) {
    try {
        const authHeader = req.headers['authorization'] || '';
        const match = authHeader.match(/^Bearer\s+(.+)$/i);
        if (!match) return res.status(401).json({ error: 'Missing Authorization Bearer token' });
        const idToken = match[1];
        const decoded = await admin.auth().verifyIdToken(idToken);
        // Minimal logging to help debug claims
        if (decoded && (isDevelopment)) {
            console.log(`Auth OK: uid=${decoded.uid} email=${decoded.email} admin=${decoded.admin === true}`);
        }
        req.user = decoded;
        next();
    } catch (err) {
        console.error('Auth verification failed:', err.message);
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
}

function requireAdmin(req, res, next) {
    const isAdmin = req.user && (req.user.admin === true || (req.user.claims && req.user.claims.admin === true));
    if (!isAdmin) return res.status(403).json({ error: 'Admin privileges required' });
    next();
}

// Apply to all /admin routes
app.use('/admin', allowPreflight, verifyFirebaseToken, requireAdmin);

// Debug endpoint to inspect current admin identity/claims
app.get('/admin/me', (req, res) => {
    const u = req.user || {};
    res.json({
        uid: u.uid || null,
        email: u.email || null,
        admin: u.admin === true || (u.claims && u.claims.admin === true) || false,
        issuedAt: u.iat || null,
        expiresAt: u.exp || null
    });
});

// Removed general rate limiter to support high traffic (3000+ users/day)
// app.use(generalLimiter);

app.use((req, res, next) => {
    if (req.body && typeof req.body === 'object') {
        for (const key in req.body) {
            if (typeof req.body[key] === 'string') {
                req.body[key] = req.body[key].trim();
            }
        }
    }
    next();
});

// --- Helper Functions ---
function getWeekKey(date = new Date()) {
    const mDate = moment(date);
    return `${mDate.isoWeekYear()}-W${String(mDate.isoWeek()).padStart(2, '0')}`;
}

// Get current period ID (can be customized for different period types)
function getCurrentPeriod() {
    // For now, using weekly periods, but can be changed to monthly, etc.
    return getWeekKey();
}

// Get the active campaign period, fallback to weekly period if no active campaign
async function getActiveCampaignPeriod() {
    try {
        const now = new Date();
        // Ambil SEMUA campaign yang belum selesai untuk difilter secara manual
        const campaignsSnapshot = await db.collection('campaigns')
            .where('status', '!=', 'completed')
            .get();

        let activeCampaign = null;

        if (!campaignsSnapshot.empty) {
            for (const doc of campaignsSnapshot.docs) {
                const campaign = doc.data();
                const startDate = campaign.startDate ? campaign.startDate.toDate() : null;
                const endDate = campaign.endDate ? campaign.endDate.toDate() : null;

                // Cek apakah campaign punya tanggal dan aktif saat ini
                if (startDate && endDate && now >= startDate && now <= endDate) {
                    activeCampaign = doc.id;
                    // Jika ditemukan, langsung hentikan pencarian
                    break; 
                }
            }
        }

        if (activeCampaign) {
            console.log(`✅ Ditemukan campaign aktif: ${activeCampaign}`);
            return activeCampaign;
        } else {
            console.log(`ℹ️ Tidak ada campaign aktif. Mode Global/Off-Season.`);
            return null; // Pastikan mengembalikan null jika tidak ada yg aktif
        }
    } catch (error) {
        console.error('Error saat mencari campaign aktif:', error);
        return null;
    }
}

// Check if phone number is banned or won in current period
async function checkPhoneRestrictions(phone, currentPeriod) {
    // Jika tidak ada periode aktif (mode global), tidak ada restriksi pemenang/ban berbasis periode.
    if (!currentPeriod) {
        return { restricted: false };
    }

    const cleanPhone = phone.replace(/\D/g, '');
    
    // Check if phone number has a winner in current period
    const currentWinnerQuery = await db.collection('winners')
        .where('playerPhone', '==', cleanPhone)
        .where('period', '==', currentPeriod)
        .limit(1)
        .get();
    
    if (!currentWinnerQuery.empty) {
        return {
            restricted: true,
            reason: 'ALREADY_WON_CURRENT_PERIOD',
            message: `This phone number has already won in the current period (${currentPeriod}). Please wait for the next period.`
        };
    }
    
    // Check if phone number is banned in current period
    const currentBanQuery = await db.collection('banned-players')
        .where('playerPhone', '==', cleanPhone)
        .where('period', '==', currentPeriod)
        .limit(1)
        .get();
    
    if (!currentBanQuery.empty) {
        return {
            restricted: true,
            reason: 'BANNED_CURRENT_PERIOD',
            message: `This phone number is banned for the current period (${currentPeriod}). Please wait for the next period.`
        };
    }
    
    return { restricted: false };
}

const VALID_PHONE_PREFIXES = ["081", "082", "083", "085", "087", "088", "089"];

function isValidIndonesianPhoneNumber(phone) {
    if (!phone || typeof phone !== 'string') return false;
    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length < 10 || cleanPhone.length > 15) return false;
    if (!cleanPhone.startsWith("08")) return false;
    return VALID_PHONE_PREFIXES.some(prefix => cleanPhone.startsWith(prefix));
}

function sanitizeInput(input) {
    if (typeof input !== 'string') return input;
    return input.trim().replace(/[<>]/g, '');
}

function validateScore(score) {
    return typeof score === 'number' && !isNaN(score) && score >= 0 && score <= 1000000;
}

function validatePlayTime(playTime) {
    return typeof playTime === 'number' && !isNaN(playTime) && playTime >= 0 && playTime <= 3600;
}

function handleFirebaseError(error, res, operation) {
    console.error(`Firebase error during ${operation}:`, error);
    if (error.code === 'permission-denied') return res.status(403).json({ error: "Permission denied." });
    if (error.code === 'not-found') return res.status(404).json({ error: "Requested resource not found." });
    if (error.code === 'already-exists') return res.status(409).json({ error: "Resource already exists." });
    return res.status(500).json({ error: "Internal server error." });
}

// --- Endpoints ---
/**
 * @endpoint GET /health
 * @description Health check endpoint with detailed system status
 */
app.get('/health', async (req, res) => {
    const health = {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV || 'development',
        port: PORT,
        uptime: Math.floor(process.uptime()),
        memory: process.memoryUsage(),
        firebase: 'unknown'
    };

    try {
        // Test Firebase connection
        await db.collection('_health').limit(1).get();
        health.firebase = 'connected';
    } catch (error) {
        health.firebase = 'disconnected';
        health.status = 'degraded';
        health.error = error.message;
    }

    const statusCode = health.status === 'healthy' ? 200 : 503;
    res.status(statusCode).json(health);
});

// Version endpoint to verify API version
app.get('/version', (req, res) => res.status(200).json({ 
    version: '2.1.0', // Updated version
    updated: 'September 7, 2025',
    supportedFields: ['playerName/name', 'playerPhone/phone', 'score', 'playTimeSeconds'],
    message: 'API supports both old and new field formats'
}));

// Test endpoint to verify API is working
app.post('/test-submit', (req, res) => {
    console.log('Test submit received:', req.body);
    res.status(200).json({ message: 'Test endpoint working', receivedData: req.body });
});

/**
 * @endpoint POST /submit-data
 * @description Store player score and game session details.
 * MODIFIED: Now checks for an active campaign and tags the score entry.
 */
app.post('/submit-data', submitLimiter, async (req, res) => {
    try {
        console.log('=== SUBMIT-DATA ENDPOINT HIT ===');
        console.log('Request body:', JSON.stringify(req.body, null, 2));
        console.log('Request headers:', req.headers);
        
        // Support both old (name, phone) and new (playerName, playerPhone) field formats
        // const { name, phone, playerName, playerPhone, score, playTimeSeconds, characterPicked, itemPicked } = req.body;
        const { 
            name, phone, playerName, playerPhone, score, playTimeSeconds, 
            characterPicked, itemPicked,
            utm_source, utm_medium, utm_campaign, utm_term, utm_content // <-- Tambahkan ini
        } = req.body;
        console.log('Received fields:', { name, phone, playerName, playerPhone, score, playTimeSeconds, characterPicked, itemPicked });
        
        // Use new format if available, fallback to old format for backward compatibility
        const finalName = playerName || name;
        const finalPhone = playerPhone || phone;

        console.log('Final processed fields:', { finalName, finalPhone, score, playTimeSeconds });

        // Check for missing fields with detailed error reporting
        const missingFields = [];
        if (!finalPhone) missingFields.push('phone/playerPhone');
        if (score === undefined || score === null) missingFields.push('score');
        if (playTimeSeconds === undefined || playTimeSeconds === null) missingFields.push('playTimeSeconds');
        
        if (missingFields.length > 0) {
            console.log('=== VALIDATION FAILED ===');
            console.log('Missing fields:', missingFields);
            return res.status(400).json({ 
                error: `Missing required fields: ${missingFields.join(', ')}.`,
                receivedFields: { finalName, finalPhone, score, playTimeSeconds },
                originalFields: { name, phone, playerName, playerPhone }
            });
        }
        
        const cleanPhone = finalPhone.replace(/\D/g, '');
        if (!isValidIndonesianPhoneNumber(cleanPhone)) {
            return res.status(400).json({ error: "Invalid Indonesian phone number format or prefix." });
        }
        
        // Check period-based restrictions (winners/banned players)
        const currentPeriod = await getActiveCampaignPeriod();
        console.log(`Using period for submission: ${currentPeriod || 'global/off-season'}`);
        
        const phoneRestriction = await checkPhoneRestrictions(cleanPhone, currentPeriod);
        
        if (phoneRestriction.restricted) {
            return res.status(403).json({ 
                error: phoneRestriction.message,
                code: phoneRestriction.reason,
                period: currentPeriod
            });
        }
        
        if (!validateScore(score) || !validatePlayTime(playTimeSeconds)) {
            return res.status(400).json({ error: "Invalid score or play time values." });
        }

        const playersRef = db.collection('players');
        const playerQueryByPhone = await playersRef.where('phone', '==', cleanPhone).limit(1).get();
        let playerDoc, playerId, isNewPlayer = false;
        let sanitizedName;
        let updatedPlayerBest = false;
        let updatedPeriodBest = false;
        let scoreRecorded = false;

        if (playerQueryByPhone.empty) {
            if (!finalName) return res.status(400).json({ error: "Name is required for new players." });
            sanitizedName = sanitizeInput(finalName);

            // --- ADDED FOR UTM TRACKING ---
            // Create acquisition data object for new players
            const acquisitionData = {
                source: sanitizeInput(utm_source) || null,
                medium: sanitizeInput(utm_medium) || null,
                campaign: sanitizeInput(utm_campaign) || null,
                term: sanitizeInput(utm_term) || null,
                content: sanitizeInput(utm_content) || null,
                firstSeenAt: admin.firestore.FieldValue.serverTimestamp()
            };

            const newPlayer = {
                name: sanitizedName,
                normalizedName: sanitizedName.toLowerCase(),
                phone: cleanPhone,
                bestOverallScore: score,
                totalPlayTimeSeconds: playTimeSeconds,
                gameplayCount: 1,
                characterPicks: characterPicked ? { [sanitizeInput(characterPicked)]: 1 } : {},
                itemPicks: itemPicked ? { [sanitizeInput(itemPicked)]: 1 } : {},
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
                currentPeriod: currentPeriod,
                periodScores: {},
                acquisition: acquisitionData // Store acquisition data for new players
            };
            if(currentPeriod) {
                newPlayer.periodScores[currentPeriod] = {
                    bestScore: score,
                    playTime: playTimeSeconds,
                    gameCount: 1,
                    firstPlayedAt: admin.firestore.FieldValue.serverTimestamp()
                }
            }
            playerDoc = await playersRef.add(newPlayer);
            playerId = playerDoc.id;
            isNewPlayer = true;
        } else {
            playerDoc = playerQueryByPhone.docs[0];
            playerId = playerDoc.id;
            const currentPlayerData = playerDoc.data();

            const previousOverallBest = Number(currentPlayerData.bestOverallScore || 0);
            
            updatedPlayerBest = score > previousOverallBest;
            
            const updates = {
                totalPlayTimeSeconds: admin.firestore.FieldValue.increment(playTimeSeconds),
                gameplayCount: admin.firestore.FieldValue.increment(1),
                lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
                currentPeriod: currentPeriod
            };

            if (updatedPlayerBest) {
                updates.bestOverallScore = score;
            }

            // --- ADDED FOR UTM TRACKING ---
            // Only store acquisition data if it doesn't already exist
            // This ensures we only track the *first* source for each player
            if (!currentPlayerData.acquisition || Object.keys(currentPlayerData.acquisition).length === 0) {
                updates['acquisition.source'] = sanitizeInput(utm_source) || null;
                updates['acquisition.medium'] = sanitizeInput(utm_medium) || null;
                updates['acquisition.campaign'] = sanitizeInput(utm_campaign) || null;
                updates['acquisition.term'] = sanitizeInput(utm_term) || null;
                updates['acquisition.content'] = sanitizeInput(utm_content) || null;
                updates['acquisition.firstSeenAt'] = admin.firestore.FieldValue.serverTimestamp();
            }

            if(currentPeriod) {
                const periodPath = `periodScores.${currentPeriod}`;
                const currentPeriodData = currentPlayerData.periodScores?.[currentPeriod];
                const previousPeriodBest = Number(currentPeriodData?.bestScore || 0);
                const isNewPeriodEntry = !currentPeriodData;
                updatedPeriodBest = isNewPeriodEntry || (score > previousPeriodBest);

                if (isNewPeriodEntry) {
                    updates[periodPath] = {
                        bestScore: score,
                        playTime: playTimeSeconds,
                        gameCount: 1,
                        firstPlayedAt: admin.firestore.FieldValue.serverTimestamp()
                    };
                } else {
                    if (updatedPeriodBest) {
                        updates[`${periodPath}.bestScore`] = score;
                    }
                    updates[`${periodPath}.playTime`] = admin.firestore.FieldValue.increment(playTimeSeconds);
                    updates[`${periodPath}.gameCount`] = admin.firestore.FieldValue.increment(1);
                }
            }

            if (finalName && (!currentPlayerData.name || currentPlayerData.name.trim() === '')) {
                updates.name = sanitizeInput(finalName);
                updates.normalizedName = sanitizeInput(finalName).toLowerCase();
                console.log(`Updating missing name for player ${playerId}: '${updates.name}'`);
            }

            if (characterPicked) updates[`characterPicks.${sanitizeInput(characterPicked)}`] = admin.firestore.FieldValue.increment(1);
            if (itemPicked) updates[`itemPicks.${sanitizeInput(itemPicked)}`] = admin.firestore.FieldValue.increment(1);
            await playerDoc.ref.update(updates);
        }

        const playerData = isNewPlayer ? { name: sanitizedName } : (await playerDoc.ref.get()).data();
        
        let playerNameForScore = playerData.name;
        if (!playerNameForScore || playerNameForScore.trim() === '') {
            playerNameForScore = finalName || 'Unknown Player';
            console.log(`Using fallback name for score: '${playerNameForScore}' for player ${playerId}`);
        }
        
        if (isNewPlayer || updatedPlayerBest || updatedPeriodBest) {
            await db.collection('scores').add({
                playerId,
                playerName: playerNameForScore,
                playerPhone: cleanPhone,
                score,
                playTimeSeconds,
                characterPicked: characterPicked ? sanitizeInput(characterPicked) : null,
                itemPicked: itemPicked ? sanitizeInput(itemPicked) : null,
                timestamp: admin.firestore.FieldValue.serverTimestamp(),
                weekKey: getWeekKey(),
                period: currentPeriod, // This will be null if off-season
                campaignId: currentPeriod, // This will be null if off-season
                // --- ADDED FOR UTM TRACKING ---
                // Store UTM data with each score for session-level tracking
                acquisition: {
                    source: sanitizeInput(utm_source) || null,
                    medium: sanitizeInput(utm_medium) || null,
                    campaign: sanitizeInput(utm_campaign) || null,
                    term: sanitizeInput(utm_term) || null,
                    content: sanitizeInput(utm_content) || null
                }
            });
            scoreRecorded = true;
        }

        return res.status(200).json({
            message: scoreRecorded ? "Score recorded and bests updated if higher." : "No record created: score is not higher than existing bests.",
            playerId,
            updatedOverallBest: updatedPlayerBest || isNewPlayer,
            updatedPeriodBest: updatedPeriodBest || isNewPlayer,
            scoreRecorded,
            activeCampaignId: currentPeriod,
        });

    } catch (error) {
        console.error("Error submitting data:", error);
        return handleFirebaseError(error, res, "score submission");
    }
});

// (Sisa kode dari /check-phone sampai sebelum /periods tetap sama)
// ...
// ... (Kode dari /check-phone hingga /campaigns tidak perlu diubah)
// ...

/**
 * @endpoint GET /check-phone/:phone
 * @description Check if a phone number is registered (simple yes/no)
 */
app.get('/check-phone/:phone', async (req, res) => {
    try {
        const { phone } = req.params;
        
        if (!phone) {
            return res.status(400).json({ 
                error: "Phone number is required.",
                code: "MISSING_PHONE"
            });
        }
        
        const cleanPhone = phone.replace(/\D/g, '');
        if (!isValidIndonesianPhoneNumber(cleanPhone)) {
            return res.status(400).json({ 
                error: "Invalid Indonesian phone number format or prefix.",
                code: "INVALID_PHONE"
            });
        }
        
        const playerQuery = await db.collection('players').where('phone', '==', cleanPhone).limit(1).get();
        
        let isBanned = false;
        if (!playerQuery.empty) {
            const playerId = playerQuery.docs[0].id;
            const bannedQuery = await db.collection('banned-players').where('playerId', '==', playerId).limit(1).get();
            isBanned = !bannedQuery.empty;
        }
        
        res.status(200).json({
            exists: !playerQuery.empty,
            phone: cleanPhone,
            banned: isBanned
        });
        
    } catch (error) {
        console.error("Error checking phone:", error);
        return handleFirebaseError(error, res, "phone check");
    }
});

// Global leaderboard cache to reduce Firebase quota usage
let globalLeaderboardCache = {
    data: null,
    lastUpdated: null,
    cacheValidMinutes: 5 // Cache for 5 minutes
};

function isGlobalLeaderboardCacheValid() {
    if (!globalLeaderboardCache.data || !globalLeaderboardCache.lastUpdated) {
        return false;
    }
    
    const now = new Date();
    const cacheAge = (now - globalLeaderboardCache.lastUpdated) / 1000 / 60; // in minutes
    return cacheAge < globalLeaderboardCache.cacheValidMinutes;
}

function updateGlobalLeaderboardCache(data) {
    globalLeaderboardCache.data = data;
    globalLeaderboardCache.lastUpdated = new Date();
}

/**
 * @endpoint GET /leaderboard
 * @description Get top N players, overall or for a specific week, with optional player context.
 * Query params: 
 * - limit (default 10, max 100)
 * - week (e.g., "2023-W42") 
 * - offset (default 0)
 * - playerId (optional): Show context around this player
 * - contextMode (optional): "smart" for intelligent positioning
 */
app.get('/leaderboard', async (req, res) => {
    try {
        // Logika leaderboard ini sudah bisa menangani permintaan "global"
        // dengan tidak menyertakan parameter `week`.
        // Jadi, tidak ada perubahan yang dibutuhkan di sini.
        const playersSnapshot = await db.collection('players')
            .orderBy('bestOverallScore', 'desc')
            .limit(parseInt(req.query.limit) || 100)
            .offset(parseInt(req.query.offset) || 0)
            .get();

        const leaderboard = playersSnapshot.docs.map(doc => {
            const data = doc.data();
            return {
                playerId: doc.id,
                name: data.name,
                score: data.bestOverallScore || 0,
            };
        });

        res.status(200).json({
            leaderboard: leaderboard,
            source: 'generated-from-players-collection' // Sumber data
        });
    } catch (error) {
        console.error("Error fetching leaderboard:", error);
        return handleFirebaseError(error, res, "leaderboard fetch");
    }
});


/**
 * @endpoint GET /weekly-report
 * @description Get top 10 players for a specific week.
 * Defaults to the *previous* full week if no week is specified.
 * Generates and caches the report if not already available.
 * Query params:
 * week (string, optional, e.g., "2023-W42"): Target week.
 */
app.get('/weekly-report', async (req, res) => {
    try {
        let targetWeekKey = req.query.week;
        if (!targetWeekKey) {
            // Default to the *previous* completed week
            const previousWeekDate = moment().subtract(1, 'weeks').toDate();
            targetWeekKey = getWeekKey(previousWeekDate);
        }

        const weeklyBoardDocRef = db.collection('weeklyLeaderboards').doc(targetWeekKey);
        const weeklyBoardDoc = await weeklyBoardDocRef.get();

        if (weeklyBoardDoc.exists) {
            // You might add a freshness check here if needed, e.g., regenerate if older than X hours
            // For now, if it exists, serve it.
            console.log(`Serving weekly report for ${targetWeekKey} from cache.`);
            return res.status(200).json({
                week: targetWeekKey,
                report: weeklyBoardDoc.data().topPlayers.slice(0, 10), // Ensure only top 10
                source: 'cache',
                generatedAt: weeklyBoardDoc.data().generatedAt.toDate()
            });
        }

        console.log(`Generating weekly report for ${targetWeekKey} on demand.`);
        const scoresSnapshot = await db.collection('scores')
            .where('weekKey', '==', targetWeekKey)
            // No need to orderBy score here, aggregation will handle it
            .get();

        if (scoresSnapshot.empty) {
            // No scores for this week, cache an empty report
            await weeklyBoardDocRef.set({
                topPlayers: [],
                generatedAt: admin.firestore.FieldValue.serverTimestamp(),
                weekKey: targetWeekKey
            });
            return res.status(200).json({ week: targetWeekKey, report: [], source: 'generated-empty' });
        }

        const weeklyPlayerScores = {}; // { playerId: { name, score, playerId } }
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const currentScore = Number(data.score);
            if (isNaN(currentScore)) return; // Skip non-numeric scores

            if (!weeklyPlayerScores[data.playerId] || currentScore > Number(weeklyPlayerScores[data.playerId].score)) {
                weeklyPlayerScores[data.playerId] = {
                    name: data.playerName, // Using playerName from the score entry
                    score: currentScore,
                    playerId: data.playerId
                };
            }
        });

        const topPlayers = Object.values(weeklyPlayerScores)
            .sort((a, b) => Number(b.score) - Number(a.score)) // Sort by score descending
            .slice(0, 10); // Take only the top 10 for the report

        // Cache the generated top 10 report
        await weeklyBoardDocRef.set({
            topPlayers, // Store only the top 10
            generatedAt: admin.firestore.FieldValue.serverTimestamp(),
            weekKey: targetWeekKey
        });

        res.status(200).json({
            week: targetWeekKey,
            report: topPlayers,
            source: 'generated',
            generatedAt: new Date() // current time as generatedAt
        });

    } catch (error)
    {
        console.error(`Error fetching/generating weekly report for week '${req.query.week || 'previous'}':`, error);
        res.status(500).json({ error: "Internal server error while processing weekly report." });
    }
});


/**
 * @endpoint GET /game-summary
 * @description Provides overall game statistics including return player metrics.
 */
app.get('/game-summary', async (req, res) => {
    try {
        const playersSnapshot = await db.collection('players').get();
        let totalPlayTimeOverallSeconds = 0;
        let totalGameplayCount = 0;
        let returningPlayersCount = 0;
        let totalReturnSessions = 0;
        const allCharacterPicks = {};
        const allItemPicks = {};
        let mostGameplayPlayer = { name: "N/A", count: 0, playerId: null };
        let mostTimePlayedPlayer = { name: "N/A", totalPlayTimeSeconds: 0, playerId: null };


        playersSnapshot.forEach(doc => {
            const data = doc.data();
            const playerPlayTime = data.totalPlayTimeSeconds || 0;
            const playerGameplayCount = data.gameplayCount || 0;

            totalPlayTimeOverallSeconds += playerPlayTime;
            totalGameplayCount += playerGameplayCount;
            
            // Count returning players (played more than once)
            if (playerGameplayCount > 1) {
                returningPlayersCount++;
                totalReturnSessions += (playerGameplayCount - 1); // Subtract 1 for the initial play
            }

            if (playerGameplayCount > mostGameplayPlayer.count) {
                mostGameplayPlayer = { name: data.name, count: playerGameplayCount, playerId: doc.id };
            }
            if (playerPlayTime > mostTimePlayedPlayer.totalPlayTimeSeconds) {
                mostTimePlayedPlayer = { name: data.name, totalPlayTimeSeconds: playerPlayTime, playerId: doc.id };
            }

            if (data.characterPicks) {
                for (const char in data.characterPicks) {
                    allCharacterPicks[char] = (allCharacterPicks[char] || 0) + data.characterPicks[char];
                }
            }
            if (data.itemPicks) {
                for (const item in data.itemPicks) {
                    allItemPicks[item] = (allItemPicks[item] || 0) + data.itemPicks[item];
                }
            }
        });

        const findMostPicked = (picksMap) => {
            if (Object.keys(picksMap).length === 0) return { item: "N/A", count: 0 };
            let mostPicked = { item: null, count: -1 };
            for (const item in picksMap) {
                if (picksMap[item] > mostPicked.count) {
                    mostPicked = { item, count: picksMap[item] };
                }
            }
            return mostPicked;
        };

        const newPlayersCount = playersSnapshot.size - returningPlayersCount;
        const returnRate = playersSnapshot.size > 0 ? ((returningPlayersCount / playersSnapshot.size) * 100).toFixed(2) : 0;

        res.status(200).json({
            totalUniquePlayers: playersSnapshot.size,
            newPlayers: newPlayersCount,
            returningPlayers: returningPlayersCount,
            returnRate: `${returnRate}%`,
            totalReturnSessions: totalReturnSessions,
            totalGameplaySessions: totalGameplayCount,
            totalPlayTimeHours: (totalPlayTimeOverallSeconds / 3600).toFixed(2),
            averagePlayTimePerSessionSeconds: totalGameplayCount > 0 ? (totalPlayTimeOverallSeconds / totalGameplayCount).toFixed(2) : 0,
            averageSessionsPerPlayer: playersSnapshot.size > 0 ? (totalGameplayCount / playersSnapshot.size).toFixed(2) : 0,
            playerWithMostGameplay: mostGameplayPlayer,
            playerWithMostTotalPlayTime: mostTimePlayedPlayer,
            mostPickedCharacter: findMostPicked(allCharacterPicks),
            mostPickedItem: findMostPicked(allItemPicks),
        });

    } catch (error) {
        console.error("Error fetching game summary:", error);
        return handleFirebaseError(error, res, "game summary");
    }
});

/**
 * @endpoint GET /player-rank/:playerId
 * @description Get the overall rank of a specific player based on their bestOverallScore.
 */
app.get('/player-rank/:playerId', async (req, res) => {
    try {
        const playerId = req.params.playerId;
        if (!playerId) {
            return res.status(400).json({ error: "Player ID is required." });
        }

        const playerDocRef = db.collection('players').doc(playerId);
        const playerDoc = await playerDocRef.get();

        if (!playerDoc.exists) {
            // Maybe the player was just created and the read hasn't caught up?
            // Or maybe the score submission failed but the client thinks it succeeded?
            // Or maybe it's just not found.
             console.warn(`Player rank requested for non-existent ID: ${playerId}`);
             // Depending on desired behavior, you could try fetching again after a short delay,
             // but for simplicity, let's return not found.
             return res.status(404).json({ error: "Player not found. Cannot determine rank." });
        }

        const playerData = playerDoc.data();
        const playerScore = playerData.bestOverallScore || 0;

        // Use Firestore's aggregation to count players with a higher score.
        // Note: Requires firebase-admin v5.11.0+ for .count()
        const higherRankedQuery = db.collection('players')
                                        .where('bestOverallScore', '>', playerScore);

        const snapshot = await higherRankedQuery.count().get();
        const countHigher = snapshot.data().count;

        const rank = countHigher + 1; // Rank is 1 + (number of people with higher score)

        res.status(200).json({
            playerId: playerId,
            name: playerData.name, // Include name for convenience
            bestScore: playerScore,
            rank: rank
        });

    } catch (error) {
        console.error(`Error fetching player rank for ID ${req.params.playerId}:`, error);
        // Check for specific errors like permission denied if rules are incorrect
        res.status(500).json({ error: "Internal server error while fetching player rank." });
    }
});

/**
 * @endpoint POST /player-data
 * @description Get player data by phone number for returning player login
 */
app.post('/player-data', async (req, res) => {
    try {
        // Try to get playerPhone from body first, then from headers as fallback
        let playerPhone;
        
        if (req.body && typeof req.body === 'object' && req.body.playerPhone) {
            playerPhone = req.body.playerPhone;
        } else if (req.headers.playerphone) {
            // Fallback: get from headers if sent incorrectly as header
            playerPhone = req.headers.playerphone;
            console.log('⚠️ Warning: playerPhone received as header instead of JSON body');
        }
        
        if (!playerPhone) {
            return res.status(400).json({ 
                error: "Player phone number is required. Send as JSON body: {\"playerPhone\": \"123456789\"}",
                hint: "Make sure Content-Type is application/json"
            });
        }

        // Clean the phone number
        const cleanPhone = sanitizeInput(playerPhone.replace(/\D/g, ''));
        
        // Find player by phone number
        const playersQuery = await db.collection('players')
            .where('phone', '==', cleanPhone)
            .limit(1)
            .get();

        if (playersQuery.empty) {
            return res.status(404).json({ error: "Player not found with this phone number." });
        }

        const playerDoc = playersQuery.docs[0];
        const playerData = playerDoc.data();
        const playerId = playerDoc.id;

        // Get all scores for this player and find the highest one manually
        const scoresQuery = await db.collection('scores')
            .where('playerId', '==', playerId)
            .get();

        let highestScore = playerData.bestOverallScore || 0;
        
        // If we found scores, find the highest one manually
        if (!scoresQuery.empty) {
            scoresQuery.docs.forEach(doc => {
                const scoreData = doc.data();
                const score = scoreData.score || 0;
                if (score > highestScore) {
                    highestScore = score;
                }
            });
        }

        // Get most picked character
        let mostPickedCharacter = '';
        if (playerData.characterPicks) {
            const characterPicks = playerData.characterPicks;
            let maxPicks = 0;
            for (const [character, picks] of Object.entries(characterPicks)) {
                if (picks > maxPicks) {
                    maxPicks = picks;
                    mostPickedCharacter = character;
                }
            }
        }

        res.status(200).json({
            playerId: playerId,
            playerName: playerData.name,
            playerPhone: playerData.phone,
            highestScore: highestScore,
            characterPicked: mostPickedCharacter,
            totalGamesPlayed: playerData.totalGamesPlayed || 0
        });

    } catch (error) {
        console.error('Error fetching player data:', error);
        res.status(500).json({ error: "Internal server error while fetching player data." });
    }
});

// --- Additional Helper Functions ---

/**
 * @endpoint GET /highest-score
 * @description Get the highest score globally across all periods and campaigns
 */
app.get('/highest-score', async (req, res) => {
    try {
        console.log('Fetching global highest score...');
        
        const scoresSnapshot = await db.collection('scores')
            .orderBy('score', 'desc')
            .limit(1)
            .get();
        
        if (scoresSnapshot.empty) {
            return res.status(404).json({
                error: 'No scores found',
                code: 'NO_SCORES'
            });
        }
        
        const highestScoreDoc = scoresSnapshot.docs[0];
        const scoreData = highestScoreDoc.data();
        
        res.status(200).json({
            highestScore: {
                score: scoreData.score,
                playerName: scoreData.playerName,
                playerId: scoreData.playerId,
                playerPhone: scoreData.playerPhone,
                campaignId: scoreData.campaignId || 'No Campaign',
                period: scoreData.period || scoreData.weekKey || 'Unknown',
                timestamp: scoreData.timestamp,
                playTimeSeconds: scoreData.playTimeSeconds
            },
            source: 'global-all-time'
        });
        
    } catch (error) {
        console.error('Error fetching highest score:', error);
        return handleFirebaseError(error, res, "highest score fetch");
    }
});

/**
 * @endpoint GET /highest-score/period/:period
 * @description Get the highest score for a specific period/campaign
 */
app.get('/highest-score/period/:period', async (req, res) => {
    try {
        const { period } = req.params;
        console.log(`Fetching highest score for period: ${period}`);
        
        let query = db.collection('scores');
        
        // Handle different period types
        if (period.includes('period-')) {
            // Campaign period
            query = query.where('campaignId', '==', period);
        } else if (period.match(/^\d{4}-W\d{2}$/)) {
            // Weekly period (e.g., "2025-W31")
            query = query.where('weekKey', '==', period);
        } else {
            // Generic period
            query = query.where('period', '==', period);
        }
        
        // Get all scores for the period without orderBy to avoid composite index requirement
        const scoresSnapshot = await query.get();
        
        if (scoresSnapshot.empty) {
            return res.status(404).json({
                error: `No scores found for period: ${period}`,
                code: 'NO_SCORES_FOR_PERIOD',
                period: period
            });
        }
        
        // Find the highest score manually
        let highestScore = 0;
        let highestScoreData = null;
        
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const score = Number(data.score);
            if (score > highestScore) {
                highestScore = score;
                highestScoreData = data;
            }
        });
        
        res.status(200).json({
            period: period,
            highestScore: {
                score: highestScore,
                playerName: highestScoreData.playerName,
                playerId: highestScoreData.playerId,
                playerPhone: highestScoreData.playerPhone,
                campaignId: highestScoreData.campaignId || 'No Campaign',
                timestamp: highestScoreData.timestamp,
                playTimeSeconds: highestScoreData.playTimeSeconds
            },
            source: `period-${period}`
        });
        
    } catch (error) {
        console.error(`Error fetching highest score for period ${req.params.period}:`, error);
        return handleFirebaseError(error, res, "period highest score fetch");
    }
});

/**
 * @endpoint GET /highest-scores/all-periods
 * @description Get the highest score from each period/campaign
 */
app.get('/highest-scores/all-periods', async (req, res) => {
    try {
        console.log('Fetching highest scores from all periods...');
        
        // Get all scores and group by period/campaign
        const scoresSnapshot = await db.collection('scores').get();
        
        if (scoresSnapshot.empty) {
            return res.status(404).json({
                error: 'No scores found',
                code: 'NO_SCORES'
            });
        }
        
        const periodHighScores = {};
        
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const score = Number(data.score);
            
            // Determine period identifier
            let periodId = data.campaignId || data.period || data.weekKey || 'unknown';
            
            // Keep only the highest score for each period
            if (!periodHighScores[periodId] || score > periodHighScores[periodId].score) {
                periodHighScores[periodId] = {
                    period: periodId,
                    score: score,
                    playerName: data.playerName,
                    playerId: data.playerId,
                    playerPhone: data.playerPhone,
                    campaignId: data.campaignId || 'No Campaign',
                    timestamp: data.timestamp,
                    playTimeSeconds: data.playTimeSeconds
                };
            }
        });
        
        // Convert to array and sort by score descending
        const highestScores = Object.values(periodHighScores)
            .sort((a, b) => b.score - a.score);
        
        res.status(200).json({
            highestScores: highestScores,
            totalPeriods: highestScores.length,
            globalHighest: highestScores[0] || null,
            source: 'all-periods-highest'
        });
        
    } catch (error) {
        console.error('Error fetching highest scores from all periods:', error);
        return handleFirebaseError(error, res, "all periods highest scores fetch");
    }
});

/**
 * @endpoint GET /player-highest-score/:playerId
 * @description Get the highest score for a specific player across all periods
 */
app.get('/player-highest-score/:playerId', async (req, res) => {
    try {
        const { playerId } = req.params;
        console.log(`Fetching highest score for player: ${playerId}`);
        
        // Get all scores for this player without orderBy to avoid composite index requirement
        const scoresSnapshot = await db.collection('scores')
            .where('playerId', '==', playerId)
            .get();
        
        if (scoresSnapshot.empty) {
            return res.status(404).json({
                error: `No scores found for player: ${playerId}`,
                code: 'PLAYER_NO_SCORES',
                playerId: playerId
            });
        }
        
        // Find the highest score manually
        let highestScore = 0;
        let highestScoreData = null;
        
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const score = Number(data.score);
            if (score > highestScore) {
                highestScore = score;
                highestScoreData = data;
            }
        });
        
        // Get player's overall rank by comparing with other players' best scores
        // This is a simplified approach that doesn't require complex queries
        let globalRank = 'Calculating...';
        let totalPlayers = 0;
        
        try {
            // Get all scores to calculate rank (limit to avoid quota issues)
            const allScoresSnapshot = await db.collection('scores')
                .orderBy('score', 'desc')
                .limit(500) // Limit to reduce quota usage
                .get();
            
            const playerTopScores = {};
            
            allScoresSnapshot.forEach(doc => {
                const data = doc.data();
                const score = Number(data.score);
                
                // Track best score per player for ranking
                if (!playerTopScores[data.playerId] || score > playerTopScores[data.playerId]) {
                    playerTopScores[data.playerId] = score;
                }
            });
            
            // Find player's rank among all players' best scores
            const sortedPlayerScores = Object.entries(playerTopScores)
                .map(([id, score]) => ({ playerId: id, score }))
                .sort((a, b) => b.score - a.score);
            
            const playerRankIndex = sortedPlayerScores.findIndex(p => p.playerId === playerId);
            globalRank = playerRankIndex !== -1 ? playerRankIndex + 1 : 'Unranked';
            totalPlayers = sortedPlayerScores.length;
            
        } catch (rankError) {
            console.warn('Could not calculate global rank:', rankError.message);
            globalRank = 'Unable to calculate';
        }
        
        res.status(200).json({
            playerId: playerId,
            playerName: highestScoreData.playerName,
            highestScore: {
                score: highestScore,
                campaignId: highestScoreData.campaignId || 'No Campaign',
                period: highestScoreData.period || highestScoreData.weekKey || 'Unknown',
                timestamp: highestScoreData.timestamp,
                playTimeSeconds: highestScoreData.playTimeSeconds
            },
            globalRank: globalRank,
            totalPlayers: totalPlayers,
            source: `player-${playerId}-highest`
        });
        
    } catch (error) {
        console.error(`Error fetching highest score for player ${req.params.playerId}:`, error);
        return handleFirebaseError(error, res, "player highest score fetch");
    }
});


/**
 * @endpoint GET /current-week
 * @description Returns the current ISO week key (YYYY-Www) and the previous week key.
 */
app.get('/current-week', (req, res) => {
    try {
        const now = new Date();
        const currentWeekKey = getWeekKey(now);

        // Calculate previous week key
        const previousWeekDate = moment(now).subtract(1, 'weeks').toDate();
        const previousWeekKey = getWeekKey(previousWeekDate);

        res.status(200).json({
            currentWeekKey: currentWeekKey, // e.g., "2023-W46"
            previousWeekKey: previousWeekKey, // e.g., "2023-W45"
            note: "Weeks calculated using ISO 8601 standard (Monday start, Week 1 contains first Thursday).",
            requestTimestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error("Error getting current week:", error);
        res.status(500).json({ error: "Internal server error calculating week keys." });
    }
});

/**
 * @endpoint POST /leaderboard-by-date
 * @description Get a leaderboard for an arbitrary date range.
 * Body: { "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD" }
 */
app.post('/leaderboard-by-date', async (req, res) => {
    try {
        const { startDate, endDate } = req.body;

        if (!startDate || !endDate) {
            return res.status(400).json({ error: "startDate and endDate are required." });
        }

        const startDateObj = new Date(startDate);
        const endDateObj = new Date(`${endDate}T23:59:59.999Z`);

        const scoresSnapshot = await db.collection('scores')
            .where('timestamp', '>=', startDateObj)
            .where('timestamp', '<=', endDateObj)
            .get();

        if (scoresSnapshot.empty) {
            return res.status(200).json([]);
        }

        const playerScores = {}; // This will now hold more info
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const currentScore = Number(data.score);
            if (isNaN(currentScore)) return;

            // If we haven't seen this player yet in our aggregation
            if (!playerScores[data.playerId]) {
                playerScores[data.playerId] = {
                    name: data.playerName,
                    phone: data.playerPhone || 'N/A',
                    score: 0, // Will be updated below
                    playCount: 0, // Initialize play count
                    playerId: data.playerId,
                };
            }

            // Update with the highest score seen so far
            if (currentScore > playerScores[data.playerId].score) {
                playerScores[data.playerId].score = currentScore;
            }

            // Increment the play count for every score entry we find
            playerScores[data.playerId].playCount++;
        });

        const sortedLeaderboard = Object.values(playerScores)
            .sort((a, b) => b.score - a.score);

        res.status(200).json(sortedLeaderboard);

    } catch (error) {
        console.error("Error fetching leaderboard by date:", error);
        res.status(500).json({ error: "Internal server error." });
    }
});

/**
 * @endpoint POST /track-ad-click
 * @description Receives an ad click event from the game client.
 * Body: { "adId": "video_name_or_identifier" }
 */
app.post('/track-ad-click', async (req, res) => {
    try {
        const { adId } = req.body;
        if (!adId) {
            return res.status(400).json({ error: "adId is required." });
        }

        // Create a new collection 'adClicks' to store these events
        await db.collection('adClicks').add({
            adId: adId,
            timestamp: admin.firestore.FieldValue.serverTimestamp()
        });

        res.status(201).json({ message: "Ad click tracked successfully." });

    } catch (error) {
        console.error("Error tracking ad click:", error);
        res.status(500).json({ error: "Internal server error." });
    }
});

/**
 * @endpoint GET /player-activity-report
 * @description Get detailed player activity and return statistics
 */
app.get('/player-activity-report', async (req, res) => {
    try {
        const playersSnapshot = await db.collection('players').get();
        
        let newPlayers = 0;
        let returningPlayers = 0;
        let totalReturnSessions = 0;
        const activityBreakdown = {
            playOnce: 0,
            playTwice: 0,
            playMultiple: 0,
            playFrequent: 0 // 10+ times
        };
        
        const topReturningPlayers = [];
        
        playersSnapshot.forEach(doc => {
            const data = doc.data();
            const gameplayCount = data.gameplayCount || 0;
            
            if (gameplayCount === 1) {
                newPlayers++;
                activityBreakdown.playOnce++;
            } else if (gameplayCount === 2) {
                returningPlayers++;
                totalReturnSessions += (gameplayCount - 1);
                activityBreakdown.playTwice++;
            } else if (gameplayCount >= 3 && gameplayCount <= 9) {
                returningPlayers++;
                totalReturnSessions += (gameplayCount - 1);
                activityBreakdown.playMultiple++;
            } else if (gameplayCount >= 10) {
                returningPlayers++;
                totalReturnSessions += (gameplayCount - 1);
                activityBreakdown.playFrequent++;
            }
            
            // Collect top returning players
            if (gameplayCount > 1) {
                topReturningPlayers.push({
                    name: data.name,
                    phone: data.phone,
                    gameplayCount: gameplayCount,
                    totalPlayTime: data.totalPlayTimeSeconds || 0,
                    bestScore: data.bestOverallScore || 0,
                    playerId: doc.id
                });
            }
        });
        
        // Sort top returning players by gameplay count
        topReturningPlayers.sort((a, b) => b.gameplayCount - a.gameplayCount);
        
        const totalPlayers = playersSnapshot.size;
        const returnRate = totalPlayers > 0 ? ((returningPlayers / totalPlayers) * 100).toFixed(2) : 0;
        
        res.status(200).json({
            summary: {
                totalPlayers: totalPlayers,
                newPlayers: newPlayers,
                returningPlayers: returningPlayers,
                totalReturnSessions: totalReturnSessions,
                returnRate: `${returnRate}%`,
                averageSessionsPerReturningPlayer: returningPlayers > 0 ? (totalReturnSessions / returningPlayers).toFixed(2) : 0
            },
            activityBreakdown: {
                playedOnce: activityBreakdown.playOnce,
                playedTwice: activityBreakdown.playTwice,
                playedMultiple: activityBreakdown.playMultiple,
                playedFrequently: activityBreakdown.playFrequent
            },
            topReturningPlayers: topReturningPlayers.slice(0, 10), // Top 10 most active players
            generatedAt: new Date().toISOString()
        });
        
    } catch (error) {
        console.error("Error fetching player activity report:", error);
        return handleFirebaseError(error, res, "player activity report");
    }
});

/**
 * @endpoint GET /ad-report
 * @description Aggregates and returns the total clicks for each ad.
 */
app.get('/ad-report', async (req, res) => {
    try {
        const adClicksSnapshot = await db.collection('adClicks').get();
        
        const adCounts = {};
        adClicksSnapshot.forEach(doc => {
            const adId = doc.data().adId;
            if (adId) {
                adCounts[adId] = (adCounts[adId] || 0) + 1;
            }
        });
        
        // Convert the map to an array of objects for easier use in charts
        const report = Object.keys(adCounts).map(adId => ({
            adId: adId,
            clicks: adCounts[adId]
        })).sort((a, b) => b.clicks - a.clicks); // Sort by most clicked

        res.status(200).json(report);

    } catch (error) {
        console.error("Error fetching ad report:", error);
        res.status(500).json({ error: "Internal server error." });
    }
});

/**
 * @endpoint GET /campaigns
 * @description Get all campaigns for Unity client (returns campaign names and period mapping)
 */
app.get('/campaigns', async (req, res) => {
    try {
        console.log('Unity client requesting campaigns list...');
        
        const campaignsSnapshot = await db.collection('campaigns')
            .orderBy('name')
            .get();
        
        if (campaignsSnapshot.empty) {
            return res.status(200).json({
                campaigns: [],
                totalCampaigns: 0
            });
        }
        
        const campaigns = [];
        
        campaignsSnapshot.forEach(doc => {
            const data = doc.data();
            campaigns.push({
                periodId: doc.id, // e.g., "period-1", "period-2", etc.
                name: data.name || `Campaign ${doc.id}`,
                description: data.description || `Campaign ${data.name || doc.id}`,
                status: data.status || 'pending',
                startDate: data.startDate ? data.startDate.toDate().toISOString() : null,
                endDate: data.endDate ? data.endDate.toDate().toISOString() : null
            });
        });
        
        console.log(`Returning ${campaigns.length} campaigns to Unity client`);
        
        res.status(200).json({
            campaigns: campaigns,
            totalCampaigns: campaigns.length
        });
        
    } catch (error) {
        console.error("Error fetching campaigns for Unity:", error);
        return handleFirebaseError(error, res, "campaigns fetch");
    }
});

/**
 * @endpoint GET /periods
 * @description Get all available periods with their status (enhanced to include campaign periods)
 * UPDATED: Now prioritizes active campaigns and excludes future campaigns
 */
app.get('/periods', async (req, res) => {
    try {
        const campaignsSnapshot = await db.collection('campaigns').get();
        let allPeriods = [];
        
        campaignsSnapshot.forEach(doc => {
            const campaign = doc.data();
            // Hanya kirim campaign yang sudah selesai atau sedang aktif
            if (campaign.status === 'completed' || campaign.status === 'active') {
                allPeriods.push({
                    id: doc.id,
                    name: campaign.name,
                    status: campaign.status
                });
            }
        });

        // Mengurutkan periode secara numerik (Periode 1, 2, 3, ...)
        allPeriods.sort((a, b) => {
            const getNumber = (id) => {
                const match = id.match(/\d+$/);
                return match ? parseInt(match[0], 10) : 0;
            };
            return getNumber(a.id) - getNumber(b.id);
        });
        
        // Tambahkan Global All-Time di akhir daftar (tanpa emoji)
        allPeriods.push({
            id: 'global',
            name: 'GLOBAL ALL-TIME', // Emoji dihapus
            status: 'global'
        });

        // Cari tahu mana periode yang harus ditampilkan pertama kali
        const activePeriod = allPeriods.find(p => p.status === 'active');
        
        res.json({
            periods: allPeriods,
            defaultPeriodId: activePeriod ? activePeriod.id : 'global'
        });
        
    } catch (error) {
        console.error('Error in /periods endpoint:', error);
        res.status(500).json({ error: "Gagal memuat periode." });
    }
});


/**
 * @endpoint GET /leaderboard/period/:period
 * @description Get leaderboard for a specific period with player context support
 */
app.get('/leaderboard/period/:period', async (req, res) => {
    try {
        const { period } = req.params;
        const limit = Math.min(parseInt(req.query.limit) || 10, 100);
        const offset = parseInt(req.query.offset) || 0;
        const playerId = req.query.playerId;
        const contextMode = req.query.contextMode;
        
        console.log(`Fetching leaderboard for period: ${period}${playerId ? `, playerId: ${playerId}` : ''}`);
        
        // First try campaignId field (new format), then fallback to period field (legacy)
        let scoresSnapshot = await db.collection('scores')
             .where('campaignId', '==', period)
             .get();
        
        // If no results with campaignId, try with period field for backward compatibility
        if (scoresSnapshot.empty) {
            console.log(`No scores found with campaignId ${period}, trying period field...`);
            scoresSnapshot = await db.collection('scores')
                 .where('period', '==', period)
                 .get();
        }
        
        if (scoresSnapshot.empty) {
            return res.status(200).json({ 
                period, 
                leaderboard: [], 
                totalCount: 0,
                hasMore: false,
                playerRank: null,
                playerHighlightIndex: null,
                displayMode: 'normal',
                source: 'period-specific' 
            });
        }

        const periodPlayerScores = {};
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const currentScore = Number(data.score);
            if (isNaN(currentScore)) return;
            
            if (!periodPlayerScores[data.playerId] || currentScore > Number(periodPlayerScores[data.playerId].score)) {
                periodPlayerScores[data.playerId] = {
                    name: data.playerName,
                    phone: data.playerPhone,
                    score: currentScore,
                    playerId: data.playerId
                };
            }
        });
    
        // Sort by score descending
        const sortedPlayers = Object.values(periodPlayerScores)
            .sort((a, b) => Number(b.score) - Number(a.score));
        
        const totalCount = sortedPlayers.length;
        let leaderboard = [];
        let playerRank = null;
        let playerHighlightIndex = null;
        let displayMode = 'normal';

        // Handle player context if requested
        if (playerId && contextMode === 'smart') {
            const playerIndex = sortedPlayers.findIndex(p => p.playerId === playerId);
            if (playerIndex !== -1) {
                playerRank = playerIndex + 1;
                
                if (playerRank <= 10) {
                    // Player is in top 10, show top 10 with highlight
                    leaderboard = sortedPlayers.slice(0, Math.min(10, sortedPlayers.length));
                    playerHighlightIndex = playerIndex;
                    displayMode = 'top10_with_player';
                    console.log(`Player ${playerId} found at rank ${playerRank} (in top 10)`);
                } else {
                    // Player is not in top 10, show top 7 + context around player
                    const top7 = sortedPlayers.slice(0, 7);
                    const playerContext = [];
                    
                    // Add player above (if exists)
                    if (playerIndex > 0) {
                        playerContext.push(sortedPlayers[playerIndex - 1]);
                    }
                    
                    // Add the player
                    playerContext.push(sortedPlayers[playerIndex]);
                    
                    // Add player below (if exists)
                    if (playerIndex < sortedPlayers.length - 1) {
                        playerContext.push(sortedPlayers[playerIndex + 1]);
                    }
                    
                    leaderboard = [...top7, ...playerContext];
                    playerHighlightIndex = 7 + (playerIndex > 0 ? 1 : 0); // Adjust for context position
                    displayMode = 'context_around_player';
                    console.log(`Player ${playerId} found at rank ${playerRank} (showing with context)`);
                }
            } else {
                // Player not found in this specific period, check if they exist in overall database
                console.log(`Player ${playerId} not found in period ${period}`);
                
                try {
                    // Check if player has any scores in the overall database
                    const playerOverallScores = await db.collection('scores')
                        .where('playerId', '==', playerId)
                        .orderBy('score', 'desc')
                        .limit(1)
                        .get();
                    
                    if (!playerOverallScores.empty) {
                        const playerBestScore = playerOverallScores.docs[0].data();
                        console.log(`Player ${playerId} exists in overall database with best score: ${playerBestScore.score}`);
                        
                        // Return normal leaderboard but indicate player exists elsewhere
                        leaderboard = sortedPlayers.slice(offset, offset + limit);
                        displayMode = 'normal';
                        
                        // Add a special response indicating player exists but not in this period
                        return res.status(200).json({ 
                            period, 
                            leaderboard, 
                            totalCount,
                            hasMore: offset + limit < totalCount,
                            playerRank: null,
                            playerHighlightIndex: null,
                            displayMode: 'normal',
                            source: 'period-specific',
                            playerStatus: 'exists_different_period',
                            playerBestOverallScore: playerBestScore.score,
                            message: `Player has scores in other periods but not in ${period}`
                        });
                    } else {
                        console.log(`Player ${playerId} not found in any scores`);
                    }
                } catch (overallCheckError) {
                    console.error('Error checking player overall scores:', overallCheckError);
                }
                
                // Player not found anywhere, show normal leaderboard
                leaderboard = sortedPlayers.slice(offset, offset + limit);
                displayMode = 'normal';
            }
        } else {
            // Normal leaderboard
            leaderboard = sortedPlayers.slice(offset, offset + limit);
            displayMode = 'normal';
        }
        
        res.status(200).json({ 
            period, 
            leaderboard, 
            totalCount,
            hasMore: offset + limit < totalCount,
            playerRank,
            playerHighlightIndex,
            displayMode,
            source: 'period-specific'
        });
        
    } catch (error) {
        console.error("Error fetching period leaderboard:", error);
        return handleFirebaseError(error, res, "period leaderboard fetch");
    }
});


// (Sisa kode dari /leaderboard/global sampai akhir tetap sama)
// ...
// ... (Kode dari /leaderboard/global hingga akhir file tidak perlu diubah)
// ...

/**
 * @endpoint GET /leaderboard/global
 * @description Get global leaderboard showing winners from all periods
 */
app.get('/leaderboard/global', async (req, res) => {
    try {
        const winnersSnapshot = await db.collection('winners').get();
        const globalLeaderboard = [];
        
        for (const doc of winnersSnapshot.docs) {
            const winnerData = doc.data();
            
            // Get player details
            const playerDoc = await db.collection('players').doc(winnerData.playerId).get();
            if (playerDoc.exists) {
                const playerData = playerDoc.data();
                globalLeaderboard.push({
                    playerId: winnerData.playerId,
                    name: playerData.name,
                    phone: playerData.phone,
                    score: winnerData.score,
                    rank: winnerData.rank,
                    period: winnerData.period,
                    prize: winnerData.prize,
                    declaredAt: winnerData.declaredAt
                });
            }
        }
        
        // Sort by period (desc) then by rank (asc)
        globalLeaderboard.sort((a, b) => {
            const periodCompare = b.period.localeCompare(a.period);
            if (periodCompare !== 0) return periodCompare;
            return a.rank - b.rank;
        });
        
        res.status(200).json({
            leaderboard: globalLeaderboard,
            totalWinners: globalLeaderboard.length,
            source: 'global-winners'
        });
        
    } catch (error) {
        console.error("Error fetching global leaderboard:", error);
        return handleFirebaseError(error, res, "global leaderboard fetch");
    }
});

/**
 * @endpoint POST /admin/end-period
 * @description End current period and start a new one
 */
app.post('/admin/end-period', async (req, res) => {
    try {
        const { declareWinners = true, topWinnersCount = 3 } = req.body;
        const currentPeriod = getCurrentPeriod();
        
        // Check if period is already ended
        const periodStatusDoc = await db.collection('period-status').doc(currentPeriod).get();
        if (periodStatusDoc.exists && periodStatusDoc.data().status === 'ended') {
            return res.status(400).json({ 
                error: `Period ${currentPeriod} has already been ended.`,
                code: "PERIOD_ALREADY_ENDED"
            });
        }
        
        // Get top players for current period
        const scoresSnapshot = await db.collection('scores')
            .where('period', '==', currentPeriod)
            .get();
        
        if (scoresSnapshot.empty) {
            return res.status(400).json({ 
                error: `No scores found for period ${currentPeriod}.`,
                code: "NO_SCORES_IN_PERIOD"
            });
        }
        
        // Calculate period leaderboard
        const periodPlayerScores = {};
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const currentScore = Number(data.score);
            if (isNaN(currentScore)) return;
            
            if (!periodPlayerScores[data.playerId] || currentScore > Number(periodPlayerScores[data.playerId].score)) {
                periodPlayerScores[data.playerId] = {
                    name: data.playerName,
                    phone: data.playerPhone,
                    score: currentScore,
                    playerId: data.playerId
                };
            }
        });
        
        const topPlayers = Object.values(periodPlayerScores)
            .sort((a, b) => Number(b.score) - Number(a.score))
            .slice(0, topWinnersCount);
        
        // Declare winners if requested
        const winners = [];
        if (declareWinners && topPlayers.length > 0) {
            for (let i = 0; i < topPlayers.length; i++) {
                const player = topPlayers[i];
                const rank = i + 1;
                const prize = rank === 1 ? "1st Place" : rank === 2 ? "2nd Place" : rank === 3 ? "3rd Place" : `${rank}th Place`;
                
                await db.collection('winners').add({
                    playerId: player.playerId,
                    playerPhone: player.phone,
                    rank: rank,
                    prize: prize,
                    period: currentPeriod,
                    score: player.score,
                    declaredAt: admin.firestore.FieldValue.serverTimestamp()
                });
                
                winners.push({
                    playerId: player.playerId,
                    name: player.name,
                    phone: player.phone,
                    rank: rank,
                    prize: prize,
                    score: player.score
                });
            }
        }
        
        // Mark period as ended
        await db.collection('period-status').doc(currentPeriod).set({
            status: 'ended',
            endedAt: admin.firestore.FieldValue.serverTimestamp(),
            winnersCount: winners.length,
            totalPlayers: Object.keys(periodPlayerScores).length
        });
        
        res.status(200).json({
            message: `Period ${currentPeriod} ended successfully.`,
            period: currentPeriod,
            winners: winners,
            totalPlayers: Object.keys(periodPlayerScores).length,
            newPeriod: getCurrentPeriod()
        });
        
    } catch (error) {
        console.error("Error ending period:", error);
        return handleFirebaseError(error, res, "period end");
    }
});

// === ADMIN ENDPOINTS ===

/**
 * @endpoint GET /admin/players
 * @description Get all players with their status (banned, winner, etc.)
 */
app.get('/admin/players', async (req, res) => {
    try {
        const playersSnapshot = await db.collection('players').get();
        const players = [];
        
        for (const doc of playersSnapshot.docs) {
            const playerData = doc.data();
            const playerId = doc.id;
            
            // Check if player is banned
            const bannedQuery = await db.collection('banned-players').where('playerId', '==', playerId).limit(1).get();
            const isBanned = !bannedQuery.empty;
            
            // Check if player is a winner
            const winnerQuery = await db.collection('winners').where('playerId', '==', playerId).limit(1).get();
            const isWinner = !winnerQuery.empty;
            
            players.push({
                playerId,
                name: playerData.name,
                phone: playerData.phone,
                bestOverallScore: playerData.bestOverallScore || 0,
                gameplayCount: playerData.gameplayCount || 0,
                totalPlayTimeSeconds: playerData.totalPlayTimeSeconds || 0,
                mostPickedCharacter: playerData.characterPicks ? Object.keys(playerData.characterPicks).reduce((a, b) => 
                    playerData.characterPicks[a] > playerData.characterPicks[b] ? a : b, null) : null,
                mostPickedItem: playerData.itemPicks ? Object.keys(playerData.itemPicks).reduce((a, b) => 
                    playerData.itemPicks[a] > playerData.itemPicks[b] ? a : b, null) : null,
                createdAt: playerData.createdAt,
                lastUpdatedAt: playerData.lastUpdatedAt,
                banned: isBanned,
                isWinner: isWinner
            });
        }
        
        // Sort by best score descending
        players.sort((a, b) => (b.bestOverallScore || 0) - (a.bestOverallScore || 0));
        
        res.status(200).json(players);
        
    } catch (error) {
        console.error("Error fetching admin players:", error);
        return handleFirebaseError(error, res, "admin players fetch");
    }
});

/**
 * @endpoint GET /admin/player-details/:playerId
 * @description Get detailed information about a specific player
 */
app.get('/admin/player-details/:playerId', async (req, res) => {
    try {
        const { playerId } = req.params;
        
        const playerDoc = await db.collection('players').doc(playerId).get();
        if (!playerDoc.exists) {
            return res.status(404).json({ 
                error: "Player not found",
                code: "PLAYER_NOT_FOUND" 
            });
        }
        
        const playerData = playerDoc.data();
        
        // Check if player is banned
        const bannedQuery = await db.collection('banned-players').where('playerId', '==', playerId).limit(1).get();
        const isBanned = !bannedQuery.empty;
        let banInfo = null;
        
        if (isBanned) {
            const banDoc = bannedQuery.docs[0];
            banInfo = banDoc.data();
        }
        
        // Get player's recent games
        const recentGamesSnapshot = await db.collection('scores')
            .where('playerId', '==', playerId)
            .orderBy('timestamp', 'desc')
            .limit(10)
            .get();
            
        const recentGames = recentGamesSnapshot.docs.map(doc => doc.data());
        
        res.status(200).json({
            playerId,
            ...playerData,
            banned: isBanned,
            banInfo,
            recentGames
        });
        
    } catch (error) {
        console.error("Error fetching player details:", error);
        return handleFirebaseError(error, res, "player details fetch");
    }
});

/**
 * @endpoint GET /admin/banned-players
 * @description Get all banned players
 */
app.get('/admin/banned-players', async (req, res) => {
    try {
        const bannedSnapshot = await db.collection('banned-players').get();
        const bannedPlayers = [];
        
        for (const doc of bannedSnapshot.docs) {
            const banData = doc.data();
            
            // Get player details
            const playerDoc = await db.collection('players').doc(banData.playerId).get();
            if (playerDoc.exists) {
                const playerData = playerDoc.data();
                bannedPlayers.push({
                    playerId: banData.playerId,
                    name: playerData.name,
                    phone: playerData.phone,
                    banReason: banData.reason,
                    bannedAt: banData.bannedAt,
                    bannedBy: banData.bannedBy
                });
            }
        }
        
        res.status(200).json(bannedPlayers);
        
    } catch (error) {
        console.error("Error fetching banned players:", error);
        return handleFirebaseError(error, res, "banned players fetch");
    }
});

/**
 * @endpoint GET /admin/winners
 * @description Get all winners, optionally filtered by period
 */
app.get('/admin/winners', async (req, res) => {
    try {
        const { period } = req.query;
        
        let winnersQuery = db.collection('winners');
        
        if (period && period !== 'current') {
            if (period === 'previous') {
                const previousWeekDate = moment().subtract(1, 'weeks').toDate();
                const previousWeekKey = getWeekKey(previousWeekDate);
                winnersQuery = winnersQuery.where('period', '==', previousWeekKey);
            } else {
                winnersQuery = winnersQuery.where('period', '==', period);
            }
        }
        
        const winnersSnapshot = await winnersQuery.get();
        const winners = [];
        
        for (const doc of winnersSnapshot.docs) {
            const winnerData = doc.data();
            
            // Get player details
            const playerDoc = await db.collection('players').doc(winnerData.playerId).get();
            if (playerDoc.exists) {
                const playerData = playerDoc.data();
                winners.push({
                    playerId: winnerData.playerId,
                    name: playerData.name,
                    phone: playerData.phone,
                    score: winnerData.score,
                    rank: winnerData.rank,
                    period: winnerData.period,
                    prize: winnerData.prize,
                    declaredAt: winnerData.declaredAt
                });
            }
        }
        
        // Sort by rank
        winners.sort((a, b) => a.rank - b.rank);
        
        res.status(200).json(winners);
        
    } catch (error) {
        console.error("Error fetching winners:", error);
        return handleFirebaseError(error, res, "winners fetch");
    }
});

/**
 * @endpoint POST /admin/ban-player
 * @description Ban a player from the game
 */
app.post('/admin/ban-player', async (req, res) => {
    try {
        const { playerId, reason } = req.body;
        
        if (!playerId || !reason) {
            return res.status(400).json({ 
                error: "Player ID and reason are required",
                code: "MISSING_FIELDS" 
            });
        }
        
        // Check if player exists
        const playerDoc = await db.collection('players').doc(playerId).get();
        if (!playerDoc.exists) {
            return res.status(404).json({ 
                error: "Player not found",
                code: "PLAYER_NOT_FOUND" 
            });
        }
        
        const playerData = playerDoc.data();
        const currentPeriod = getCurrentPeriod();
        
        // Check if already banned in current period
        const existingBanQuery = await db.collection('banned-players')
            .where('playerId', '==', playerId)
            .where('period', '==', currentPeriod)
            .limit(1)
            .get();
            
        if (!existingBanQuery.empty) {
            return res.status(409).json({ 
                error: `Player is already banned for period ${currentPeriod}`,
                code: "ALREADY_BANNED_CURRENT_PERIOD" 
            });
        }
        
        // Add to banned players for current period
        await db.collection('banned-players').add({
            playerId,
            playerPhone: playerData.phone,
            reason: sanitizeInput(reason),
            period: currentPeriod,
            bannedAt: admin.firestore.FieldValue.serverTimestamp(),
            bannedBy: 'admin' // You can enhance this with actual admin user info
        });
        
        res.status(200).json({ 
            message: "Player banned successfully",
            playerId 
        });
        
    } catch (error) {
        console.error("Error banning player:", error);
        return handleFirebaseError(error, res, "player ban");
    }
});

/**
 * @endpoint POST /admin/unban-player
 * @description Unban a player
 */
app.post('/admin/unban-player', async (req, res) => {
    try {
        const { playerId } = req.body;
        
        if (!playerId) {
            return res.status(400).json({ 
                error: "Player ID is required",
                code: "MISSING_FIELDS" 
            });
        }
        
        // Find and remove ban record
        const banQuery = await db.collection('banned-players').where('playerId', '==', playerId).limit(1).get();
        if (banQuery.empty) {
            return res.status(404).json({ 
                error: "Player is not banned",
                code: "NOT_BANNED" 
            });
        }
        
        await banQuery.docs[0].ref.delete();
        
        res.status(200).json({ 
            message: "Player unbanned successfully",
            playerId 
        });
        
    } catch (error) {
        console.error("Error unbanning player:", error);
        return handleFirebaseError(error, res, "player unban");
    }
});

/**
 * @endpoint POST /admin/set-winner
 * @description Set a player as winner for a specific period
 */
app.post('/admin/set-winner', async (req, res) => {
    try {
        const { playerId, rank, prize } = req.body;
        
        if (!playerId || !rank || !prize) {
            return res.status(400).json({ 
                error: "All fields are required: playerId, rank, prize",
                code: "MISSING_FIELDS" 
            });
        }
        
        // Auto-generate period as current week
        const period = getWeekKey();
        
        // Check if player exists
        
        // Check if player exists
        const playerDoc = await db.collection('players').doc(playerId).get();
        if (!playerDoc.exists) {
            return res.status(404).json({ 
                error: "Player not found",
                code: "PLAYER_NOT_FOUND" 
            });
        }
        
        // Check if rank is already taken for this period
        const existingWinnerQuery = await db.collection('winners')
            .where('period', '==', period)
            .where('rank', '==', parseInt(rank))
            .limit(1)
            .get();
            
        if (!existingWinnerQuery.empty) {
            return res.status(409).json({ 
                error: `Rank ${rank} is already taken for period ${period}`,
                code: "RANK_TAKEN" 
            });
        }
        
        // Get player's best score for the period
        let playerScore = 0;
        if (period.includes('W')) {
            // Weekly period
            const scoresQuery = await db.collection('scores')
                .where('playerId', '==', playerId)
                .where('weekKey', '==', period)
                .orderBy('score', 'desc')
                .limit(1)
                .get();
                
            if (!scoresQuery.empty) {
                playerScore = scoresQuery.docs[0].data().score;
            }
        } else {
            // Overall period
            const playerData = playerDoc.data();
            playerScore = playerData.bestOverallScore || 0;
        }
        
        // Add to winners
        await db.collection('winners').add({
            playerId,
            rank: parseInt(rank),
            prize: sanitizeInput(prize),
            period,
            score: playerScore,
            declaredAt: admin.firestore.FieldValue.serverTimestamp()
        });
        
        res.status(200).json({ 
            message: "Winner set successfully",
            playerId,
            rank,
            prize,
            period
        });
        
    } catch (error) {
        console.error("Error setting winner:", error);
        return handleFirebaseError(error, res, "winner set");
    }
});

/**
 * @endpoint POST /admin/remove-winner
 * @description Remove a player from winners
 */
app.post('/admin/remove-winner', async (req, res) => {
    try {
        const { playerId } = req.body;
        
        if (!playerId) {
            return res.status(400).json({ 
                error: "Player ID is required",
                code: "MISSING_FIELDS" 
            });
        }
        
        // Find and remove winner record
        const winnerQuery = await db.collection('winners').where('playerId', '==', playerId).get();
        if (winnerQuery.empty) {
            return res.status(404).json({ 
                error: "Player is not a winner",
                code: "NOT_WINNER" 
            });
        }
        
        // Remove all winner records for this player
        const batch = db.batch();
        winnerQuery.docs.forEach(doc => {
            batch.delete(doc.ref);
        });
        await batch.commit();
        
        res.status(200).json({ 
            message: "Winner removed successfully",
            playerId 
        });
        
    } catch (error) {
        console.error("Error removing winner:", error);
        return handleFirebaseError(error, res, "winner removal");
    }
});

/**
 * @endpoint POST /admin/declare-winner
 * @description Manually declare a single player as a winner for a specific campaign
 */
app.post('/admin/declare-winner', async (req, res) => {
    try {
        const { playerId, campaignId } = req.body;
        
        if (!playerId || !campaignId) {
            return res.status(400).json({ 
                error: "Both playerId and campaignId are required",
                code: "MISSING_FIELDS" 
            });
        }
        
        // Check if player exists
        const playerDoc = await db.collection('players').doc(playerId).get();
        if (!playerDoc.exists) {
            return res.status(404).json({ 
                error: "Player not found",
                code: "PLAYER_NOT_FOUND" 
            });
        }
        
        // Check if campaign exists
        const campaignDoc = await db.collection('campaigns').doc(campaignId).get();
        if (!campaignDoc.exists) {
            return res.status(404).json({ 
                error: "Campaign not found",
                code: "CAMPAIGN_NOT_FOUND" 
            });
        }
        
        const playerData = playerDoc.data();
        const campaignData = campaignDoc.data();
        
        // Check if player is already a winner for this campaign
        const existingWinnerQuery = await db.collection('winners')
            .where('playerId', '==', playerId)
            .where('period', '==', campaignId)
            .limit(1)
            .get();
            
        if (!existingWinnerQuery.empty) {
            return res.status(409).json({ 
                error: "Player is already a winner for this campaign",
                code: "ALREADY_WINNER" 
            });
        }
        
        // Get player's best score for this campaign
        let playerScore = 0;
        const scoresQuery = await db.collection('scores')
            .where('playerId', '==', playerId)
            .where('campaignId', '==', campaignId)
            .get();
            
        if (!scoresQuery.empty) {
            // Find the highest score from the results
            let maxScore = 0;
            scoresQuery.docs.forEach(doc => {
                const score = doc.data().score || 0;
                if (score > maxScore) {
                    maxScore = score;
                }
            });
            playerScore = maxScore;
        }
        
        // Find the next available rank for this campaign
        const existingWinnersQuery = await db.collection('winners')
            .where('period', '==', campaignId)
            .get();
            
        const existingRanks = existingWinnersQuery.docs.map(doc => doc.data().rank);
        let nextRank = 1;
        for (let i = 1; i <= 3; i++) {
            if (!existingRanks.includes(i)) {
                nextRank = i;
                break;
            }
        }
        
        if (nextRank > 3) {
            return res.status(400).json({ 
                error: "Campaign already has 3 winners. Cannot add more.",
                code: "MAX_WINNERS_REACHED" 
            });
        }
        
        const prizes = ["1st Place Prize", "2nd Place Prize", "3rd Place Prize"];
        
        // Add to winners collection
        await db.collection('winners').add({
            playerId,
            playerName: playerData.name,
            rank: nextRank,
            prize: prizes[nextRank - 1],
            period: campaignId,
            score: playerScore,
            declaredAt: admin.firestore.FieldValue.serverTimestamp(),
            declaredBy: 'MANUAL_ADMIN_ACTION'
        });
        
        res.status(200).json({ 
            message: "Winner declared successfully",
            playerId,
            playerName: playerData.name,
            rank: nextRank,
            prize: prizes[nextRank - 1],
            campaignId,
            campaignName: campaignData.name
        });
        
    } catch (error) {
        console.error("Error declaring winner:", error);
        return handleFirebaseError(error, res, "winner declaration");
    }
});

/**
 * @endpoint POST /admin/declare-winners
 * @description Automatically declare winners for a period based on leaderboard
 */
app.post('/admin/declare-winners', async (req, res) => {
    try {
        const { period } = req.body;
        
        if (!period) {
            return res.status(400).json({ 
                error: "Period is required",
                code: "MISSING_FIELDS" 
            });
        }
        
        let leaderboard = [];
        
        if (period === 'current') {
            // Current week
            const currentWeekKey = getWeekKey();
            const scoresSnapshot = await db.collection('scores')
                .where('weekKey', '==', currentWeekKey)
                .get();
                
            if (!scoresSnapshot.empty) {
                const weeklyPlayerScores = {};
                scoresSnapshot.forEach(doc => {
                    const data = doc.data();
                    const currentScore = Number(data.score);
                    if (!weeklyPlayerScores[data.playerId] || currentScore > weeklyPlayerScores[data.playerId].score) {
                        weeklyPlayerScores[data.playerId] = {
                            playerId: data.playerId,
                            name: data.playerName,
                            score: currentScore
                        };
                    }
                });
                
                leaderboard = Object.values(weeklyPlayerScores)
                    .sort((a, b) => b.score - a.score)
                    .slice(0, 3);
            }
        } else if (period === 'previous') {
            // Previous week
            const previousWeekDate = moment().subtract(1, 'weeks').toDate();
            const previousWeekKey = getWeekKey(previousWeekDate);
            
            const scoresSnapshot = await db.collection('scores')
                .where('weekKey', '==', previousWeekKey)
                .get();
                
            if (!scoresSnapshot.empty) {
                const weeklyPlayerScores = {};
                scoresSnapshot.forEach(doc => {
                    const data = doc.data();
                    const currentScore = Number(data.score);
                    if (!weeklyPlayerScores[data.playerId] || currentScore > weeklyPlayerScores[data.playerId].score) {
                        weeklyPlayerScores[data.playerId] = {
                            playerId: data.playerId,
                            name: data.playerName,
                            score: currentScore
                        };
                    }
                });
                
                leaderboard = Object.values(weeklyPlayerScores)
                    .sort((a, b) => b.score - a.score)
                    .slice(0, 3);
            }
        }
        
        if (leaderboard.length === 0) {
            return res.status(404).json({ 
                error: "No players found for the specified period",
                code: "NO_PLAYERS" 
            });
        }
        
        // Set winners
        const prizes = ['1st Place Prize', '2nd Place Prize', '3rd Place Prize'];
        const targetPeriod = period === 'current' ? getWeekKey() : 
                                 period === 'previous' ? getWeekKey(moment().subtract(1, 'weeks').toDate()) : 
                                 period;
        
        const batch = db.batch();
        let winnersCount = 0;
        
        for (let i = 0; i < Math.min(leaderboard.length, 3); i++) {
            const player = leaderboard[i];
            const rank = i + 1;
            
            // Check if this rank is already taken
            const existingWinnerQuery = await db.collection('winners')
                .where('period', '==', targetPeriod)
                .where('rank', '==', rank)
                .limit(1)
                .get();
                
            if (existingWinnerQuery.empty) {
                const winnerRef = db.collection('winners').doc();
                batch.set(winnerRef, {
                    playerId: player.playerId,
                    rank,
                    prize: prizes[i],
                    period: targetPeriod,
                    score: player.score,
                    declaredAt: admin.firestore.FieldValue.serverTimestamp()
                });
                winnersCount++;
            }
        }
        
        await batch.commit();
        
        res.status(200).json({ 
            message: `Winners declared successfully for period ${targetPeriod}`,
            period: targetPeriod,
            winnersCount
        });
        
    } catch (error) {
        console.error("Error declaring winners:", error);
        return handleFirebaseError(error, res, "winner declaration");
    }
});

/**
 * @endpoint GET /player-rank-context/:playerId
 * @description Get a player's rank with context (players before and after).
 * @param {string} playerId - The ID of the player to find.
 * @query {string} period - Optional. 'overall' (default) or a week key (e.g., "2023-W45").
 */
app.get('/player-rank-context/:playerId', async (req, res) => {
    try {
        const { playerId } = req.params;
        const period = req.query.period || 'overall';

        let sortedPlayers = [];

        // --- Step 1: Get the fully sorted list of all relevant players ---
        if (period === 'overall') {
            const allPlayersSnapshot = await db.collection('players')
                .orderBy('bestOverallScore', 'desc')
                .get();
            
            sortedPlayers = allPlayersSnapshot.docs.map(doc => ({
                playerId: doc.id,
                name: doc.data().name,
                score: doc.data().bestOverallScore || 0,
            }));
        } else {
            // Validate week format
            if (!/^\d{4}-W\d{2}$/.test(period)) {
                return res.status(400).json({ error: "Invalid week format. Use YYYY-Www", code: "INVALID_WEEK_FORMAT" });
            }

            const scoresSnapshot = await db.collection('scores').where('weekKey', '==', period).get();
            if (scoresSnapshot.empty) {
                return res.status(404).json({ error: "No scores found for this period.", code: "NO_SCORES_FOR_PERIOD" });
            }

            const weeklyPlayerScores = {};
            scoresSnapshot.forEach(doc => {
                const data = doc.data();
                const currentScore = Number(data.score);
                if (isNaN(currentScore)) return;
                
                if (!weeklyPlayerScores[data.playerId] || currentScore > weeklyPlayerScores[data.playerId].score) {
                    weeklyPlayerScores[data.playerId] = {
                        playerId: data.playerId,
                        name: data.playerName,
                        score: currentScore,
                    };
                }
            });
            sortedPlayers = Object.values(weeklyPlayerScores).sort((a, b) => b.score - a.score);
        }

        // --- Step 2: Find the player's index in the sorted list ---
        const playerIndex = sortedPlayers.findIndex(p => p.playerId === playerId);

        if (playerIndex === -1) {
            return res.status(404).json({ 
                error: "Player not found in this period's leaderboard.",
                code: "PLAYER_NOT_IN_LEADERBOARD"
            });
        }
        
        // --- Step 3: Construct the context array ---
        const playerRank = playerIndex + 1;
        const playerContext = [];

        // Add the player ranked *before* the current player (if they exist)
        if (playerIndex > 0) {
            const playerBefore = sortedPlayers[playerIndex - 1];
            playerContext.push({
                rank: playerRank - 1,
                ...playerBefore
            });
        }

        // Add the current player
        const currentPlayer = sortedPlayers[playerIndex];
        playerContext.push({
            rank: playerRank,
            isCurrentUser: true, // A flag for the client to highlight this player
            ...currentPlayer
        });
        
        // Add the player ranked *after* the current player (if they exist)
        if (playerIndex < sortedPlayers.length - 1) {
            const playerAfter = sortedPlayers[playerIndex + 1];
            playerContext.push({
                rank: playerRank + 1,
                ...playerAfter
            });
        }

        // --- Step 4: Send the response ---
        res.status(200).json({
            period,
            totalPlayersInPeriod: sortedPlayers.length,
            playerRank: playerRank,
            context: playerContext,
        });

    } catch (error) {
        console.error("Error fetching player rank context:", error);
        return handleFirebaseError(error, res, "player rank context fetch");
    }
});

// === CAMPAIGN MANAGEMENT (NEW ADMIN ENDPOINTS) ===

/**
 * @endpoint GET /admin/campaigns
 * @description Get all campaign periods. Initializes them if they don't exist.
 * CORRECTED: Now sends dates in a standardized ISO 8601 format.
 */
app.get('/admin/campaigns', async (req, res) => {
    try {
        const campaignsRef = db.collection('campaigns');
        let campaignsSnapshot = await campaignsRef.orderBy('name').get();

        if (campaignsSnapshot.empty) {
            // ... (initialization logic is unchanged)
            const batch = db.batch();
            for (let i = 1; i <= 8; i++) {
                const campaignId = `period-${i}`;
                const docRef = campaignsRef.doc(campaignId);
                batch.set(docRef, {
                    name: `Period ${i}`,
                    startDate: null,
                    endDate: null,
                    status: 'pending', 
                    winners: [],
                    top10: [],
                });
            }
            await batch.commit();
            campaignsSnapshot = await campaignsRef.orderBy('name').get();
        }
        
        const now = moment();
        const campaigns = [];
        for(const doc of campaignsSnapshot.docs) {
            const data = doc.data();
            let status = data.status;

            const startDate = data.startDate ? moment(data.startDate.toDate()) : null;
            const endDate = data.endDate ? moment(data.endDate.toDate()) : null;

            if (status !== 'completed' && startDate && endDate) {
                if (now.isBetween(startDate, endDate)) {
                    status = 'active';
                } else if (now.isAfter(endDate)) {
                    status = 'ended';
                } else {
                    status = 'pending';
                }
                if (status !== data.status) {
                    await doc.ref.update({ status: status });
                }
            }
            
            // **THE FIX IS HERE:** Convert Timestamps to ISO strings before sending
            campaigns.push({
                id: doc.id,
                name: data.name,
                startDate: data.startDate ? data.startDate.toDate().toISOString() : null,
                endDate: data.endDate ? data.endDate.toDate().toISOString() : null,
                status: status,
                winners: data.winners,
                top10: data.top10,
            });
        };

        res.status(200).json(campaigns);
    } catch (error) {
        handleFirebaseError(error, res, "fetching campaigns");
    }
});

/**
 * @endpoint PUT /admin/campaigns/:id
 * @description Update a campaign's details (name, start/end dates).
 * ENHANCED: Now correctly handles full datetime strings from the frontend.
 */
app.put('/admin/campaigns/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { name, startDate, endDate } = req.body;

        const campaignRef = db.collection('campaigns').doc(id);
        const campaignDoc = await campaignRef.get();

        if (!campaignDoc.exists) return res.status(404).json({ error: "Campaign not found." });
        if (campaignDoc.data().status === 'completed') return res.status(400).json({ error: "Cannot edit a completed campaign." });

        const updates = {
            name: sanitizeInput(name),
            // new Date() will correctly parse the 'datetime-local' string format
            startDate: startDate ? admin.firestore.Timestamp.fromDate(new Date(startDate)) : null,
            endDate: endDate ? admin.firestore.Timestamp.fromDate(new Date(endDate)) : null,
        };

        await campaignRef.update(updates);
        res.status(200).json({ message: "Campaign updated successfully." });

    } catch (error) {
        handleFirebaseError(error, res, "updating campaign");
    }
});

/**
 * @endpoint GET /api/campaigns/public
 * @description PUBLIC-FACING API for game clients (like Unity) to get campaign status.
 * Returns the currently active campaign and a list of upcoming campaigns.
 */
app.get('/api/campaigns/public', async (req, res) => {
    try {
        const campaignsRef = db.collection('campaigns');
        const snapshot = await campaignsRef.where('status', '!=', 'completed').orderBy('status').get();

        const now = new Date();
        let activeCampaign = null;
        const upcomingCampaigns = [];

        snapshot.forEach(doc => {
            const campaign = doc.data();
            const startDate = campaign.startDate ? campaign.startDate.toDate() : null;
            const endDate = campaign.endDate ? campaign.endDate.toDate() : null;

            if (startDate && endDate) {
                // Check if this campaign is currently active
                if (now >= startDate && now <= endDate) {
                    activeCampaign = {
                        id: doc.id,
                        name: campaign.name,
                        startDate: startDate.toISOString(),
                        endDate: endDate.toISOString()
                    };
                } 
                // Check if this campaign is pending and in the future
                else if (campaign.status === 'pending' && now < startDate) {
                    upcomingCampaigns.push({
                        id: doc.id,
                        name: campaign.name,
                        startDate: startDate.toISOString(),
                        endDate: endDate.toISOString()
                    });
                }
            }
        });

        // Sort upcoming campaigns by their start date
        upcomingCampaigns.sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
        
        res.status(200).json({
            activeCampaign,       // This will be an object or null
            upcomingCampaigns     // This will be an array
        });

    } catch (error) {
        // This is a public endpoint, so we send a generic error
        console.error("Error fetching public campaign data:", error);
        res.status(500).json({ error: "Could not retrieve campaign status." });
    }
});

/**
 * @endpoint POST /admin/campaigns/:id/process
 * @description Process a completed campaign to find winners and the top 5 players.
 * This is a final action for a campaign period.
 */
app.post('/admin/campaigns/:id/process', async (req, res) => {
    try {
        const { id } = req.params;
        const campaignRef = db.collection('campaigns').doc(id);
        const campaignDoc = await campaignRef.get();

        // 1. --- VALIDATION ---
        // Ensure the campaign document actually exists.
        if (!campaignDoc.exists) {
            return res.status(404).json({ error: "Campaign not found." });
        }
        
        const campaignData = campaignDoc.data();

        // Prevent re-processing a campaign that is already completed.
        if (campaignData.status === 'completed') {
            return res.status(400).json({ error: "This campaign has already been processed and is marked as complete." });
        }

        // A campaign must have a start and end date to be processed.
        if (!campaignData.startDate || !campaignData.endDate) {
            return res.status(400).json({ error: "Campaign must have a start and end date to be processed." });
        }

        // 2. --- DATA GATHERING ---
        // Query the 'scores' collection. It's highly efficient because we're looking for a specific tag.
        const scoresSnapshot = await db.collection('scores')
            .where('campaignId', '==', id)
            .get();

        // If no one played during this campaign, we still mark it as complete.
        if (scoresSnapshot.empty) {
            await campaignRef.update({ 
                status: 'completed', 
                top5: [], 
                winners: [],
                processedAt: admin.firestore.FieldValue.serverTimestamp() // Add a timestamp for logging
            });
            return res.status(200).json({ message: "No scores were submitted for this campaign. It has been marked as completed.", winnersDeclared: 0 });
        }
        
        // 3. --- DATA AGGREGATION & RANKING ---
        // This object will store the single best score for each unique player.
        const playerScores = {}; // Format: { playerId: { name, phone, score, playerId } }
        
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const score = Number(data.score);

            // If we haven't seen this player yet, or if their new score is higher than their saved one, update it.
            if (!playerScores[data.playerId] || score > playerScores[data.playerId].score) {
                playerScores[data.playerId] = {
                    playerId: data.playerId,
                    name: data.playerName,
                    phone: data.playerPhone,
                    score: score,
                };
            }
        });

        // Convert the aggregated player scores object into an array and sort it descending by score.
        const leaderboard = Object.values(playerScores).sort((a, b) => b.score - a.score);

        // 4. --- RESULT PREPARATION ---
        // Slice the leaderboard to get the Top 5 and add a 'rank' property to each.
        const top5 = leaderboard.slice(0, 5).map((player, index) => ({
            ...player,
            rank: index + 1 // Rank is the index + 1
        }));

        // The official winners are the Top 3 from our Top 5 list.
        const winners = top5.slice(0, 3);
        
        // Define the prizes for the top 3 winners.
        const prizes = ["1st Place Prize", "2nd Place Prize", "3rd Place Prize"];

        // 5. --- DATABASE TRANSACTION (BATCH WRITE) ---
        // A batch write ensures that all database changes succeed or none of them do.
        // This prevents partial updates if an error occurs mid-process.
        const batch = db.batch();
        
        // Operation 1: Update the campaign document itself.
        batch.update(campaignRef, {
            status: 'completed',
            top5: top5,         // Store the final Top 5 list
            winners: winners,    // Also store the Top 3 winners for historical record
            fullLeaderboard: leaderboard, // Store the complete leaderboard for detailed view
            processedAt: admin.firestore.FieldValue.serverTimestamp()
        });

        // Operation 2: Add each of the Top 3 winners to the global 'winners' collection.
        // This is useful for creating a master list of all winners across all campaigns.
        winners.forEach((winner, index) => {
            const winnerRef = db.collection('winners').doc(); // Create a new document with a unique ID.
            batch.set(winnerRef, {
                playerId: winner.playerId,
                playerName: winner.name, // Include name for easier querying
                rank: winner.rank,
                score: winner.score,
                prize: prizes[index],
                period: id, // Use the campaign ID as the period identifier (e.g., "period-1")
                declaredAt: admin.firestore.FieldValue.serverTimestamp(),
            });
        });

        // Operation 3: Ban the winners automatically (they cannot win twice)
        winners.forEach(winner => {
            const bannedPlayerRef = db.collection('banned-players').doc(); 
            batch.set(bannedPlayerRef, {
                playerId: winner.playerId,
                name: winner.name,
                phone: winner.phone,
                banReason: `Winner of ${campaignData.name || 'Campaign'} - Rank ${winner.rank}`,
                bannedAt: admin.firestore.FieldValue.serverTimestamp(),
                bannedBy: 'SYSTEM_AUTO_BAN',
                campaignId: id
            });
        });
        
        // Commit the batch. This executes all the operations queued above.
        await batch.commit();

        // 6. --- SEND RESPONSE ---
        // Respond to the admin dashboard with a success message and the results.
        res.status(200).json({
            message: "Campaign processed successfully.",
            winnersDeclared: winners.length,
            top5: top5,
        });

    } catch (error) {
        // If anything fails, call the centralized error handler.
        handleFirebaseError(error, res, "processing campaign");
    }
});

/**
 * @endpoint GET /admin/campaigns/:id/leaderboard
 * @description Get detailed leaderboard for a specific campaign with all players, scores, and status
 */
app.get('/admin/campaigns/:id/leaderboard', async (req, res) => {
    try {
        const { id } = req.params;
        const campaignRef = db.collection('campaigns').doc(id);
        const campaignDoc = await campaignRef.get();

        if (!campaignDoc.exists) {
            return res.status(404).json({ error: "Campaign not found." });
        }

        const campaignData = campaignDoc.data();

        // If campaign is completed and has fullLeaderboard, return it
        if (campaignData.status === 'completed' && campaignData.fullLeaderboard) {
            // Add status information to each player
            const leaderboardWithStatus = await Promise.all(
                campaignData.fullLeaderboard.map(async (player, index) => {
                    // Check if player is a winner (both from campaign data and winners collection)
                    const isCampaignWinner = campaignData.winners?.some(winner => winner.playerId === player.playerId);
                    
                    // Also check the winners collection for manually declared winners
                    const winnerQuery = await db.collection('winners')
                        .where('playerId', '==', player.playerId)
                        .where('period', '==', id)
                        .limit(1)
                        .get();
                    
                    const isManualWinner = !winnerQuery.empty;
                    const isWinner = isCampaignWinner || isManualWinner;
                    
                    // Check if player is banned
                    const bannedQuery = await db.collection('banned-players')
                        .where('playerId', '==', player.playerId)
                        .limit(1)
                        .get();
                    
                    const isBanned = !bannedQuery.empty;
                    
                    return {
                        ...player,
                        rank: index + 1,
                        status: isWinner ? 'WINNER' : (isBanned ? 'BANNED' : 'ACTIVE'),
                        isWinner,
                        isBanned
                    };
                })
            );

            // Count total winners (both from campaign data and winners collection)
            const winnersCountQuery = await db.collection('winners')
                .where('period', '==', id)
                .get();
            const totalWinnersCount = (campaignData.winners?.length || 0) + winnersCountQuery.size;

            return res.status(200).json({
                campaign: {
                    id: id,
                    name: campaignData.name,
                    status: campaignData.status,
                    startDate: campaignData.startDate,
                    endDate: campaignData.endDate,
                    processedAt: campaignData.processedAt
                },
                leaderboard: leaderboardWithStatus,
                totalPlayers: leaderboardWithStatus.length,
                winnersCount: totalWinnersCount
            });
        }

        // For active/pending/ended campaigns, generate leaderboard from scores
        const scoresSnapshot = await db.collection('scores')
            .where('campaignId', '==', id)
            .get();

        if (scoresSnapshot.empty) {
            return res.status(200).json({
                campaign: {
                    id: id,
                    name: campaignData.name,
                    status: campaignData.status,
                    startDate: campaignData.startDate,
                    endDate: campaignData.endDate
                },
                leaderboard: [],
                totalPlayers: 0,
                winnersCount: 0
            });
        }

        // Aggregate scores by player (same logic as processing)
        const playerScores = {};
        
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const score = Number(data.score);

            if (!playerScores[data.playerId] || score > playerScores[data.playerId].score) {
                playerScores[data.playerId] = {
                    playerId: data.playerId,
                    name: data.playerName,
                    phone: data.playerPhone,
                    score: score,
                };
            }
        });

        // Convert to array and sort
        const leaderboard = Object.values(playerScores).sort((a, b) => b.score - a.score);
        
        // Add status information to each player
        const leaderboardWithStatus = await Promise.all(
            leaderboard.map(async (player, index) => {
                // Check if player is banned
                const bannedQuery = await db.collection('banned-players')
                    .where('playerId', '==', player.playerId)
                    .limit(1)
                    .get();
                
                const isBanned = !bannedQuery.empty;
                
                // Check if player is a manually declared winner for this campaign
                const winnerQuery = await db.collection('winners')
                    .where('playerId', '==', player.playerId)
                    .where('period', '==', id)
                    .limit(1)
                    .get();
                
                const isWinner = !winnerQuery.empty;
                
                return {
                    ...player,
                    rank: index + 1,
                    status: isWinner ? 'WINNER' : (isBanned ? 'BANNED' : 'ACTIVE'),
                    isWinner,
                    isBanned
                };
            })
        );

        // Count manually declared winners for this campaign
        const winnersCountQuery = await db.collection('winners')
            .where('period', '==', id)
            .get();

        res.status(200).json({
            campaign: {
                id: id,
                name: campaignData.name,
                status: campaignData.status,
                startDate: campaignData.startDate,
                endDate: campaignData.endDate
            },
            leaderboard: leaderboardWithStatus,
            totalPlayers: leaderboardWithStatus.length,
            winnersCount: winnersCountQuery.size
        });

    } catch (error) {
        handleFirebaseError(error, res, "fetching campaign leaderboard");
    }
});

/**
 * @endpoint GET /admin/global-leaderboard
 * @description Get global leaderboard of all players (testers) with their best scores across all periods
 */
app.get('/admin/global-leaderboard', async (req, res) => {
    try {
        console.log('Fetching global leaderboard data...');

        // Get all scores from all campaigns and non-campaign plays
        const scoresSnapshot = await db.collection('scores').get();

        if (scoresSnapshot.empty) {
            return res.status(200).json({
                leaderboard: [],
                totalPlayers: 0
            });
        }

        // Aggregate best scores by player across all campaigns
        const playerScores = {};
        
        scoresSnapshot.forEach(doc => {
            const data = doc.data();
            const score = Number(data.score);

            // Track best score for each player globally
            if (!playerScores[data.playerId] || score > playerScores[data.playerId].score) {
                playerScores[data.playerId] = {
                    playerId: data.playerId,
                    name: data.playerName,
                    phone: data.playerPhone,
                    score: score,
                    campaignId: data.campaignId || 'No Campaign', // Track which campaign this best score came from
                };
            }
        });

        // Convert to array and sort by score
        const leaderboard = Object.values(playerScores).sort((a, b) => b.score - a.score);

        // Add status information for each player
        const leaderboardWithStatus = await Promise.all(
            leaderboard.map(async (player, index) => {
                // Check if player is banned
                const bannedQuery = await db.collection('banned-players')
                    .where('playerId', '==', player.playerId)
                    .limit(1)
                    .get();
                
                const isBanned = !bannedQuery.empty;

                // Check if player is a winner in any campaign
                const winnerQuery = await db.collection('winners')
                    .where('playerId', '==', player.playerId)
                    .limit(1)
                    .get();
                
                const isWinner = !winnerQuery.empty;
                
                return {
                    ...player,
                    rank: index + 1,
                    status: isWinner ? 'WINNER' : (isBanned ? 'BANNED' : 'ACTIVE'),
                    isWinner,
                    isBanned
                };
            })
        );

        res.status(200).json({
            leaderboard: leaderboardWithStatus,
            totalPlayers: leaderboardWithStatus.length
        });

    } catch (error) {
        handleFirebaseError(error, res, "fetching global leaderboard");
    }
});

// === END ADMIN ENDPOINTS ===

// --- Error Handling Middleware ---
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({
        error: 'Internal server error',
        code: 'INTERNAL_ERROR',
        timestamp: new Date().toISOString()
    });
});

// --- 404 Handler ---
app.use((req, res) => {
    res.status(404).json({
        error: 'Endpoint not found',
        code: 'NOT_FOUND',
        path: req.path,
        method: req.method
    });
});

// Start server with error handling
const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    console.log(`📊 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`🔥 Firebase initialized successfully`);
    console.log(`📱 Access points:`);
    console.log(`   • Dashboard: http://localhost:${PORT}/`);
    console.log(`   • Reports: http://localhost:${PORT}/report`);
    console.log(`   • API Docs: http://localhost:${PORT}/docs`);
    console.log(`   • Health Check: http://localhost:${PORT}/health`);
});

// Handle server errors
server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
        console.error(`❌ Port ${PORT} is already in use`);
        console.error(`💡 Try a different port or kill the process using this port`);
    } else {
        console.error(`❌ Server error:`, error.message);
    }
    process.exit(1);
});

// Graceful shutdown
process.on('SIGTERM', () => {
    console.log('🛑 Received SIGTERM, shutting down gracefully');
    server.close(() => {
        console.log('✅ Server closed');
        process.exit(0);
    });
});

process.on('SIGINT', () => {
    console.log('🛑 Received SIGINT, shutting down gracefully');
    server.close(() => {
        console.log('✅ Server closed');
        process.exit(0);
    });
});