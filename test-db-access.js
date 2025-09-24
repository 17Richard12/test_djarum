const admin = require('firebase-admin');

async function testDatabaseAccess() {
    try {
        const serviceAccount = require('./serviceAccountKey.json');
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
            projectId: serviceAccount.project_id
        });
        
        console.log('🔍 Testing database access...');
        const db = admin.firestore();
        
        // Try to list collections
        const collections = await db.listCollections();
        console.log('✅ Successfully connected to Firestore');
        console.log('   Number of collections found:', collections.length);
        
        if (collections.length > 0) {
            console.log('   Collections:');
            collections.forEach(collection => {
                console.log('     -', collection.id);
            });
        } else {
            console.log('   Database is empty (no collections yet)');
        }
        
    } catch (error) {
        console.error('❌ Database access failed:', error.message);
        console.error('   Error code:', error.code);
        
        if (error.code === 5 || error.code === 'NOT_FOUND') {
            console.error('\n💡 This means:');
            console.error('   - Firestore database is not enabled for this project');
            console.error('   - Go to Firebase Console → Firestore Database → Create database');
            console.error('   - Or the project ID is incorrect');
        }
    }
}

testDatabaseAccess();
