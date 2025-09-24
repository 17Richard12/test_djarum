const admin = require('firebase-admin');
const moment = require('moment');

// --- CONFIGURATION ---
const NUMBER_OF_UNIQUE_PLAYERS = 120; // More players for better campaign distribution
const TOTAL_SCORE_ENTRIES = 400; // More scores across campaigns
const NUMBER_OF_CAMPAIGNS = 8; // 8 campaigns total (4 completed, 4 upcoming/active)

// Campaign setup: 4 completed weeks (with winners) + 1 active week + 3 upcoming weeks
const TODAY = moment(); // Current date (August 11, 2025)
const FIRST_CAMPAIGN_START = moment().subtract(4, 'weeks'); // 4 weeks ago - start of first campaign
const LAST_CAMPAIGN_END = moment().add(3, 'weeks'); // 3 weeks from now

// Initialize Firebase Admin SDK
const serviceAccount = require('./serviceAccountKey.json');
admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});
const db = admin.firestore();

// --- DATA POOLS (same as before) ---
// --- DATA POOLS (Updated for 8-character names without symbols/spaces) ---
const playerNames = [
    'Budi', 'Dewi', 'Agus', 'Siti', 'Eko', 'Rina', 'Joko', 'Sari', 
    'Maya', 'Asep', 'Putri', 'Yusuf', 'Nur', 'Iwan', 'Lia', 'Rizky', 
    'Fitri', 'Bayu', 'Dian', 'Vera', 'Nina', 'Tika', 'Mira', 'Doni',
    'Lina', 'Andi', 'Dika', 'Citra', 'Ilham', 'Hadi', 'Yoga', 'Wulan',
    'Jaka', 'Ratna', 'Edo', 'Reza', 'Cyna', 'Deus', 'Hansel', 'Thomas',
    'Rafi', 'Tiara', 'Farid', 'Sinta', 'Galih', 'Melati', 'Rangga', 'Ayu',
    'Dimas', 'Intan', 'Vian', 'Anisa', 'Rendi', 'Nadya', 'Arief', 'Winda',
    'Gilang', 'Kirana', 'Radit', 'Selly', 'Arman', 'Fira', 'Irfan', 'Tami',
    'Lorien', 'Dione', 'Anton', 'Bella', 'Caca', 'David', 'Ella', 'Fani',
    'Gani', 'Hana', 'Ivan', 'Jesi', 'Kiki', 'Lala', 'Momo', 'Nana',
    'Oscar', 'Pipi', 'Qiqi', 'Rara', 'Sasa', 'Tata', 'Udin', 'Vivi',
    'Wawa', 'Xixi', 'Yaya', 'Zaza', 'Adi', 'Beni', 'Cici', 'Dadi',
    'Erni', 'Feri', 'Gigi', 'Heri', 'Indra', 'Jeni', 'Kaka', 'Lili',
    'Mimi', 'Nani', 'Opi', 'Popi', 'Qori', 'Rini', 'Sisi', 'Tini',
    'Uni', 'Vina', 'Wina', 'Xana', 'Yeni', 'Zani', 'Anto', 'Bela',
    'Cila', 'Dedi', 'Emi', 'Fina', 'Gina', 'Hina', 'Ira', 'Joni',
    'Kira', 'Lisa', 'Mila', 'Nila', 'Ola', 'Pita', 'Qila', 'Rita',
    'Sila', 'Tila', 'Ula', 'Vila', 'Wila', 'Xila', 'Yila', 'Zila'
];
const phonePrefixes = ["081", "082", "085", "087", "089"];

const characters = ['Purple', 'Mango'];
const items = ['x2', 'Invincibility', 'Magnet']; 
const adIds = ['Ad_Brand_A', 'Ad_Brand_B_Video', 'Ad_Interstitial_C'];

// --- HELPER FUNCTIONS ---
const getRandomElement = (arr) => arr[Math.floor(Math.random() * arr.length)];
const getRandomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

