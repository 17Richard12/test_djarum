const admin = require('firebase-admin');

console.log('🔍 Testing Firebase Service Account Key...');

// Test 1: Load service account key
try {
    const serviceAccount = require('./serviceAccountKey.json');
    console.log('✅ Service account key loaded successfully');
    console.log('   Project ID:', serviceAccount.project_id);
    console.log('   Client Email:', serviceAccount.client_email);
    console.log('   Private Key ID:', serviceAccount.private_key_id);
} catch (error) {
    console.error('❌ Failed to load service account key:', error.message);
    process.exit(1);
}

// Test 2: Initialize Firebase Admin
try {
    const serviceAccount = require('./serviceAccountKey.json');
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id  // Explicitly set project ID
    });
    console.log('✅ Firebase Admin initialized successfully');
    console.log('   App Name:', admin.app().name);
    console.log('   Project ID:', admin.app().options.projectId);
} catch (error) {
    console.error('❌ Firebase Admin initialization failed:', error.message);
    console.error('   Full error:', error);
    process.exit(1);
}

// Test 3: Test Firestore connection
async function testFirestore() {
    try {
        console.log('🔍 Testing Firestore connection...');
        const db = admin.firestore();
        
        // Try to read from a collection (this will test authentication)
        const testRef = db.collection('test').limit(1);
        const snapshot = await testRef.get();
        
        console.log('✅ Firestore connection successful');
        console.log('   Can read from database:', !snapshot.empty ? 'Yes' : 'Yes (empty collection)');
        
        // Test write permission
        const testDoc = db.collection('connection-test').doc('test-' + Date.now());
        await testDoc.set({
            timestamp: admin.firestore.FieldValue.serverTimestamp(),
            test: 'Firebase connection test'
        });
        
        console.log('✅ Firestore write test successful');
        
        // Clean up test document
        await testDoc.delete();
        console.log('✅ Test document cleaned up');
        
        console.log('\n🎉 All Firebase tests passed! Your service account key is working correctly.');
        
    } catch (error) {
        console.error('❌ Firestore test failed:', error.message);
        console.error('   Error code:', error.code);
        
        if (error.code === 7) {
            console.error('   💡 This is a PERMISSION_DENIED error. Check:');
            console.error('      - Service account has proper roles');
            console.error('      - Firestore security rules allow admin access');
            console.error('      - Project ID is correct');
        } else if (error.code === 14) {
            console.error('   💡 This is an UNAVAILABLE error. Check:');
            console.error('      - Internet connection');
            console.error('      - Firebase project exists');
            console.error('      - Project ID is correct');
        }
    }
}

// Run the Firestore test
testFirestore().then(() => {
    console.log('🏁 Test completed');
    process.exit(0);
}).catch(error => {
    console.error('💥 Unexpected error:', error);
    process.exit(1);
});
