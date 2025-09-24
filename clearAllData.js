const admin = require('firebase-admin');

// --- CONFIGURATION ---
// Add the names of all collections you want to wipe clean to this array.
const COLLECTIONS_TO_DELETE = [
    'scores',           // Player game scores
    'players',          // Player information and profiles
    'weeklyLeaderboards', // Weekly leaderboard data
    'adClicks',         // Advertisement click tracking
    'campaigns',        // Campaign periods and configurations
    'winners',          // Campaign winners data
    'banned-players',   // Banned players list
    'gameData',         // Game session data
    'characterPicks',   // Character selection statistics
    'itemPicks',        // Item selection statistics
    'adReport'          // Advertisement performance reports
];

// Initialize Firebase Admin SDK
const serviceAccount = require('./serviceAccountKey.json');
admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});
const db = admin.firestore();

/**
 * Deletes all documents within a Firestore collection in batches.
 * @param {string} collectionPath The path to the collection.
 * @param {number} batchSize The number of documents to delete per batch.
 */
async function deleteCollection(collectionPath, batchSize) {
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
    console.log('--- Database Cleaner ---');
    console.log('⚠️  This will permanently delete data from the following collections:');
    COLLECTIONS_TO_DELETE.forEach(collection => {
        console.log(`   - ${collection}`);
    });
    console.log('\n🚨 WARNING: This action cannot be undone!');
    console.log('💡 Make sure you have a backup if you need to restore data.');
    
    // Add a small delay to let user read the warning
    console.log('\nStarting deletion in 3 seconds...');
    await new Promise(resolve => setTimeout(resolve, 3000));

    for (const collectionName of COLLECTIONS_TO_DELETE) {
        console.log(`\nDeleting all documents from collection: '${collectionName}'...`);
        try {
            await deleteCollection(collectionName, 100);
            console.log(`✅ Successfully cleared collection: '${collectionName}'.`);
        } catch (error) {
            console.error(`❌ Failed to clear collection '${collectionName}':`, error);
        }
    }
    console.log('\n--- Cleanup Complete ---');
    console.log('🎉 All specified collections have been cleared.');
    console.log('💡 You can now start fresh with your application!');
}

// --- Run the script ---
clearAllData();