// Generate more realistic score ranges based on campaign and player skill level
const generateRealisticScore = (playerIndex, campaignIndex) => {
    // Player skill levels (some players are naturally better)
    const skillLevels = {
        beginner: { min: 50, max: 500 },
        intermediate: { min: 300, max: 2000 },
        advanced: { min: 1500, max: 8000 },
        expert: { min: 5000, max: 25000 },
        champion: { min: 15000, max: 99999 }
    };
    
    // Assign skill level based on player index (some randomness)
    let skillLevel;
    if (playerIndex < 10) skillLevel = 'champion'; // Top 10 players are champions
    else if (playerIndex < 25) skillLevel = 'expert'; // Next 15 are experts
    else if (playerIndex < 50) skillLevel = 'advanced'; // Next 25 are advanced
    else if (playerIndex < 80) skillLevel = 'intermediate'; // Next 30 are intermediate
    else skillLevel = 'beginner'; // Remaining are beginners
    
    const range = skillLevels[skillLevel];
    let baseScore = getRandomInt(range.min, range.max);
    
    // Add campaign progression - players get slightly better over time
    const progressionBonus = campaignIndex * getRandomInt(10, 100);
    baseScore += progressionBonus;
    
    // Add some randomness for variance
    const variance = getRandomInt(-200, 500);
    baseScore += variance;
    
    // Ensure minimum score and cap at maximum
    return Math.max(20, Math.min(99999, baseScore));
};

// Generate more realistic play time based on score
const generatePlayTime = (score) => {
    // Higher scores generally mean longer play times, but with variance
    let baseTime;
    if (score < 500) baseTime = getRandomInt(30, 120); // 30s - 2min for low scores
    else if (score < 2000) baseTime = getRandomInt(60, 240); // 1min - 4min for medium scores
    else if (score < 10000) baseTime = getRandomInt(120, 400); // 2min - 6.5min for good scores
    else baseTime = getRandomInt(200, 600); // 3.5min - 10min for high scores
    
    // Add some randomness
    const variance = getRandomInt(-30, 60);
    return Math.max(15, Math.min(600, baseTime + variance));
};

const generatePhoneNumber = () => {
    const prefix = getRandomElement(phonePrefixes);
    const suffixLength = getRandomInt(7, 9);
    let suffix = '';
    for (let i = 0; i < suffixLength; i++) {
        suffix += getRandomInt(0, 9);
    }
    return prefix + suffix;
};

// Generate random timestamp within campaign periods only
const getRandomCampaignTimestamp = (campaignStartDate, campaignEndDate) => {
    const start = moment(campaignStartDate);
    const end = moment(campaignEndDate);
    const diffMs = end.diff(start);
    const randomMs = Math.random() * diffMs;
    return start.add(randomMs, 'milliseconds').toDate();
};

const getWeekKey = (date) => {
    const mDate = moment(date);
    return `${mDate.isoWeekYear()}-W${String(mDate.isoWeek()).padStart(2, '0')}`;
};

// Generate 8 weekly campaigns (4 completed + 4 on the way)
const generateCampaigns = () => {
    const campaigns = [];
    let currentStart = FIRST_CAMPAIGN_START.clone();
    
    for (let i = 0; i < NUMBER_OF_CAMPAIGNS; i++) {
        const campaignEnd = currentStart.clone().add(6, 'days').add(23, 'hours').add(59, 'minutes');
        const now = moment();
        
        // Determine campaign status based on current date
        let status;
        if (campaignEnd.isBefore(now)) {
            // Campaign has ended - it's completed
            status = 'completed';
        } else if (currentStart.isBefore(now) && campaignEnd.isAfter(now)) {
            // Campaign is currently running - it's active
            status = 'active';
        } else {
            // Campaign hasn't started yet - it's pending
            status = 'pending';
        }
        
        campaigns.push({
            id: `period-${i + 1}`,
            name: `Period ${i + 1}`,
            startDate: currentStart.toDate(),
            endDate: campaignEnd.toDate(),
            status: status,
            winners: [], // Will be populated for completed campaigns
            top5: [] // Will be populated for completed campaigns
        });
        
        currentStart.add(1, 'week');
    }
    
    return campaigns;
};


// --- DATA CLEARING FUNCTIONS ---
/**
 * Deletes all documents within a Firestore collection in batches.
 * @param {string} collectionPath The path to the collection.
 * @param {number} batchSize The number of documents to delete per batch.
 */
async function deleteCollection(collectionPath, batchSize = 100) {
    const collectionRef = db.collection(collectionPath);
    const query = collectionRef.orderBy('__name__').limit(batchSize);

    return new Promise((resolve, reject) => {
        deleteQueryBatch(query, resolve).catch(reject);
    });
}

async function deleteQueryBatch(query, resolve) {
    const snapshot = await query.get();

    if (snapshot.size === 0) {
        // When there are no documents left, we are done.
        return resolve();
    }

    // Delete documents in a batch
    const batch = db.batch();
    snapshot.docs.forEach((doc) => {
        batch.delete(doc.ref);
    });
    await batch.commit();

    // Recurse on the next process tick, to avoid hitting stack limits.
    process.nextTick(() => {
        deleteQueryBatch(query, resolve);
    });
}

async function clearAllData() {
    const COLLECTIONS_TO_DELETE = [
        'scores',           // Player game scores
        'players',          // Player information and profiles
        'weeklyLeaderboards', // Weekly leaderboard data
        'adClicks',         // Advertisement click tracking
        'campaigns',        // Campaign periods and configurations
        'winners',          // Campaign winners data
        'banned-players',   // Banned players list
        'period-status',    // Period status tracking
        'gameData',         // Game session data (if exists)
        'characterPicks',   // Character selection statistics (if exists)
        'itemPicks',        // Item selection statistics (if exists)
        'adReport'          // Advertisement performance reports (if exists)
    ];

    console.log('🧹 Database Cleaner - Clearing existing data...');
    console.log('⚠️  This will permanently delete data from the following collections:');
    COLLECTIONS_TO_DELETE.forEach(collection => {
        console.log(`   - ${collection}`);
    });
    console.log('\n🚨 WARNING: This action cannot be undone!');
    console.log('💡 Starting cleanup to ensure fresh dummy data...\n');

    for (const collectionName of COLLECTIONS_TO_DELETE) {
        console.log(`Deleting all documents from collection: '${collectionName}'...`);
        try {
            await deleteCollection(collectionName, 100);
            console.log(`✅ Successfully cleared collection: '${collectionName}'.`);
        } catch (error) {
            if (error.code === 9 || error.message.includes('index')) {
                // Collection might not exist or index issue - this is okay for dummy data generation
                console.log(`✅ Collection '${collectionName}' cleared (was empty or doesn't exist).`);
            } else {
                console.error(`❌ Failed to clear collection '${collectionName}':`, error.message);
            }
        }
    }
    
    console.log('\n🎯 All collections cleared successfully!');
    console.log('🚀 Ready to generate fresh dummy data...\n');
}

// --- MAIN LOGIC ---

async function generateAndUploadData() {
    // Step 0: Clear existing data first
    await clearAllData();
    
    console.log('--- Step 1: Creating 8 campaigns (4 completed, 1 active, 3 pending) ---');
    
    // 1a. Generate campaign data
    const campaignsData = generateCampaigns();
    console.log(`Generated ${campaignsData.length} campaigns:`);
    campaignsData.forEach((campaign, index) => {
        console.log(`  ${campaign.id}: ${campaign.name} (${campaign.status}) - ${moment(campaign.startDate).format('MMM DD')} to ${moment(campaign.endDate).format('MMM DD')}`);
    });

    console.log('\nStep 1b: Creating player profiles...');

    // 1b. Create a pool of unique player profiles
    const playersMap = new Map();
    const usedNames = new Set();
    const playerArray = []; // Array to maintain order for skill assignment
    
    while (playersMap.size < NUMBER_OF_UNIQUE_PLAYERS) {
        const name = getRandomElement(playerNames);
        if (!usedNames.has(name)) {
            usedNames.add(name);
            const playerIndex = playersMap.size; // This will be used for skill level assignment
            const temporaryId = `temp_${playerIndex}`;
            
            const player = {
                name: name,
                normalizedName: name.toLowerCase(),
                phone: generatePhoneNumber(),
                skillLevel: playerIndex, // Store skill level for later reference
                isBanned: false // Will be set to true for winners of completed campaigns
            };
            
            playersMap.set(temporaryId, player);
            playerArray.push({id: temporaryId, ...player});
        }
    }
    console.log(`Generated ${playersMap.size} unique player profiles with skill distribution.`);

    // 1c. Create score entries distributed across campaigns with realistic participation
    console.log('\n--- Step 2: Generating scores with realistic campaign participation ---');
    const scoresData = [];
    const campaignWinners = []; // Track winners for auto-banning
    
    campaignsData.forEach((campaign, campaignIndex) => {
        console.log(`Generating scores for ${campaign.name} (${campaign.status})...`);
        
        // Determine how many players participate in each campaign
        let participationRate;
        if (campaign.status === 'completed') {
            participationRate = 0.7 + (Math.random() * 0.25); // 70-95% participation in completed campaigns
        } else if (campaign.status === 'active') {
            participationRate = 0.6 + (Math.random() * 0.2); // 60-80% participation in active campaign
        } else {
            participationRate = 0; // No scores yet for pending campaigns
        }
        
        const participatingPlayers = Math.floor(NUMBER_OF_UNIQUE_PLAYERS * participationRate);
        console.log(`  ${participatingPlayers} players participating (${(participationRate * 100).toFixed(1)}%)`);
        
        if (participatingPlayers === 0) return; // Skip pending campaigns
        
        // Randomly select participating players (favor skilled players slightly)
        const shuffledPlayers = [...playerArray].sort(() => Math.random() - 0.5);
        const participants = shuffledPlayers.slice(0, participatingPlayers);
        
        // Generate scores for participants (multiple plays per player)
        participants.forEach(player => {
            // Skip banned players (winners from previous campaigns)
            if (player.isBanned) return;
            
            // Each player plays 1-5 times in a campaign (skilled players tend to play more)
            const playsInCampaign = player.skillLevel < 30 ? getRandomInt(2, 5) : getRandomInt(1, 3);
            
            for (let play = 0; play < playsInCampaign; play++) {
                const score = generateRealisticScore(player.skillLevel, campaignIndex);
                const playTime = generatePlayTime(score);
                const timestamp = getRandomCampaignTimestamp(campaign.startDate, campaign.endDate);
                
                scoresData.push({
                    tempPlayerId: player.id,
                    playerName: player.name,
                    playerPhone: player.phone,
                    score: score,
                    playTimeSeconds: playTime,
                    characterPicked: getRandomElement(characters),
                    itemPicked: getRandomElement(items),
                    timestamp: timestamp,
                    weekKey: getWeekKey(timestamp),
                    campaignId: campaign.id,
                    period: campaign.id // Add period field for compatibility
                });
            }
        });
        
        // For completed campaigns, determine winners and ban them
        if (campaign.status === 'completed') {
            // Get best score for each player in this campaign
            const playerBestScores = {};
            scoresData.filter(score => score.campaignId === campaign.id).forEach(score => {
                if (!playerBestScores[score.tempPlayerId] || score.score > playerBestScores[score.tempPlayerId].score) {
                    playerBestScores[score.tempPlayerId] = score;
                }
            });
            
            // Sort by score and get top 3
            const campaignLeaderboard = Object.values(playerBestScores)
                .sort((a, b) => b.score - a.score)
                .slice(0, 3);
            
            // Mark winners as banned and store winner data
            campaignLeaderboard.forEach((winner, index) => {
                const playerIndex = playerArray.findIndex(p => p.id === winner.tempPlayerId);
                if (playerIndex !== -1) {
                    playerArray[playerIndex].isBanned = true;
                    playersMap.get(winner.tempPlayerId).isBanned = true;
                }
                
                campaignWinners.push({
                    campaignId: campaign.id,
                    tempPlayerId: winner.tempPlayerId,
                    playerName: winner.playerName,
                    playerPhone: winner.playerPhone,
                    rank: index + 1,
                    score: winner.score,
                    prize: [`1st Place Prize`, `2nd Place Prize`, `3rd Place Prize`][index]
                });
            });
            
            console.log(`  Winners: ${campaignLeaderboard.map(w => `${w.playerName} (${w.score})`).join(', ')}`);
        }
    });
    
    const activeCampaignScores = scoresData.filter(s => campaignsData.find(c => c.id === s.campaignId)?.status === 'active').length;
    const completedCampaignScores = scoresData.filter(s => campaignsData.find(c => c.id === s.campaignId)?.status === 'completed').length;
    
    console.log(`Generated ${scoresData.length} total score entries:`);
    console.log(`  ${completedCampaignScores} from completed campaigns`);
    console.log(`  ${activeCampaignScores} from active campaign`);
    console.log(`  ${campaignWinners.length} winners identified and will be auto-banned`);

    console.log('\n--- Step 3: Calculating player summary stats ---');

    // 3a. Calculate stats for each player
    const finalPlayersData = new Map();
    scoresData.forEach(score => {
        if (!finalPlayersData.has(score.tempPlayerId)) {
            const basePlayer = playersMap.get(score.tempPlayerId);
            finalPlayersData.set(score.tempPlayerId, {
                ...basePlayer,
                bestOverallScore: 0,
                gameplayCount: 0,
                totalPlayTimeSeconds: 0,
                characterPicks: {},
                itemPicks: {},
            });
        }

        const player = finalPlayersData.get(score.tempPlayerId);
        player.gameplayCount++;
        player.totalPlayTimeSeconds += score.playTimeSeconds;
        if (score.score > player.bestOverallScore) {
            player.bestOverallScore = score.score;
        }
        player.characterPicks[score.characterPicked] = (player.characterPicks[score.characterPicked] || 0) + 1;
        player.itemPicks[score.itemPicked] = (player.itemPicks[score.itemPicked] || 0) + 1;
    });

    console.log('\n--- Step 4: Uploading campaigns to Firestore ---');

    // 4a. Upload campaigns with proper structure
    const campaignsBatch = db.batch();
    const campaignIdMap = new Map();

    campaignsData.forEach((campaign) => {
        const campaignDocRef = db.collection('campaigns').doc(campaign.id);
        campaignsBatch.set(campaignDocRef, {
            name: campaign.name,
            startDate: admin.firestore.Timestamp.fromDate(campaign.startDate),
            endDate: admin.firestore.Timestamp.fromDate(campaign.endDate),
            status: campaign.status,
            winners: campaign.winners,
            top5: campaign.top5,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        campaignIdMap.set(campaign.id, campaign.id); // Map campaign ID to itself
    });

    await campaignsBatch.commit();
    console.log(`✅ Uploaded ${campaignsData.length} campaigns to 'campaigns' collection.`);

    console.log('\n--- Step 5: Uploading players ---');

    // 5a. Upload players
    const playersBatch = db.batch();
    const realPlayerIdMap = new Map();

    for (const [tempId, playerData] of finalPlayersData.entries()) {
        const playerDocRef = db.collection('players').doc();
        const {skillLevel, ...playerDataForFirestore} = playerData; // Remove skillLevel before upload
        
        playersBatch.set(playerDocRef, {
            ...playerDataForFirestore,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        realPlayerIdMap.set(tempId, playerDocRef.id);
    }

    await playersBatch.commit();
    console.log(`✅ Uploaded ${finalPlayersData.size} players to 'players' collection.`);

    console.log('\n--- Step 6: Uploading scores ---');

    // 6a. Upload scores with campaign IDs
    const scoresBatch = db.batch();
    scoresData.forEach((score) => {
        const realPlayerId = realPlayerIdMap.get(score.tempPlayerId);
        
        if (realPlayerId) {
            const { tempPlayerId, ...finalScoreData } = score;
            const scoreDocRef = db.collection('scores').doc();
            scoresBatch.set(scoreDocRef, {
                ...finalScoreData,
                playerId: realPlayerId,
                timestamp: admin.firestore.Timestamp.fromDate(score.timestamp),
            });
        }
    });

    await scoresBatch.commit();
    console.log(`✅ Uploaded ${scoresData.length} scores to 'scores' collection.`);

    console.log('\n--- Step 7: Auto-banning winners and declaring winners ---');
    
    // 7a. Upload winners and ban them
    if (campaignWinners.length > 0) {
        const winnersBatch = db.batch();
        const bannedBatch = db.batch();
        
        campaignWinners.forEach(winner => {
            const realPlayerId = realPlayerIdMap.get(winner.tempPlayerId);
            if (realPlayerId) {
                // Add to winners collection
                const winnerDocRef = db.collection('winners').doc();
                winnersBatch.set(winnerDocRef, {
                    playerId: realPlayerId,
                    playerName: winner.playerName,
                    playerPhone: winner.playerPhone,
                    rank: winner.rank,
                    prize: winner.prize,
                    period: winner.campaignId,
                    score: winner.score,
                    declaredAt: admin.firestore.FieldValue.serverTimestamp(),
                    declaredBy: 'SYSTEM_AUTO_GENERATED'
                });
                
                // Add to banned players collection
                const bannedDocRef = db.collection('banned-players').doc();
                bannedBatch.set(bannedDocRef, {
                    playerId: realPlayerId,
                    playerPhone: winner.playerPhone,
                    reason: `Winner of ${winner.campaignId} - Rank ${winner.rank}`,
                    period: winner.campaignId,
                    bannedAt: admin.firestore.FieldValue.serverTimestamp(),
                    bannedBy: 'SYSTEM_AUTO_BAN_WINNER',
                    campaignId: winner.campaignId
                });
            }
        });
        
        await winnersBatch.commit();
        await bannedBatch.commit();
        console.log(`✅ Declared ${campaignWinners.length} winners and auto-banned them from future campaigns.`);
    }

    console.log('\n--- Step 8: Uploading ad click data ---');
    
    // 8a. Upload ad clicks (distributed across active and completed campaigns)
    const adClicksBatch = db.batch();
    const numberOfAdClicks = getRandomInt(200, 400);
    console.log(`Generating ${numberOfAdClicks} ad click entries...`);
    
    for (let i = 0; i < numberOfAdClicks; i++) {
        // Generate ad clicks within active and completed campaign periods only
        const eligibleCampaigns = campaignsData.filter(c => c.status !== 'pending');
        if (eligibleCampaigns.length > 0) {
            const randomCampaign = getRandomElement(eligibleCampaigns);
            const adClickDocRef = db.collection('adClicks').doc();
            adClicksBatch.set(adClickDocRef, {
                adId: getRandomElement(adIds),
                timestamp: admin.firestore.Timestamp.fromDate(getRandomCampaignTimestamp(randomCampaign.startDate, randomCampaign.endDate))
            });
        }
    }

    await adClicksBatch.commit();
    console.log(`✅ Uploaded ${numberOfAdClicks} ad clicks to 'adClicks' collection.`);

    console.log('\n🎉 Successfully generated realistic campaign dummy data!');
    console.log('📊 Summary:');
    console.log(`   - ${campaignsData.length} campaigns:`);
    console.log(`     • ${campaignsData.filter(c => c.status === 'completed').length} completed (with winners auto-banned)`);
    console.log(`     • ${campaignsData.filter(c => c.status === 'active').length} active (currently running)`);
    console.log(`     • ${campaignsData.filter(c => c.status === 'pending').length} pending (upcoming)`);
    console.log(`   - ${finalPlayersData.size} unique players with realistic skill distribution`);
    console.log(`   - ${scoresData.length} game scores with realistic progression`);
    console.log(`   - ${campaignWinners.length} winners declared and auto-banned`);
    console.log(`   - ${numberOfAdClicks} ad clicks`);
    console.log(`   - All data follows campaign timeline and participation patterns`);
    
    console.log('\n📋 Current Campaign Status:');
    campaignsData.forEach(campaign => {
        const scoresInCampaign = scoresData.filter(s => s.campaignId === campaign.id).length;
        const winnersInCampaign = campaignWinners.filter(w => w.campaignId === campaign.id).length;
        console.log(`   ${campaign.name}: ${campaign.status} (${scoresInCampaign} scores, ${winnersInCampaign} winners)`);
    });
}


// --- Run the script ---
generateAndUploadData();